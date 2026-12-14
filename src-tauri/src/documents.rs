use calamine::{Data, Reader, Xlsx};
use rust_xlsxwriter::Workbook;
use serde::{Deserialize, Serialize};
use std::io::Cursor;

#[derive(Debug, PartialEq, Serialize)]
pub struct ImportedCue {
    name: String,
    minutes: f64,
}

#[derive(Serialize)]
pub struct ImportPreview {
    cues: Vec<ImportedCue>,
    description: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    scans: Vec<Vec<u8>>,
    #[serde(skip_serializing_if = "String::is_empty")]
    source_text: String,
}

fn cue(name: &str, minutes: f64) -> Result<ImportedCue, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 300 || !minutes.is_finite() ||
        !(0.0..=1440.0).contains(&minutes) {
        return Err("Invalid cue name or duration".into());
    }
    Ok(ImportedCue { name: name.into(), minutes })
}

fn cell_text(cell: &Data) -> Option<&str> {
    match cell {
        Data::String(text) if !text.trim().is_empty() => Some(text.trim()),
        _ => None,
    }
}

fn number(cell: &Data) -> Option<f64> {
    match cell {
        Data::Float(value) => Some(*value),
        Data::Int(value) => Some(*value as f64),
        Data::String(value) => value.trim().parse().ok(),
        _ => None,
    }
}

fn spreadsheet_time(cell: &Data) -> Option<f64> {
    let serial = match cell {
        Data::DateTime(value) => Some(value.as_f64()),
        _ => number(cell),
    };
    if let Some(value) = serial.filter(|value| (0.0..1.0).contains(value)) {
        return Some((value * 86400.0).round() / 60.0);
    }
    let (hour, minute) = cell_text(cell)?.split_once(':')?;
    let hour = hour.parse::<u32>().ok()?;
    let minute = minute.parse::<u32>().ok()?;
    (hour < 24 && minute < 60).then_some((hour * 60 + minute) as f64)
}

fn spreadsheet_duration(cell: &Data) -> Option<f64> {
    match cell {
        Data::DateTime(value) => Some((value.as_f64() * 86400.0).round() / 60.0),
        Data::String(text) => {
            let text = text.trim().to_ascii_lowercase();
            for suffix in ["minutes", "mins", "min"] {
                if let Some(value) = text.strip_suffix(suffix) {
                    return value.trim().parse().ok();
                }
            }
            spreadsheet_time(cell).filter(|_| text.contains(':')).or_else(|| number(cell))
        }
        _ => number(cell),
    }
}

fn read_spreadsheet(bytes: Vec<u8>) -> Result<ImportPreview, String> {
    let mut workbook = Xlsx::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
    let sheet_name = workbook.sheet_names().first().cloned().ok_or("Workbook has no sheets")?;
    let sheet = workbook.worksheet_range(&sheet_name).map_err(|error| error.to_string())?;
    let find = |row: &[Data], labels: &[&str]| row.iter().position(|cell| {
        cell_text(cell).is_some_and(|text| labels.iter().any(|label| text.eq_ignore_ascii_case(label)))
    });
    let mut rows = sheet.rows();
    let (name, duration, start, end, section) = rows.find_map(|row| {
        let name = find(row, &["cue", "cue name", "description", "activity", "segment"])?;
        let duration = find(row, &["duration_minutes", "duration minutes", "duration (min)", "duration", "dur"]);
        let mut times = row.iter().enumerate().filter(|(_, cell)|
            cell_text(cell).is_some_and(|text| text.eq_ignore_ascii_case("time"))).map(|(index, _)| index);
        let start = find(row, &["start", "start time"]).or_else(|| times.next());
        let end = find(row, &["end", "end time", "finish"]).or_else(|| times.next());
        (duration.is_some() || (start.is_some() && end.is_some()))
            .then_some((name, duration, start, end, find(row, &["section"])))
    }).ok_or("First worksheet needs a Cue or Description column and durations or start/end times")?;

    let mut cues = Vec::new();
    let mut conflicts = 0;
    for row in rows {
        let at = |column: Option<usize>| column.and_then(|index| row.get(index));
        let from = at(start).and_then(spreadsheet_time);
        let to = at(end).and_then(spreadsheet_time);
        let explicit = at(duration).and_then(spreadsheet_duration);
        let label = row.get(name).and_then(cell_text);
        if from.is_none() && (explicit.is_none() || label.is_none()) { continue; }
        let calculated = from.zip(to).map(|(start, end)| (end - start).rem_euclid(1440.0));
        if explicit.zip(calculated).is_some_and(|(left, right)| (left - right).abs() > 0.001) {
            conflicts += 1;
        }
        let label = label.or_else(|| at(section).and_then(cell_text)).unwrap_or("Timed cue");
        let title: String = label.lines().find(|line| !line.trim().is_empty()).unwrap_or(label)
            .trim().chars().take(300).collect();
        cues.push(cue(&title, explicit.or(calculated).unwrap_or(0.0))?);
        if cues.len() > 10000 { return Err("Import is limited to 10,000 cues".into()); }
    }
    if cues.is_empty() { return Err("First worksheet contains no timed cues".into()); }
    let description = if conflicts == 0 { format!("First worksheet · {sheet_name}") }
        else { format!("First worksheet · {sheet_name} · {conflicts} duration conflicts · DUR column used") };
    Ok(ImportPreview { cues, description, scans: Vec::new(), source_text: String::new() })
}

fn read_pdf(bytes: Vec<u8>) -> Result<ImportPreview, String> {
    let pdf = lopdf::Document::load_mem(&bytes).map_err(|error| error.to_string())?;
    let pages: Vec<_> = pdf.get_pages().into_keys().collect();
    if pages.is_empty() || pages.len() > 50 {
        return Err("PDF import supports documents from 1 to 50 pages".into());
    }
    let text = pdf.extract_text(&pages).unwrap_or_default();
    let mut cues = Vec::new();
    let mut skipped = 0;
    for line in text.lines().map(str::trim).filter(|line| !line.is_empty()) {
        if cues.len() >= 10000 { return Err("Import is limited to 10,000 cues".into()); }
        if let Some(entry) = pdf_line(line) {
            cues.push(entry);
        } else {
            skipped += 1;
        }
    }
    if !cues.is_empty() {
        return Ok(ImportPreview {
            cues, scans: Vec::new(), source_text: text.chars().take(250_000).collect(),
            description: format!("PDF text extraction · {skipped} nonmatching lines skipped"),
        });
    }
    let mut scans = Vec::new();
    let mut bytes = 0;
    for page in pdf.get_pages().into_values() {
        let Ok(images) = pdf.get_page_images(page) else { continue };
        let image = images.into_iter()
            .filter(|image| image.width >= 500 && image.height >= 500 &&
                image.width <= 10000 && image.height <= 10000 &&
                image.content.starts_with(&[0xFF, 0xD8, 0xFF]))
            .max_by_key(|image| image.width * image.height);
        if let Some(image) = image {
            bytes += image.content.len();
            if scans.len() >= 12 || bytes > 8 * 1024 * 1024 {
                return Err("Scanned PDF OCR supports up to 12 JPEG page images and 8 MiB".into());
            }
            scans.push(image.content.to_vec());
        }
    }
    if scans.is_empty() && text.trim().is_empty() {
        return Err("No readable text or JPEG page scans found in this PDF.".into());
    }
    Ok(ImportPreview {
        description: format!("PDF JPEG scan extraction · {} of {} pages", scans.len(), pages.len()),
        cues, scans, source_text: text.chars().take(250_000).collect(),
    })
}

fn pdf_line(line: &str) -> Option<ImportedCue> {
    let (name, duration) = line.rsplit_once('|')?;
    let duration = duration.trim().to_ascii_lowercase();
    let value = duration.strip_suffix("minutes").or_else(|| duration.strip_suffix("min"))?;
    cue(name, value.trim().parse().ok()?).ok()
}

#[tauri::command]
pub async fn import_document(kind: String, bytes: Vec<u8>) -> Result<ImportPreview, String> {
    if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
        return Err("Import must be a nonempty file up to 8 MiB".into());
    }
    tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
        "xlsx" => read_spreadsheet(bytes),
        "pdf" => read_pdf(bytes),
        _ => Err("Unsupported import format".into()),
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
pub struct Actual {
    name: String,
    planned: f64,
    actual: f64,
}

fn make_workbook(actuals: Vec<Actual>) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    sheet.set_name("Cue timings")?.set_column_width(0, 40)?;
    for (index, label) in ["Cue", "Planned seconds", "Actual seconds", "Variance seconds"].iter().enumerate() {
        sheet.write_string(0, index as u16, *label)?;
    }
    for (index, actual) in actuals.into_iter().enumerate() {
        let row = (index + 1) as u32;
        sheet.write_string(row, 0, actual.name)?;
        sheet.write_number(row, 1, actual.planned / 1000.0)?;
        sheet.write_number(row, 2, actual.actual / 1000.0)?;
        sheet.write_number(row, 3, (actual.actual - actual.planned) / 1000.0)?;
    }
    workbook.save_to_buffer()
}

#[tauri::command]
pub async fn export_xlsx(actuals: Vec<Actual>) -> Result<Vec<u8>, String> {
    if actuals.is_empty() || actuals.len() > 10000 || actuals.iter().any(|entry|
        !entry.planned.is_finite() || !entry.actual.is_finite() ||
        entry.actual < 0.0 || entry.planned < 0.0) {
        return Err("Invalid timing records".into());
    }
    tauri::async_runtime::spawn_blocking(move || make_workbook(actuals).map_err(|error| error.to_string()))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_explicit_pdf_duration_without_guessing() {
        assert_eq!(pdf_line("Doors | 2.5 min"), Some(ImportedCue { name: "Doors".into(), minutes: 2.5 }));
        assert_eq!(pdf_line("Doors | 19:00"), None);
    }

    #[test]
    fn imports_duplicate_time_headers_below_a_title_and_reviewable_conflicts() {
        let mut workbook = Workbook::new();
        let sheet = workbook.add_worksheet();
        sheet.write_string(0, 0, "Production rundown").unwrap();
        for (index, heading) in ["TIME", "", "TIME", "DUR", "SECTION", "DESCRIPTION"].iter().enumerate() {
            sheet.write_string(4, index as u16, *heading).unwrap();
        }
        sheet.write_number(5, 0, 0.5).unwrap();
        sheet.write_number(5, 2, 0.5 + 10.0 / 1440.0).unwrap();
        sheet.write_number(5, 3, 15).unwrap();
        sheet.write_string(5, 5, "OPENING VIDEO\nPlayback note").unwrap();
        sheet.write_number(6, 0, 0.6).unwrap();
        sheet.write_string(6, 5, "Close").unwrap();
        let result = read_spreadsheet(workbook.save_to_buffer().unwrap()).unwrap();
        assert_eq!(result.cues, vec![
            ImportedCue { name: "OPENING VIDEO".into(), minutes: 15.0 },
            ImportedCue { name: "Close".into(), minutes: 0.0 },
        ]);
        assert!(result.description.contains("1 duration conflicts"));
    }

    #[test]
    fn imports_spreadsheet_and_exports_actual_timing() {
        let mut workbook = Workbook::new();
        let sheet = workbook.add_worksheet();
        sheet.write_string(0, 0, "cue").unwrap();
        sheet.write_string(0, 1, "duration_minutes").unwrap();
        sheet.write_string(1, 0, "Keynote").unwrap();
        sheet.write_number(1, 1, 1.5).unwrap();
        let result = read_spreadsheet(workbook.save_to_buffer().unwrap()).unwrap();
        assert_eq!(result.cues, vec![ImportedCue { name: "Keynote".into(), minutes: 1.5 }]);

        let output = make_workbook(vec![Actual { name: "=2+2".into(), planned: 2000.0, actual: 2750.0 }]).unwrap();
        let mut reread = Xlsx::new(Cursor::new(output)).unwrap();
        let sheet = reread.worksheet_range("Cue timings").unwrap();
        assert_eq!(sheet.get((1, 0)), Some(&Data::String("=2+2".into())));
        assert_eq!(sheet.get((1, 3)), Some(&Data::Float(0.75)));
    }
}
