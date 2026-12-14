# TimeCube
Professional show timing, rundown management and live production control.

## Operator preview and confidence display

Run `node --test ui/*.test.cjs` with Node.js 22 or newer. Start Time Cube
with `node lan-server.cjs` for local use, or with `node lan-server.cjs --lan`
to expose the read-only confidence display on a trusted production network.
Use `--port=3211` if the default port (3210) is busy.

Open the printed operator URL on the host and keep one operator tab open.
Keep that URL private. Open a printed display URL on the host or on a device
on the same network. Displays follow the current cue, up-next cue and
countdown, and offer browser fullscreen where supported. The display freezes
and shows a stale or disconnected status if updates stop. It resumes as
soon as a fresh snapshot arrives.

This preview runs in a browser. The Rust engine and desktop packaging are
tracked separately in the [v1.0 roadmap](docs/ROADMAP.md).

## Desktop development build

The Tauri shell embeds the operator interface and keeps its show library and
draft in SQLite in the platform application-data directory. The native operator uses a React and TypeScript shell with the shared cue
transport and display modules. Run `npm install` and `npm run build` in `desktop-ui`, and then
`cargo build --release --manifest-path src-tauri/Cargo.toml` from the
repository root with the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
installed. The desktop CI job builds executables on Windows and macOS.
Use the Node preview above for LAN publishing.

Changes to the rundown autosave as a draft. Save stores a named show, and
Save as new makes a separate copy. Opening a named show starts at the first cue in the Ready state. Reopening
an interrupted draft restores its last checkpoint with any active cue held.

### Spreadsheet import and timing report

Export a spreadsheet as CSV with `cue` and `duration_minutes` headers. Use
Import CSV to preview the extracted cues before replacing the rundown.
Export actuals downloads the planned, actual, and variance seconds for cues
finished in the current run. Export these records before replacing the rundown
or loading a different show.

Desktop CI also attempts unsigned Windows NSIS and macOS DMG packages.
A standalone executable or extracted app bundle accepts `--portable` to
store its database in a writable `TimeCubeData` directory next to the
executable or app bundle. Keep that directory with the portable build and
quit the app before disconnecting the drive.

In the desktop operator, Start display feed serves the confidence page on
port 3210. Enable Allow viewing over LAN before starting the feed to allow
viewers on the same trusted network. Close the Node preview before starting
the desktop feed if both use port 3210.

### Desktop OSC

Start OSC from the operator panel. The defaults listen on loopback UDP
port 9000 and send feedback to loopback UDP port 9001. To pair a controller
on the trusted show network, use the Time Cube machine's LAN IP and port
as the listen address and the controller's IP and port for feedback. Commands
are accepted only from that controller IP.

| Incoming OSC address | Action |
| --- | --- |
| `/timecube/start` | Start or resume current cue |
| `/timecube/hold` | Hold current cue |
| `/timecube/finish` | Finish current cue |

Send immediate OSC messages with no argument, integer `1`, or boolean
`true`. Feedback is an immediate OSC bundle of
`/timecube/status/remaining_ms` (signed integer),
`/timecube/status/running` (0 or 1), and `/timecube/status/cue` (string).

The desktop app also accepts XLSX from the first worksheet with the same
headers. Text PDFs can be imported when cues have an explicit duration
on a line such as `Welcome | 5 min`. The preview reports the number of
skipped lines. Use Export actuals XLSX to create a workbook with one row
per completed cue.

The operator can send a message or quick stage call to all displays or to
the presenter, green room, or stage. Choose the corresponding audience on
the display. Display links retain the selected audience and layout in the
URL. Choose countdown, clock, or split layout. Audience selection routes
on-screen messages on the trusted show network.

Independent countdown, count-up, and target-date timers are available in
the operator. Start or hold an independent timer without affecting the live
rundown. These timers are cleared when the operator closes.

Desktop CI embeds the English Tesseract OCR model for JPG and PNG imports.
For a local build, install the exact dependencies and prepare the assets with
the Stage offline OCR assets commands in the CI workflow. Photo imports look
for cue lines ending in a numeric duration in minutes and show OCR confidence
and skipped lines for operator review.

Print timing report opens the browser or desktop print dialog with a
cue-by-cue report. Select Save as PDF in the print dialog for a shareable PDF.

Set a planned show start and optional fixed cue times to project the
remaining rundown. The forecast rolls forward as live cues run and marks
missed fixed starts. Cue starts remain manual. Undo edit reverses recent
rundown edits between live cues.

### Controlled standby takeover

Start the desktop display feed with LAN viewing enabled on the primary.
Enable Share primary checkpoint. On the standby, enter the primary's private
IP and port and the displayed standby key, then choose Monitor primary.
The standby reports the age of the last successful update when contact is
lost and retains that checkpoint in memory. After 4.5 seconds without an
update, Take over on hold becomes available and loads the
checkpoint without starting any cue. Confirm that the former primary is out
of service before resuming the show or starting outputs on the standby.
Pair standby only on a trusted production network that you control.

Save as template adds a reusable rundown to the show library. Loading a
template starts a fresh draft. Saving over a named show retains up to six
prior revisions. Choose a saved revision and load it for review or reuse.

Enter rehearsal copies the rundown into a temporary run and suspends
live autosave, OSC, confidence updates, and standby checkpoints. Exit
rehearsal to restore the saved live run. External OSC is restarted only
through the operator controls.

### Stream Deck and Companion

The Stream Deck preview package targets Stream Deck 7.1 on Windows and macOS.
Run Time Cube on the same computer, start its local display feed, and enable OSC
using the loopback defaults. Add the Countdown / Hold key for timer feedback
and start/hold control, and add the Finish Cue key to advance manually.

Companion can send the documented OSC cues using its generic OSC connection.
Set the Time Cube OSC feedback address to the Companion host and listen port
if receiving OSC status with a compatible connection. This setup uses the
generic OSC connection rather than a dedicated Companion module.

Add stage creates a separate rundown and transport. Selecting a stage shows
its cues and routes that stage to the confidence display, OSC feedback, and
Stream Deck. A cue can keep running while another stage is selected. Named
shows, rundown files and checkpoints preserve stage definitions. Loading a
named show or exported file resets transport, and restoring a checkpoint
holds any interrupted cues across stages.

Cue details include operator notes, PowerPoint or video readiness, and an
optional outgoing OSC address. Start OSC and explicitly arm outgoing cue
actions to send that address to the configured feedback endpoint on the
first start of a cue. Loading, resuming, recovery and rehearsal do not
send cue actions. Export audit log records start, resume, hold and finish
events for the selected stage.

### TimeMachines network clocks

The desktop clock output uses the [TimeMachines Locator Protocol API 2.3](https://timemachinescorp.com/wp-content/uploads/TimeMachinesControlAPI.pdf).
Enter the clock's private IPv4 address to connect on UDP port 7372. The
output polls current state and follows the selected stage's countdown.
Overtime is held at zero on the clock, and the hardware alarm is disabled
for Time Cube countdowns. Compatibility targets C-series PoE firmware
5.4 or later and C-series Wi-Fi firmware 3.4 or later. Use a dedicated
clock for the show and verify it on a bench before production.

Import preview allows editing cue names and durations before applying them.
When PDF text contains no matching cues, the desktop importer can run OCR
on embedded JPEG page scans. The preview reports how many pages contained
eligible scans. Other scanned PDF encodings can be exported to images
before import.

The desktop operator lists detected monitors and can open a fullscreen
confidence window on the selected monitor without starting the LAN feed.
The confidence window and LAN viewers use the same display layouts.

PDF and photo previews can infer durations from a leading or trailing time
range. Verify inferred durations before replacing the rundown.

The Windows installer includes the offline WebView2 installer. The portable
Windows executable uses the WebView2 runtime already installed on the host.
The universal macOS build targets both Apple silicon and Intel.

Desktop CI launches each compiled app with an isolated temporary database,
creates a cue through the WebView, and confirms the database autosave before
uploading preview packages.

### Production run sheets and the confidence layout

Desktop PDF import can read horizontal run-sheet tables with a description,
start/end times and a duration. It also carries the column layout onto
continuation pages. XLSX import recognizes titles above the headers and
start/end columns labelled TIME. The preview flags mismatches between
listed durations and elapsed clock time. It uses the listed durations
when both values are available. Rows with only a start time are imported
as zero-duration cues for review.

In the operator window, choose **50/50 countdown and analogue clock**
under an output’s Layout setting. The two panels sit side by side on landscape displays and
stack on portrait displays.

### Manage confidence outputs

In the operator window, use **Confidence outputs** to add and configure
independent outputs. Each output has its own layout, audience and countdown
size. Layout, audience and size changes are sent to open windows as you make
them. For a desktop output, choose a monitor and fullscreen setting, then
use **Open / apply placement**. **Close window** closes the desktop output
while keeping its settings. For a remote screen, start the network display
feed and open that output’s **Viewer link** on the remote browser.

Output windows contain the presentation only. Long labels remain on one
line with an ellipsis when they exceed the available width.
