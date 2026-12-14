use crate::{Timer, schedule::{Cue, Projection, project}};
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State { Ready, Running, Held, Finished }
#[derive(Debug, PartialEq, Eq)]
pub struct Actual { pub cue_id: String, pub elapsed_ms: u64, pub allocated_ms: u64 }
pub struct Show {
    cues: Vec<Cue>, index: usize, timer: Timer, state: State, actuals: Vec<Actual>,
}
impl Show {
    pub fn new(cues: Vec<Cue>) -> Self {
        Self { cues, index: 0, timer: Timer::default(), state: State::Ready, actuals: Vec::new() }
    }
    pub fn state(&self) -> State { self.state }
    pub fn current(&self) -> Option<&Cue> { self.cues.get(self.index) }
    pub fn actuals(&self) -> &[Actual] { &self.actuals }
    pub fn start(&mut self) -> bool {
        if self.current().is_none() || !matches!(self.state, State::Ready | State::Held) { return false; }
        self.timer.start(); self.state = State::Running; true
    }
    pub fn hold(&mut self) -> bool {
        if self.state != State::Running { return false; }
        self.timer.pause(); self.state = State::Held; true
    }
    pub fn remaining_ms(&self) -> Option<i128> {
        self.current().map(|c| self.timer.remaining_ms(c.duration_ms))
    }
    pub fn finish_cue(&mut self) -> bool {
        if !matches!(self.state, State::Running | State::Held) { return false; }
        self.timer.pause();
        let Some(cue) = self.cues.get(self.index) else { return false; };
        self.actuals.push(Actual { cue_id: cue.id.clone(), elapsed_ms: self.timer.elapsed().as_millis().min(u64::MAX as u128) as u64, allocated_ms: cue.duration_ms });
        self.index += 1; self.timer.reset();
        self.state = if self.index == self.cues.len() { State::Finished } else { State::Ready };
        true
    }
    pub fn project_remaining(&self, now_ms: u64) -> Vec<Projection> {
        let mut remaining = self.cues[self.index..].to_vec();
        if matches!(self.state, State::Running | State::Held) {
            if let Some(c) = remaining.first_mut() {
                c.duration_ms = self.timer.remaining_ms(c.duration_ms).max(0) as u64;
                c.fixed_start_ms = None;
            }
        }
        project(&remaining, now_ms)
    }
}
#[cfg(test)] mod tests {
    use super::*;
    fn cue() -> Cue { Cue { id: "a".into(), duration_ms: 1000, fixed_start_ms: None } }
    #[test] fn load_does_not_start() {
        let mut s = Show::new(vec![cue()]); assert_eq!(s.state(), State::Ready);
        assert!(!s.finish_cue()); assert_eq!(s.remaining_ms(), Some(1000));
    }
    #[test] fn explicit_transport() {
        let mut s = Show::new(vec![cue(), cue()]);
        assert!(s.start()); assert!(s.hold()); assert!(s.start()); assert!(s.finish_cue());
        assert_eq!(s.state(), State::Ready); assert_eq!(s.actuals().len(), 1);
        assert!(s.start()); assert!(s.finish_cue()); assert_eq!(s.state(), State::Finished);
        assert!(!s.start());
    }
    #[test] fn empty_show_safe() { let mut s = Show::new(vec![]); assert!(!s.start()); assert!(s.project_remaining(0).is_empty()); }
}
