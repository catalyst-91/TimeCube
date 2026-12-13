#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cue {
    pub id: String,
    pub duration_ms: u64,
    pub fixed_start_ms: Option<u64>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Projection {
    pub id: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub late_by_ms: u64,
}
pub fn project(cues: &[Cue], from_ms: u64) -> Vec<Projection> {
    let mut cursor = from_ms;
    cues.iter().map(|cue| {
        let start = cursor.max(cue.fixed_start_ms.unwrap_or(cursor));
        let late = cue.fixed_start_ms.map(|fixed| start.saturating_sub(fixed)).unwrap_or(0);
        let end = start.saturating_add(cue.duration_ms);
        cursor = end;
        Projection { id: cue.id.clone(), start_ms: start, end_ms: end, late_by_ms: late }
    }).collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    fn cue(id: &str, duration_ms: u64, fixed_start_ms: Option<u64>) -> Cue {
        Cue { id: id.into(), duration_ms, fixed_start_ms }
    }
    #[test] fn fixed_start_waits() {
        let p = project(&[cue("a", 100, None), cue("b", 50, Some(500))], 0);
        assert_eq!(p[1].start_ms, 500);
    }
    #[test] fn overrun_preserves_allocation_and_flags_conflict() {
        let p = project(&[cue("a", 600, None), cue("b", 50, Some(500))], 0);
        assert_eq!(p[1].late_by_ms, 100);
        assert_eq!(p[1].end_ms - p[1].start_ms, 50);
    }
    #[test] fn empty_schedule() { assert!(project(&[], 0).is_empty()); }
}
