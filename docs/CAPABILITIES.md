<!--
============================================================
ORIGINAL SOFTWARE

Creator: Randy Vickers
Software Architect: Randy Vickers
Copyright (c) 2026 Randy Vickers

License: MIT
File Lens is distributed under the MIT License, permitting use,
modification, redistribution, and commercial application, subject to
preservation of the original copyright and license notices; attribution
to File Lens by Randy Vickers is encouraged.
See the LICENSE file.
============================================================
-->

# File Lens: full capability list

Everything File Lens does, area by area, in the current build (Deep Lens included). The overview is in the [README](../README.md); every tool, with its command-line form, is listed by `filelens help` and served to AI agents by `filelens mcp`.

### Websites
Visits pages in an off-screen, sandboxed browser with a temporary session: desktop, tablet and phone screenshots, exact
layout measurements, structure, every network request, scripts scanned for secrets, public source maps, cookies,
trackers, security headers, mixed content and insecure forms.
- **No page or depth limit**: scans as many pages and links deep as chosen, with a time estimate shown.
- **Continues earlier scans**: pages already scanned are skipped; a new scan starts from pages earlier scans found but
  did not reach, so repeated scans add new pages instead of repeating findings.
- **Chrome or Firefox**: the built-in Chrome engine, or the person's own Firefox (attached over WebDriver BiDi when
  started with `--remote-debugging-port 9222`), with its VPN add-on and sign-ins. The public address is checked against
  the computer's own before the scan (red warning when the VPN is off); every page and file is fetched through Firefox.
  File Lens closes only its own tabs. Private container per scan, or **Scan signed in** with sign-in cookies and tokens
  blanked in the saved files. A separate Firefox profile can be used instead.
- **Application report**: a saved scan and/or HAR, HTML, CSS, screenshots, Chrome Recorder JSON and Playwright traces
  tied into one report: each screen with its screenshot, HTML (headings, buttons, forms matched to the requests that sent
  them), style sheets (linked or sharing classes, with used and unused styled classes), requests and back-end calls; each
  recorded step with what it changed and, when timed, the requests it set off; every back-end call with the screens and
  steps that used it; external hosts marked. Typed text is kept only as its length. Saved as REPORT.md and report.json.
- **While it ran**: every script and source map saved; event listeners, code actually used (coverage) and tools a
  page offers AI agents (WebMCP; recorded, never called).
- **Compare**: two captures (two times, or a test copy and the live site) page by page, request by request, and every
  screenshot pixel by pixel with a difference picture.
- **Run offline**: every answer the site sent is saved with the capture, and a stand-in server on this computer plays
  the site back with no internet, in a window that can't reach anything else. It lists what was answered, what the
  copy asked for that wasn't recorded, and what it tried to fetch from the internet. Also works from any saved web
  traffic, and a rebuilt front end can be pointed at it.
- **JavaScript apps and source maps** (read without running): endpoints, routes, settings, libraries, modules and
  function calls; original source files restored from source maps; a line finder; compare two versions.
- **Watch it run**: attach to a running Node/Electron program or browser page on this computer and watch it without
  changing it: every script it loads (saved and fingerprinted), its log and errors on a timeline, network requests,
  WebSocket messages and which functions ran. Then match it with the files (same code, changed code, never loaded,
  only seen running), and check the addresses in the code against the requests actually made.
- **Rebuild checklist**: everything a rebuild of a site or app must match, ticked off only with proof from a
  capture of the rebuild or its code, with a coverage score and a claim check that refuses "done" without proof.
- **Compare two builds function by function**: which functions changed, were added or removed (even in stripped
  programs), with the instructions and calls that differ and "numbers only" changes set apart.
- **Find a feature** (code view): words from a message, menu or API → every matching string, import and function
  name → the functions that use them, ranked, the ones that tie them together, and the chain of calls from the
  program's start (or from an exported function in a library). **Chain of calls** between any two functions.
- **Compare as apps** (Compare screen): two versions of a JavaScript app — files moved or renamed, functions added,
  removed or changed (parameters, calls, size), addresses, routes, settings and libraries.
- **What changed** (`filelens changes old new`): one plain summary from every comparison that fits two versions
  (file facts, program functions, app files and functions, folders, website captures, recorded runs).
- **Your names, comments and bookmarks** in program code (code view: Rename, or click an address): kept per file,
  shown in the disassembly, the function list and feature find; shared with the command line.
- **Notebook** for each file or site: brief, findings with evidence, open questions with what would settle them,
  ideas being tested (settled only with evidence), plan, handoff note and a journal. Shared by the app and the
  command line / AI tools (`filelens notebook <file>`), saved in ~/.config/filelens/notebooks. Both can write at the
  same time: the changes are put together, and nothing is lost.
- **Getting around the code**: Go to an address, a name or a place in the file (offset:0x…), Back and Forward,
  file offsets and sections, a Bytes tab, finding bytes (with ?? wildcards) or text, and one read-only rizin
  command for anything else (`filelens goto`, `cursor`, `address`, `bytes`, `bytes-find`, `rizin`).
- **Kept evidence**: every evidence record (tools, command line, app) is kept per file; browse and search it,
  export it to one fingerprinted file, import it elsewhere (edited records are refused) and compare two exports.
- **Setup check**: `filelens setup` lists the 32 helper programs File Lens uses (found, version, what needs each);
  `setup-plan` gives the install commands, `setup-apply` installs with apt when confirmed.
- **Connect to agent apps**: `filelens connect-plan`, `connect-apply`, `connect-remove`, `connect-check` register
  File Lens's tool server in Claude Code, Codex, Cursor or Claude Desktop (settings backed up first).
- **Several targets at once**: `filelens_open` gives each an id (t1, t2, …); `active` or the id can be used in
  place of a path in any tool; `targets`, `target-select`, `target-close`, `session`.
- **Tool groups and guides for AI agents**: `filelens mcp --essentials` lists 30 tools; `filelens_toolset_enable`
  turns groups on; `filelens_guide` has step-by-step guides for common jobs.
- **Settings from the tools**: `filelens settings`, `settings-set`; the builder's AI model and most it may
  spend per build (`ai-models`, `ai-model-set`, `ai-model-options`), used when a build does not choose.
- **Build projects**: `filelens projects`, `project`, `project-rename`, `project-copy`, `project-open`,
  `project-forget` (to the bin only when confirmed); builds started in the app are added to the list.
- **Windows signature chain**: `filelens signature-chain <exe> [--online]` follows the signer to its root, checks
  each link and its dates, and (online) fetches missing issuers and checks each certificate's revocation list.
- **Picture/3D provider keys from the tools**: `filelens asset-keys`, `asset-key-set`, `asset-key-remove`
  (keys.env readable only by you; builds use it when no key is saved in the app).
- **The builder from the tools**: `rebuild-start` (confirmed; a new build or a round of improvements),
  `rebuild-status`, `rebuild-stop` (stops everything it started), `rebuild-activity`, `rebuild-note`, `rebuild-check`.
- **What is this app folder**: `filelens app-folder <dir>` says what an installed app or game is made with, its main
  program and the tools to use next. **Whole program as C**: `decompile-folder <program> <dir>` (one .c per function).
- **What a library offers**: `filelens exports <dll|so> [name]`: ordinals, addresses and forwarders (Windows), sizes and
  kinds (Linux), without analysing the code.
- **Follow a feature through a JavaScript app**: `filelens feature-follow <app> <text|channel|function>`: page →
  preload → IPC → main process → addresses, with callers and callees.
- **Read a source folder**: `filelens source-import <folder>`: every file (hash, language, lines) honouring .gitignore,
  totals by language, build files, and the JavaScript/TypeScript code graph.
- **Code changes next to run changes**: `filelens runtime-correlate <old> <new> <runA> <runB>`: which run differences
  a code change explains, which none does, and which code changes the runs never showed.
- **Ask about a build**: `filelens rebuild-ask <build> "question" --confirmed`: Claude answers from the folder,
  read-only, with a spending limit; `rebuild-questions` lists them.
- **Software packages**: `filelens deb|vsix|nupkg|maven|oci <path>`: Debian packages, VS Code extensions, NuGet,
  Maven/Gradle metadata and container image layouts, read without installing or fetching anything.
- **Program details**: `pe-overlay`, `pe-unwind`, `elf-deps`, `elf-debuglink`, `dwarf-units`, `yara <file> --rules r.yar`.
- **Firmware details**: `uefi`, `uefi-extract <image> <folder> --select Shell`, `uefi-vars`, `nvs` (ESP32), `vectors --load_address 0x08000000` (Cortex-M, RISC-V).
- **Build computers** (Docker desktops, here or on another machine over SSH): `build-start --packages mousepad mousepad`, `build-act <id> click 640 400`, `build-capture`, `build-checkpoint seed|end`, `build-capture-stop` (drafts), `build-export`, `build-check` (witness stages), `build-measure`, `build-close`. In the app: **All tools**.
- **Bundles**: a capture, its offline copy and its checklist in one ZIP that plays the site offline with only
  Python and can be checked and imported on another machine.
- **Saved web traffic**: HAR, mitmproxy, Fiddler, qlog and Playwright traces.

### Reconstruction and checking
- **Build Brief**: pages, navigation, features, buttons, text, colours and outside services, written as a
  plain-language account of how the site or app is assembled.
- **Builder**: hands the brief to an AI coding agent, which builds a working copy in its own folder.
- **Check a build**: opens the copy and the original side by side, compares them element by element, and runs
  bounded fix rounds that stop when the copy is close enough or stops improving. Time and token use are shown
  throughout.
- Copies are front end only: what is on screen is rebuilt. Server-side parts (code, APIs, AI prompts, data) are
  listed where detected and replaced by working stand-ins.

### Programs
- **File Lens's own code engine** (no outside program needed): reads ELF and PE programs (Linux, Windows, Android
  native libraries) and finds their functions from names, exports, unwind tables and every call; disassembles x86,
  x86-64, ARM/Thumb, ARM64, MIPS, PowerPC and RISC-V; records references to code, data and strings; recognises import
  stubs and functions that never return; reads switch jump tables; and draws each function's **control-flow map**
  (blocks, branches, loops, exits, complexity: `filelens flow-map`). rizin can be chosen instead in the code view.
- **File Lens's own decompiler** (x86 and x86-64, no outside program needed): C-like code for any function, instantly:
  if/else, while and do-while loops, switch statements read from jump tables, `&&`/`||` conditions, calls with their
  arguments, strings, parameters and stack variables (`filelens decompile`; a whole program as one .c file per function
  in seconds with `filelens decompile-folder`). Ghidra can be chosen for a second opinion and for other processors.
- **Windows** (EXE/DLL): version info, icon, manifest, exploit protections, sections and entropy,
  imports/exports, resources, installers and packers, menus, dialogs and string tables, and Authenticode
  verification.
- **Linux** (ELF): libraries, protections (PIE, NX, RELRO, canary, FORTIFY), build ID, compiler, Go/Rust/UPX
  detection.
- **.NET**: assembly metadata, every type, P/Invoke calls, resources, with decompilation to C#.
- **Java** (JAR/.class): classes, methods, packages, with decompilation to Java.
- **Electron apps**: fuses, window settings, IPC channels, secrets and source maps.
- **WebAssembly**: imports, exports, functions, memory, producers, debug names.
- **Go, Rust, Python (.pyc), Flutter/Dart, Erlang/Elixir (.beam)**: versions, modules and packages, every function,
  the program's own code apart from libraries.
- **Ethereum contracts (EVM), Solana programs (sBPF), Linux eBPF, V8 code caches, GPU code (CUDA/HIP)** and **AI
  model files** (GGUF, safetensors).
- **Code view**: every function with disassembly, callers, a call tree, and C-like code from File Lens's own decompiler
  (x86 and x86-64) or Ghidra.
- **Compare versions**: what changed between two versions of any file or folder.

### Running and watching (only after you confirm)
- **Sandbox run** (Linux): files written, programs started, network attempts.
- **Recorded runs**: a program in the sandbox under a real terminal with scripted typing; replay the screen, compare
  two runs.
- **Windows programs under Wine**, in the same sandbox: output, exit, files written (as `C:\` paths), registry
  changes and Windows DLLs loaded. Console programs for now.
- **Debuggers**: GDB and Rizin sessions with stop points, registers and memory, tied to the Code view.
- **Frida on PC programs**: chosen functions' arguments and results.
- **Desktop windows**: read a program's windows, walk through them in the sandbox, pictures, compare.
- **Crash dumps**: why it crashed in plain words, with every thread's call chain.

### Game engines
- **Unity**: version, scenes, assets (pictures, sounds, models, text) exported, IL2CPP classes with method addresses,
  Mono games' C# source; from the game's folder or straight from an Android app file (`.apk`).
- **Unreal Engine**: `.pak` files and IoStore containers listed and extracted; textures to pictures.
- **Godot**: package files, scripts back to GDScript, textures to pictures, extract.
- Install checks for Unity, Unreal, Godot and Rust.

### Firmware, Linux internals and forensics
- **Firmware**: a map of what's inside, CPU guess, and unpacking (own extractor, FAT reader).
- **Linux kernel**: modules (parameters, device ids, signature), kernel images and build configs, device trees, ELF
  notes and unwind ranges.
- **Deep Lens** tab: studies with a tamper-evident custody log, drive images, deleted files, hidden data, timelines.
- **NTFS**: master file table and change journal, read by File Lens itself.

### Network and data
- **Packet captures** (pcap, pcapng) with tshark fields; **SQLite** databases including deleted rows.
- **Radio recordings** (rtl_433) and **logic-analyser recordings** (sigrok, VCD, Saleae): serial, I²C and SPI
  decoded by File Lens itself, checked against sigrok-cli.

### Android
- **APKs**: manifest, permissions, components, resources, every DEX class, smali, certificates and a security
  risk score; the Java source of one class straight from the app file.
- **Phones (no root needed)**: installed apps, pull and inspect, and run-and-watch (windows, network, processes,
  crashes).
- **Frida tracing** on unrooted phones through a traceable copy of the app.

### Documents
- **PDF**: JavaScript, launch actions, embedded files, forms, XFA.
- **Office** (Word/Excel/PowerPoint, old and new formats): full VBA macro source, Excel 4 macros, DDE, remote
  templates, embedded and linked objects.
- **Windows shortcuts** (.lnk): what the shortcut runs, hidden commands, and tracker data.
- **Text and Markdown**: the file's contents in the Overview (first 2 MB); Markdown, such as a scan's BACKEND.md
  and ASSEMBLY.md, shown formatted (headings, lists, tables, code), with a plain-text view. Displayed only, never run.

### X-ray: games
- **Nintendo GameCube and Wii** discs (including NKit): game identity, every file, contents of game data
  packages, extract all files, convert sound to WAV and video to MP4, and rebuild the main program and modules
  from source.
- **Cartridges**: NES, SNES, Genesis, Game Boy / Color / Advance, Nintendo 64, Atari 5200; Dreamcast discs.
  Each program opens in the code view for its processor.
- **PSP**: settings, every file, and the game's music with replacement limits.

### Evidence and reports
Every observation has a stable evidence ID, the target's SHA-256 and the File Lens version. A notebook keeps the
brief, findings linked to evidence and open questions, and exports to a Markdown report.

### For AI agents
A command-line agent and an MCP server expose File Lens's inspections as tools, so AI agents can use File Lens
directly.

### Progress against REA and Craft Anything
`docs/PARITY.md` checks every REA (255) and Craft Anything (325) tool against File Lens, each on a real file. Today:
**380 has it** (many "and better"), 115 partly, 103 missing. Still to come: Apple programs (needs a Mac), rebuild
tracking, and notebook and workbench features.

