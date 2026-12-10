# File Lens — "Light-table" UI design

A design prototype only. Open `index.html` in Chrome. Nothing here touches the FileLens repo.

## The idea
File Lens is an examiner's bench, not a SaaS dashboard. The look borrows from evidence
labs, engineering paper and instrument panels instead of the usual AI look (purple
gradients, glass cards, rounded pills, emoji icons, big friendly hero banners).

- **Palette:** ink-black and bone (Darkroom) or paper and ink (Daylight). One signal colour
  (amber) for "look here"; one alarm colour (oxide red) for high findings. Nothing else.
- **Type:** Instrument Serif for plate titles (editorial, calm), IBM Plex Sans Condensed for
  text, IBM Plex Mono for every fact, offset, hash and evidence number.
- **Shapes:** square corners, hairline rules, amber crop marks on panels, a faint 24 px grid.
- **Severity** is a coloured tick on the row's left edge plus a letter (H M L I), never a pill.
- **Risk** is an analog meter with a needle, not a donut chart; it says "static only — not a verdict".

## Layout (the same everywhere)
| Area | What it holds |
|---|---|
| **Case strip** (top) | The open target: name, kind stamp, SHA-256, evidence count, open cases list. Mode switch **Static / Live / Build** (Live and Build always ask before running anything). Darkroom/Daylight switch. |
| **Rail** (left) | *Case plates*, which change with the target (an APK shows 13, a website 7, a shortcut 1), then the tools that are always there: Intake, Live, Workbench, System. |
| **Plate** (centre) | One numbered plate at a time ("PLATE 07 — DEX & Smali"). |
| **Ledger** (right) | Always visible: **Evidence** (every record), **Notebook** (brief, findings linked to evidence, open questions), **Activity**. Exports: report, JSON, HTML snapshot. |
| **Command line** (bottom) | Mirrors the agent's CLI. Press `/` or Ctrl+K: `uses SmsManager`, `compare`, `phone-run --trace`, `decompile 0x401a20`. Status lights for rizin, Ghidra, JADX, Frida, phone and MCP. |

Every row has an **E-xxxx ＋** button: one click pins that fact into the notebook.

## Where every feature lives
The **Feature index** plate (System ▸ Feature index) lists every feature and jumps to it.

- **Intake:** Open anything (file, folder, drop, website, phone), Cases.
- **Android app:** Overview, Manifest, Permissions, Components, Resources, Files, DEX & Smali
  (JADX, who-calls), Native libraries, Certificates, Network trust, Security, Size, Build Brief.
- **Windows / Linux programs:** Overview, Signature, Protections, Sections, Imports & exports,
  Interface text, Strings & indicators, Code view (rizin + Ghidra), Run in sandbox (Linux), Build Brief.
- **Websites:** Pages & screenshots, Requests, Scripts & secrets, Cookies & trackers,
  Security headers, Forms, Build Brief.
- **Documents & code:** Office macros, Excel 4, DDE & links, Embedded objects; PDF actions,
  attachments, objects; Java; .NET; Electron; WebAssembly; Windows shortcuts.
- **Live:** Android phone (apps, copy & inspect, run & watch with a film strip and event lanes),
  Frida trace (traceable copy, install, put original back), Linux sandbox, Visit website.
- **Workbench:** Compare versions (+ / − / ~ diff), Builder (live log, spend bar),
  Check a build (original vs rebuild side by side, FEATURES table), Pictures & 3D (keys, budget).
- **System:** Agent & MCP (all 28 tools), Tools & keys (helper status), Recognised only
  (types that are named but have no inspector yet, marked *planned*).

## Safety shown in the design
Anything that runs code or changes a phone sits behind an oxide-red **gate** with an
"I understand" box: Run in sandbox, Run and watch, Install (replaces app), Remove.
Missing helpers turn a feature off with a note instead of breaking.

## Direct links (for reviewing)
`index.html#security@apk`, `#code@exe`, `#phone@apk@light`, `#index@apk`, `#o-macros@doc`, `#w-pages@web`.

## Prototype limits
Sample data only; the evidence ledger shows the APK's records on every target; buttons
other than navigation, pin, theme and mode do nothing.
