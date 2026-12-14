use crate::show::Actual;
fn cell(s: &str) -> String {
    let safe = if s.starts_with(['=', '+', '-', '@', '\t', '\r', '\n']) { format!("'{}", s) } else { s.to_owned() };
    format!("\"{}\"", safe.replace('"', "\"\""))
}
pub fn csv(actuals: &[Actual]) -> String {
    let mut out = String::from("cue_id,allocated_ms,actual_ms,variance_ms\r\n");
    for a in actuals {
        out.push_str(&format!("{},{},{},{}\r\n", cell(&a.cue_id), a.allocated_ms, a.elapsed_ms, a.elapsed_ms as i128 - a.allocated_ms as i128));
    }
    out
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn variance_and_escaping() {
        let a = Actual { cue_id: "a,b".into(), elapsed_ms: 1200, allocated_ms: 1000 };
        assert!(csv(&[a]).contains("\"a,b\",1000,1200,200"));
    }
}
