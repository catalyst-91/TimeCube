# Time Cube v1.0 release status

The repository builds previews. Keep the v1.0 version and release tag reserved
until the acceptance checks in this document and the roadmap are satisfied.

| Roadmap area | Implemented in the preview | Acceptance still open |
| --- | --- | --- |
| Desktop | Tauri shell, SQLite-backed show library, bundled operator UI, app branding | React/TypeScript migration, desktop install and launch smoke checks |
| Rundowns | Named shows, templates, revisions, autosave, undo, portable JSON, fixed start projections, per-stage timing, independent timers | Operator acceptance on long production runs and removable-disk interruption testing |
| Displays | Loopback or LAN confidence output, audience messages, digital/analog and split layouts, stale/reconnect state | Multi-device and fullscreen monitor-assignment verification on Windows and macOS |
| Import | Offline CSV and XLSX, text PDF with explicit durations, JPEG-scan PDF fallback, photo OCR and editable review, media readiness flags | General-layout recognition and representative production-document OCR verification |
| Control | OSC in and out, armed cue actions, Stream Deck package, generic Companion OSC connectivity, TimeMachines driver | Physical Stream Deck and TimeMachines testing and a live Companion pairing check |
| Operations | Operator/readonly display separation, crash checkpoints, isolated rehearsal, controlled standby takeover, audit export | Two-machine failover drill and prolonged disconnect/reconnect tests |
| Reporting and installers | Actuals CSV/XLSX and print-to-PDF, unsigned NSIS and DMG workflow, portable storage mode | Installation and OS trust verification, removable-media tests and release signing |
| Verification | Node and Rust suites, Windows/macOS/Linux CI, local HTTP and browser tests, documented setup | Completed current-head CI and recorded physical/sustained tests |

## Production acceptance

1. Install the candidate on clean Windows and macOS systems. Launch with
   networking disabled, save a show and import a representative PDF and photo.
2. Run a multi-stage show for at least one production-length session. Exercise
   holds, overtime, fixed starts, closing during a cue, and portable storage
   recovery. Check the actual-time report against an independent timer.
3. Verify confidence output on a phone and at least one external fullscreen
   display. Disconnect the network, check stale indication, and reconnect.
4. Work through deck and Companion control with real devices. On a dedicated
   TimeMachines clock, verify start, hold, resume, zero, disconnect and recovery.
5. With separate primary and standby computers, cut the primary's connection,
   promote the standby on hold, retire former outputs, and resume intentionally.
6. Verify rehearsal cannot send external cues or replace live checkpoint data.
   Record the exact commit, trained assets, installer bundles and device
   firmware in release evidence before tagging a release.
