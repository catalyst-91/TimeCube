pub mod storage;
pub mod report;
pub mod show;
pub mod schedule;
use std::time::{Duration, Instant};
#[derive(Debug, Default)]
pub struct Timer { accumulated: Duration, started: Option<Instant> }
impl Timer {
 pub fn start(&mut self) { if self.started.is_none() { self.started = Some(Instant::now()); } }
 pub fn pause(&mut self) { if let Some(t) = self.started.take() { self.accumulated += t.elapsed(); } }
 pub fn reset(&mut self) { *self = Self::default(); }
 pub fn elapsed(&self) -> Duration { self.accumulated + self.started.map(|t| t.elapsed()).unwrap_or_default() }
 pub fn remaining_ms(&self, allocated_ms: u64) -> i128 { allocated_ms as i128 - self.elapsed().as_millis() as i128 }
}
#[cfg(test)] mod tests {
 use super::*;
 #[test] fn initial_remaining() { assert_eq!(Timer::default().remaining_ms(5000),5000); }
 #[test] fn overtime_is_signed() { let t=Timer{accumulated:Duration::from_secs(7),started:None}; assert_eq!(t.remaining_ms(5000),-2000); }
 #[test] fn pause_and_reset() { let mut t=Timer::default(); t.start(); t.pause(); let elapsed=t.elapsed(); assert_eq!(elapsed,t.elapsed()); t.reset(); assert_eq!(t.elapsed(),Duration::ZERO); }
}
