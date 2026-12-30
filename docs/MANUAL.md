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

# File Lens — user manual

File Lens opens anything — a file, a folder, a website, a game disc or a phone app — and shows what it is, what it does and how it is put together. It can also build a copy of a website or app and check that copy against the original.

This manual grows with File Lens: every new or changed feature is written up here.


## 1. The screen

- **Top bar** — the open study's name, kind, fingerprint (SHA-256) and number of evidence items. On the right:
  - **STATIC / LIVE / BUILD** — jump to the plates for reading files, for running things, and for building copies.
  - **◉ Deep / ◌ Clean room** — how closely File Lens may look (see section 2).
  - **Normal | 3D** — the look. File Lens opens in 3D: the study stands on the table as a hologram, the plates are on the
    ring at the bottom. Normal is the flat look. Switching keeps the open study, your notes and your place.
    If 3D cannot run on a computer, File Lens opens in Normal and says so.
  - **◐ Daylight / Darkroom** — light or dark colours, in the Normal look.
- **Left rail (plates)** — each plate is one part of the study: Overview, the target's own inspector, Code view, and the plates that are always there (Open a study, Android phone, Compare versions, Tools & helpers, Feature index, Manual).
- **Right panel** — **Evidence** (every observation, with an id and where it was found), **Notebook** (your findings and questions) and **Activity** (what File Lens did).
- **Command line** (bottom) — type a command or press `/`. Examples:
  - `open` — choose a file; `open /path/to/file` — open that file straight away
  - `folder` — choose a folder
  - `website example.com` — inspect a website
  - `go code view`, `go x-ray` — jump to a plate
  - `theme`, `static`, `live`, `build`, `close`

### The 3D look

- Drag to turn the hologram, scroll to move closer. Click a part to look inside it; **Show all** lists every plate.
- **Together / Apart** opens the file into its real parts. Sizes and colours come from the file itself. A long list opens a few parts at a time; the slider and the arrows under it reach every one.
- **Select a part** to read what such a thing is for, and below that what was found in this one. Esc closes the explanation, Esc again puts the part back.
- **While File Lens works**, the room shows the step it is on: for a website what its hidden browser shows right now, for an Android app the file it is reading. When something can't be opened, the room says why.
- **A scanned website** has three views at the top. **Layers** takes one page apart: its picture, the biggest images on it, the measured layout and what the browser asked for. **Devices** shows the page at desktop, tablet and phone width. **Files** lists everything that was saved and every address that was asked for. Another page is chosen beside them. What was not measured or not saved is not drawn, and a tablet picture that could not be taken is named with the reason.
- **Motion** (top right) starts and stops all movement. It starts switched off when this computer is set to show fewer animations. File Lens remembers what you choose.
- On a monitor that stands upright, the room is above and the panels are below it. On a 4K screen letters and panels grow with the window.
- Commands: `3d`, `normal`, `take apart`, `put together`, `spin`, `reset view`, `show all`.
- In Clean room the hologram shows nothing from inside the file.
- When another program is using the graphics chip, the room moves less so that typing stays quick.

## 2. Deep and Clean room

The switch in the top bar decides how closely File Lens may look at a target.

- **◉ Deep** (default) — every tool: File Lens reads inside targets (code, scripts, decompiling, tracing).
- **◌ Clean room** — nothing inside a target is read, and nothing that was read inside earlier is shown. File Lens works only from what can be seen from outside: screenshots, layout, words, behaviour, network addresses, file name, size and fingerprint.
  - Actions that read inside are refused with the reason, for example *"Clean room is on: this opens a program's machine code, so it is not done."*
  - Website inspections take no scripts, style sheets or font files.
  - Where File Lens did not look, it says *"not looked at (Clean room)"*, never zero.
  - A build started in Clean room tells the builder to work only from what File Lens observed. It needs a new or empty folder, or the folder of a build that was only ever in Clean room. A build that was worked on in Deep is not continued, checked or shown in detail there.
  - What comes from your own actions is still used: how you ran a program and what it did, an app you put on your phone (with the name the phone shows for it), the notes you wrote.
  - The switch counts for the window, the command line, the AI tools and Deep Lens alike. It does not limit an AI program that runs outside File Lens and opens files itself.

Click the switch to change it; File Lens remembers your choice. The file that is open is looked at again in the new mode. What you typed, your notebook and a running build stay. Work that was begun in Deep runs to its end. When it reads inside, its answer is no longer shown once Clean room is on: start it again in Deep. A website scan begun in Deep is not lost: its steps and its result are shown when Deep is on again. What Deep had shown or found before comes back when you switch back.

The command line and the AI tools can switch Clean room on. Only you can switch to Deep, in the top bar. If the settings can't be read, Clean room is on until you switch: Deep then starts new settings and keeps the old file beside them.

## 3. Opening a study

Use the **Open a study** plate, the command line, or drag a file onto the window.

- **Open file… / Open folder…** — any file or folder.
- **Inspect website** — type an address.
- **Look for a phone** — an Android phone connected by USB (see section 9).

File Lens first reads only the start of a file (64 KB) and its fingerprint, then says what it is (**Overview** plate) and opens the matching inspector. Large files are read in pieces, not loaded whole.

Files packed like a ZIP (Android apps, Java archives, documents, recordings) are unpacked only up to set sizes, so that a small file made to swell can't use up the computer's memory; what was not read is named in the report, and then finding nothing says nothing about those parts. The export of a build computer is refused when a secret you declared cannot be searched for, or a file could not be searched to its end.

For a text file, the Overview also shows its **Contents** (the first 2 MB). Markdown files, such as a scan's BACKEND.md and ASSEMBLY.md, are shown formatted with headings, lists and tables; **Show plain text** switches to the raw text. The file is only displayed, never run.

## 4. Websites

1. Type the address and press **Inspect website**.
2. Choose how many **Pages** and how deep (**Link depth**) to go, then **Run full inspection**.
   - **No limit**: any number of pages and any link depth. File Lens shows an estimate beside them (roughly a minute a page).
   - **Skip pages already scanned** (shown once a site has been scanned): leaves out every page earlier scans of the site already did (Chrome or Firefox), starts from the pages they found but did not reach, and tries failed pages again. The count of pages done and still to do is shown beside it.
   - **Browser**: **Chrome (built in)** or **Firefox (your VPN)**. Firefox scans use your own Firefox, with its VPN add-on and sign-ins.
     Firefox must be started with its control switch: `firefox --remote-debugging-port 9222` (add it to the Firefox launcher once).
     Each scan: **1. Use my Firefox**, then **2. Check VPN address**. File Lens shows the address Firefox uses beside the computer's own and
     warns in red when they match (VPN off); the scan starts only after this check. File Lens opens its own tabs, closes only those, and
     **Let go of my Firefox** leaves Firefox open. Every page and file is fetched through Firefox, so all of it goes through the VPN.
     Each scan runs in a private container emptied afterwards; tick **Scan signed in** to use your sign-ins instead (cookies and tokens
     are blanked in network.har). Without a Firefox started that way, a separate Firefox profile can be used instead. Firefox capture folders end in "-firefox".
   - **Watch it live**: while it runs you see the page as File Lens's hidden browser draws it (desktop, tablet and phone size), the step it is on, a clock, and every page with a tick when done.
   - **Testing controls.** With **Scan signed in**, File Lens presses nothing. Otherwise it opens each page in a separate disposable profile, loads it twice to identify controls and checks each one again at click time. Consent prompts and controls can differ from the scan. It tries buttons, tabs, switches, menus and folding sections, including lookalikes. It skips form submit buttons and some actions identified by English labels, such as buying, deleting or signing out. It may miss controls inside frames, web components or closed menus.
   - **What can reach the site.** File Lens blocks requests other than GET and HEAD during a press and stops the page from opening a window or navigating away. Ordinary page loads still make their own requests. GET and HEAD may carry cookies set in the disposable profile and can change server state. Discarding that profile keeps its storage separate from the scan and the next page. Server changes remain. Test only where you have permission.
   - **Reading the results.** Before each press File Lens checks protection in the page and every frame. It stops if a frame fails to confirm protection or a worker could send data. The report lists what was held back and why pressing stopped, including the ten-minute limit per page. Nearby text, IDs or numbers distinguish similar controls. The Build Brief includes what happened when each control was pressed.
   - **Partial results**: when a step gives nothing (a movement that could not be measured, a picture that could not be taken, a script that did not arrive), the page's card names it with the reason, and the line at the top counts them. The Build Brief and `capture.json` say the same. "Not measured" never means "there is nothing".
   - **What network.har keeps**: the contents (headers, cookies, sent data and answers) are saved only for the site's own requests. A request from a frame of another site, or of one nobody can name, is only noted: its address, method, kind, status, times, sizes and kind of content, with a note saying why there is nothing else. The page of a frame that comes from another site is that site's: what was sent to ask for it is kept, its answer is not. The stand-in plays none of these back.
   - **Not in the list of requests**: what service workers and shared workers of the site ask for by themselves, and (in the built-in browser) part of what a page sends while it is left. The browser does not say who sent it, so File Lens can not tell it from its own downloads. A company that is only used there is missing from the results.
   - **Survey first** (top of the website screen): four levels. 1 Quick look reads robots.txt, every sitemap and the home page links and groups the pages into one-off pages and groups sharing a design (translations fold into their pages; sections that exist only in translations are marked and left unticked; areas that probably need sign-in are marked and left unticked). 2 Standard opens one example of each kind of page (title, size, outside companies). 3 Deep reads the scripts those pages loaded and maps the back end. 4 Everything opens a second example of each group to check the design is shared (if not, more examples are ticked) and counts each page's controls. The table's ticked rows go to the full inspection with **Scan these**, which visits exactly those pages. Saved as survey.json and SURVEY.md under website-surveys.
   - **It maps the back end** (the **Back end** tab and BACKEND.md): the site's own servers; every API call it made, grouped (tRPC, GraphQL, REST), with each answer's shape and an example (personal values hidden); the outside companies it uses (payments, sign-in, age check, bot check, storage, hosting, analytics, monitoring); the AI providers, models, routes and costs named in its scripts; and its plans, prices and coin packs. Every item names the file and place it came from. The Build Brief carries it, and the builder makes a local stand-in server with the same calls, answers, prices and AI model list (one provider setting for real keys). For an older scan: `filelens backend <capture>`.
3. The plate fills with tabs:
   - **How it's put together** — pages, sections, reusable parts, layout rules, interactions, services, build order.
   - **Findings**, **Pages**, **Network**, **Scripts**, **Cookies**.
   - **Build Brief** — everything a builder needs to copy the site (see section 5).

What File Lens measures on every page, at desktop (1366 px) and phone (390 px) width: every box's place and style, every line of text as drawn (words, line breaks, font, size, weight, colour), a full-length screenshot (also cut into sections), a plain screenshot with pictures hidden, rows that move by themselves (carousels: how far, how often, where they stop), the web fonts used, and how things animate.

### Application report

On the start screen, open **Application report** (Intake, 03).

1. Pick a **Saved scan**, click **Add files…**, or both. Files can be HAR files (from Chrome, Firefox or other tools), saved HTML pages, CSS files, screenshots (PNG, JPEG, WebP, GIF, BMP), Chrome Recorder JSON and Playwright traces (.zip).
2. Click **Build report**. A large HAR can take a minute.
3. The tabs:
   - **Screens** — each page with its screenshot, headings, buttons, forms (and the request each was sent as), style sheets, how many of its classes are styled, what it loads and its back-end calls.
   - **What the user did** — every recorded step with what it changed. When the recording has times, the requests each step set off.
   - **Back-end calls** — every call, how often, and which screens and steps used it.
   - **Hosts** — every host, with external ones marked.
   - **Report text** — the report as saved.
4. **Open report folder** shows REPORT.md and report.json.

How files are tied together: HTML by its saved address (Chrome's "saved from" note, canonical link or og:url); style sheets by the HTML that links them, or by shared classes; screenshots by address, page number in the name (page-03-…) or the time in the name ("Screenshot from 2026-12-18 10-04-33.png"); requests by the page the recording names, or the last page load before them. Typed text is never kept, only its length. Anything that could not be tied is listed at the top of the report.

## AI: tearing down and building

The **✦ AI** button at the top opens the AI window:

- **Tear down / inspect with** and **Put it back together with**: two separate choices, each an AI and a model. The AIs are the subscription programs found on this computer (Claude Code, Codex, Grok Build, Gemini CLI, OpenCode: installed? signed in?) and the **extra slot**: OpenRouter or any other address that speaks the Anthropic API, a model and your key (kept encrypted).
- **Ask the AI to tear it down**: the inspecting AI gets every File Lens tool, takes the open target (or any path or website) apart and answers your question with the evidence. It only reads. Earlier questions and answers are kept.
- File Lens sets no spending limits; each AI uses your own subscription or account as you like.

Command line and agents: `filelens ai-models` (what is installed and chosen), `filelens ai-model-set inspect codex` / `ai-model-set build grok grok-build`, `filelens ask <path or address> "question"`, and settings `aiExtraAddress`, `aiExtraModel` (key: `FILELENS_AI_EXTRA_KEY` or `OPENROUTER_API_KEY` in `~/.config/filelens/keys.env`).

## 5. Building a copy and checking it

On a website's **Build Brief** tab:

1. **Build a copy** — give it a name (used for its folder) and any notes (for example, where stand-in pictures are). The look is "Match the original pixel by pixel and word by word". Press **Start building**.
   - The builder is the AI you chose for putting it back together (the **✦ AI** button at the top, or the choice under the build panel's heading): your Claude Code, Codex, Grok Build, Gemini CLI or OpenCode subscription, or the extra slot (OpenRouter or any address that speaks the Anthropic API, with your key). File Lens sets no spending limit.
   - The copy must be **fully interactive** like the original: every control the scan pressed has to do the same in the copy.
   - When the build finishes, File Lens starts the copy on this computer and **opens it in your browser** (**Open it in the browser** opens it again).
   - **Build progress** shows the builder's plan with ticks, the time so far, and the copy running live next to the original.
   - **Original on top** — lay the original over the live copy: **Overlay** (with a see-through slider) or **Difference** (matching parts turn black). **Wide view** gives the comparison the whole width.
2. **Check a build** — builds the copy, opens it in a hidden browser and measures it exactly like the original. The result (LAYOUT-DIFF.md in the build folder) has, per page:
   - **Text, line by line** — every line that is missing, extra, wrapped differently, out of place or in the wrong type, with the exact correction.
   - **Pixels** (pictures hidden on both) — the share of pixels that differ and the worst regions, each with a side-by-side picture.
   - **Boxes** — elements out of place and the correction ("move 12px up").
   - **Movement** — carousels that move differently from the original's.
   - The page's result is the lowest of these.
3. **Match the original** — check, correct, check again in rounds. It stops at your target, when a round no longer improves things, or at the round limit. A round that makes the copy worse is undone. Time and tokens are shown for every round (MATCH-ROUNDS.md).

Build targets (the **Build** list): web app (React), iPhone and Mac (SwiftUI), **Godot 4**, **Unity**, **Unreal Engine 5** and **Rust**. File Lens finds each engine on this computer (Tools & helpers lists them); when one is found the builder builds and checks the project with it, and when it is missing the panel says how to get it and the builder still writes the whole project.

Pictures: the copy keeps the original's picture frames (number, size, shape, corners, place); what is in them does not matter. Your own picture key (fal.ai, OpenAI, Meshy) lets the builder make pictures; without one, frames are boxes or use pictures you provide.

## 6. Programs: Windows, Linux, .NET, Java, Electron, WebAssembly

Open the program file. Its inspector shows identification, signature, protections, imports, resources, strings and findings. **Code view** lists every function with its disassembly, where each function, import and string is used, callers, a call tree and each function's control-flow map, on File Lens's own engine (no outside program needed; rizin can be chosen in the Engine menu). The **C code** tab shows the function as C from File Lens's own decompiler for x86 and x86-64 programs, straight away; when Ghidra is installed, choose **Ghidra** above the code for its version (and for ARM and other processors). **Compare versions** compares two versions of the same file.

## 7. X-ray — game discs

X-ray reads Nintendo **GameCube** and **Wii** disc images (`.iso`, `.gcm`, including NKit-shrunk `.nkit.iso`) and GameCube programs (`.dol`).

1. Open the disc (`open /path/to/game.iso`, or Open file…). The Overview says what game it is.
2. The **X-ray** plate shows:
   - the game's name, ID, region, publisher and its banner text;
   - **What the game is made of** — every file type on the disc, how many and how big;
   - **Inside the game's data packages** — for games that use Retro Studios packages (Metroid Prime 1–2): how many levels, 3D models, textures, animations, sounds and texts they hold;
   - the **Main program** — its code and data sections and where it starts;
   - **Every file on the disc** — with a filter.
3. Buttons:
   - **Extract all files** — copies every file off the disc into a folder next to it, named "… (X-ray files)", keeping the disc's folders. **Extract all files to…** lets you choose where.
   - **Open the main program in the code view** — opens the game's program (PowerPC) with its functions and disassembly.
   - **Convert to easier formats** — after extracting: sound (`.dsp`) to **WAV** and videos (`.thp`) to **MP4**, into a folder "… (X-ray converted)". The extracted files are not changed. Videos need ffmpeg.

- **Rebuild the main program from source** (GameCube discs and `.dol` files): File Lens turns the game's main program into PowerPC (Gekko) assembly source with a label at every branch target, assembles and links it at the original addresses (GNU tools: `sudo apt install binutils-powerpc-linux-gnu`) and checks the rebuilt program is identical, byte for byte. Metroid Prime 2: Echoes: 952,140 instructions, rebuilt identical in 12 seconds, and the rebuilt disc plays in Dolphin.
- **Rebuild the program modules (.rel) from source**: the same for every program module on the disc (each module's header, data and relocation tables kept as bytes). Echoes: 86 of 86 modules identical, 681,284 instructions, 20 seconds.

Limits today: Wii game data is encrypted, so for Wii discs only the header is read. Textures, 3D models and game text inside the packages are counted but not yet converted.

The disc is read in small pieces (a few MB of a 1.4 GB disc) and copied in chunks, never loaded whole.

## 7a. Game cartridges and Dreamcast discs (X-ray)

- File Lens recognises cartridges by their bytes: Atari 5200, NES, Super Nintendo, Sega Genesis, Game Boy / Color, Game Boy Advance, Nintendo 64; and Sega Dreamcast track lists (`.gdi`) and data tracks (title, maker, product, version, date, main program).
- The **Code view** opens a cartridge's program for its processor (6502, 65816, 68000, SM83, ARM, MIPS).
- **Reassemble into source code** (Atari 5200 so far): File Lens writes assembly source (ca65) for the whole cartridge into a folder next to it, assembles it and proves the rebuilt cartridge is identical (SHA-256, byte for byte). The folder has `game.s`, `game.cfg`, `build.sh`, `rebuilt.a52`.

## 7b. PSP discs: the game's music (X-ray)

1. Open the disc image (`.iso`) with **Open a study**, or type `open <path to the .iso>` in the command line.
2. The **X-ray** plate shows the game's title, disc ID and version, and whether its main program can be read.
3. **Music and sound** lists every track, by folder: the file, its format (for example ATRAC3plus, 64 kbps, stereo,
   44.1 kHz), its length, its size, and the **Longest replacement**: how long a new track can be at the same bit
   rate without moving other files on the disc.
4. To replace a track with your own edit or remix, follow the steps under the table:
   - save your track as a WAV file at the sample rate shown (44.1 kHz stereo for most games);
   - keep it no longer than the track's Longest replacement time;
   - convert it to the game's format (ATRAC3plus needs Sony's PSP sound tool, which is not freely available; the
     free atracdenc makes ATRAC3, not yet tested in place of ATRAC3plus);
   - putting the track into a copy of the disc from this screen comes next; the original disc image is never changed.
5. **What the game is made of** and **Every file on the disc** list all the files, with a filter.

## 8. Documents: PDF, Office, shortcuts

- **PDF** — scripts, actions, attachments.
- **Office** — VBA and Excel 4 macros (with their code), DDE, remote templates and links, embedded objects.
- **Windows shortcuts (.lnk)** — what it runs, arguments, icon, the computer it was made on.

## 9. Android: APK files and phones

- **APK file** — open it, then **Open full APK inspection**: manifest, permissions, components, resources, DEX and Smali, native libraries, certificates, network trust, security findings, SDKs, Build Brief. For the Java source of a single class, `filelens java-source <app.apk> <class>` is enough (also under **All tools** and for an AI; `.aab`, `.xapk`, `.apkm`, `.apks` and `.dex` work too): the jadx that comes with File Lens reads the app, about 20 seconds for a big one, and the source is kept for the next time.
- **Android phone** (USB, no root needed) — list apps, copy one to the computer and inspect it, **Run and watch** an app (screens, network, files; always asks first), install and remove apps.
- **Frida tracing** — makes a traceable copy of an app and reports what it does while running (network, files, encryption, personal data it reads). Needs Python frida, smali/baksmali, zipalign, apksigner and keytool.

## 10. Running a Linux program in a sandbox

On a Linux program's inspector, **Run** starts it in a sandbox (only after you confirm) and records what it does: files, network, processes.

## 9a. Godot games

Open a Godot game's folder, its `.pck` file, or a game program with the package built into it. The **Godot game** plate shows:

- the Godot version and package format, and every file in the package with its project path and size;
- an MD5 check of every file against the checksum Godot stored;
- what the package holds, by kind (scripts, scenes, textures, sounds, translations…);
- any script as text: compiled scripts (`.gdc`, Godot 4.0 to 4.7) are turned back into GDScript on their original line numbers. Godot does not keep comments, so they are missing;
- any texture as a picture: the PNG or WebP stored inside it, or raw pixels written as PNG. Textures compressed for graphics cards are named, not decoded;
- **Save all scripts as text…** and **Extract all files…** write into a folder you choose. Extract also writes each texture as a picture and each compiled script as GDScript, under the project's own names. Encrypted files are skipped.

The agent has the same: `filelens godot <path>`, `filelens godot-script <path> src/Main.gd` (or `all <folder>`), `filelens godot-extract <path> <folder>`, `filelens godot-picture <path> assets/cursor.png <file>`.

## 9b. Unity games

Open a Unity game's folder (the one with the program and the `<Name>_Data` folder). The **Unity game** plate shows:

- product, company, Unity version, platform, and how the code is kept: **IL2CPP** (C# compiled to machine code) or **Mono** (.NET assemblies);
- for IL2CPP: every assembly and class with its fields (and their types), properties and methods (parameters, return types), read from `global-metadata.dat`, and each method's address in `GameAssembly.dll`, ready for the Code view;
- for Mono: every class in the game's .NET assemblies; pick one to see its C# source (decompiled with ILSpy, kept so each class is done once);
- every scene, by its project path when it is in an asset bundle;
- every object in the data files and asset bundles by kind (textures, meshes, sounds, materials, scripts, game objects…), with a search by name, kind or project path.

**Taking assets out.** In *Find objects*, click a picture, sound, model or text object to look at it (pictures show, sounds play) and save it. **Save pictures, sounds, models and text…** writes everything that matches the name and kind into a folder you pick: pictures as PNG, sounds as OGG/WAV/MP3, models as OBJ, text files as they are. A few things are not taken out yet and are listed with the reason: "crunched" pictures, some mobile formats (ASTC, PVRTC; ETC1/ETC2 are decoded), BC7, and Vorbis sounds whose setup header is not in File Lens's table (those are saved as the original FMOD bank, .fsb).

Bundles packed with LZ4 or LZMA are opened. The agent has the same: `filelens unity <folder>`, `filelens unity-classes <folder> <name>`, `filelens unity-objects <folder> <name> <kind>`, `filelens unity-source <folder> <assembly> <class>` (Mono), `filelens unity-export <folder> <out folder> [name] [kind]`.

These five also take an **Android app file** (`.apk`) in place of `<folder>`, on the command line, for an AI and under **All tools**. File Lens unpacks only the Unity parts into a temporary folder, reads them there and removes the folder again; the app file is not changed. An app file that is damaged, or made to write somewhere else or to fill the disk, is refused. Apps from the Play Store often keep the compiled program in a second file (such as `split_config.arm64_v8a.apk`): then the classes are listed without addresses, and the report says so. The **Unity game** plate itself is for a game's folder.

## 9c. Unreal Engine games

Open the game's folder (the one holding `Engine` and `<Game>`), its program, or a `.pak` / `.utoc` file.
The **Unreal Engine game** plate shows:

- the engine version and build, read from the program (for example `++UE5+Release-5.1-CL-23901901`), and the platform;
- the code modules named in the program, with the game's own module first;
- every package: `.pak` files (versions 1 to 11) and IoStore containers (`.utoc` + `.ucas`), with file counts,
  compression and encryption;
- every file inside, searchable. Pick one to see it: settings and text as text, pictures as pictures, anything
  else as its first bytes.

**Extract all files…** (or only those matching the search) writes them into a folder you choose, keeping their
paths. Each file from a `.pak` is first checked against the SHA-1 Unreal stored for it.

- Zlib, Gzip and LZ4 are unpacked. Files packed with **Oodle** (Epic's closed compressor, the default in newer
  games) are listed but not taken out yet.
- If a package's file list is encrypted, a box asks for the game's AES key (64 hex characters, or base64).
- IoStore keeps each `.uasset` and its `.uexp` together as one file.

**Textures as pictures.** Click a texture's `.uasset` to see it, or use **Save textures as pictures…** to write
every texture (or those matching the search) as PNG files in their folders. DXT1/3/5, BC4, BC5 (normal maps, with
the blue channel rebuilt), BGRA8, RGBA8, G8, half/float and ETC are decoded; BC7 and ASTC are listed as not decoded.
This works for games that keep their packages in `.pak` files; IoStore (Unreal 5) packages use Unreal 5's own layout
and are not read for pictures yet. Command line: `filelens unreal-textures <game> <folder> [query]`.

Command line: `filelens unreal <game> [query]` and `filelens unreal-extract <game> <folder> [query]`, both with
`--key` for encrypted games. Agent tools: `filelens_unreal`, `filelens_unreal_extract`.

## 9d. Game engines on this computer

**Tools & helpers** lists Rust (cargo), Godot 4, the Unity Editor and Unreal Engine 5: found or not, the version,
and where. It looks on the PATH, in Unity Hub and Epic Games folders (Linux, Windows, Mac), Unreal source builds,
Flatpak, and engines File Lens installed itself.

- **Godot 4** and **Rust** are free and need no account: **Install…** asks first, downloads the official build,
  checks it against the checksum its publisher gives (SHA-512 for Godot, SHA-256 for rustup), and stops if it
  does not match. Godot goes into `~/.local/share/filelens/engines/godot`; Rust into `~/.cargo` and `~/.rustup`,
  without changing your shell start-up files.
- **Unity** and **Unreal** need an account and their own installers: **Get it…** opens their download page.

Command line: `filelens engines`. Agent tool: `filelens_engines`.

## 10a. Deep Lens: forensic studies

The **Deep Lens** tab (Workbench) keeps forensic studies in `~/Documents/DeepLens-cases`. Studies in the original `~/DeepLens-cases` folder stay there and appear as **Previous folder** in the study picker. Matching names in the two folders remain separate. If Documents syncs to a cloud service, check your sync settings before adding sensitive files. You can choose another folder with `deeplens ui [cases-folder]`. Adding a file or folder to a study copies it read-only, records its fingerprints (SHA-256, SHA-1, MD5), and writes every action to a custody log. Each log line holds the previous line's fingerprint, so **Verify integrity** shows any later edit. Checks run automatically when something is added; **recipes** run a chosen set:

- **release-check**: one of your own app releases against your source (Android manifest, full decompile with your name map, Python packages, secrets, what differs from Git).
- **windows-check**: an installer, archive or drive image unpacked, every Windows program's signature checked, ClamAV and YARA leads.
- **drive-check**: a drive image's partitions, file systems, every file with its times, deleted files (listed and recovered), NTFS hidden streams and changed times, leftover space, and files carved from raw data.

**Copy a drive** makes the image first (it asks, needs administrator rights and never copies the system disk). The **timeline** puts everything with a time in order. **Write report** saves HTML and JSON. The same is available to agents as `filelens deep <command>` and the `deeplens_*` MCP tools.

## 10b. Games (Game Enhancement)

**Workbench → Games** (or the *Game Enhancement* entry in the start menu, which opens File Lens on this tab).

1. Each game is a card with its picture. **Play enhanced** starts it with the sharper picture; **Original** starts it as the console drew it.
2. Move with the mouse, the arrow keys or a game controller (stick or d-pad). Enter or Cross = play enhanced; O or Square = original.
3. The top line shows the controller found (PS4/PS5, Xbox or other, by Bluetooth or cable) and whether Dolphin (GameCube, Wii) and RetroArch (Super Nintendo, PlayStation) are installed. **Look again** checks after you pair a controller.
4. **Rendering quality settings on this computer**: GameCube/Wii 1x (original) to 6x (4K); PlayStation original or 2x. Higher levels need a stronger graphics chip. Enhanced GameCube/Wii also turns on 8x texture filtering; Super Nintendo uses xBRZ edge smoothing.
5. While a game runs File Lens steps aside. Additional controller inputs: **PS** closes the game and brings File Lens back · **touchpad** switches original / enhanced look · **Share** quick save · **L3 + R3** quick load. **Close game** on the tab does the same as PS.

Saves are shared with the plain emulators; the game files are never changed. The game list is `~/.config/filelens/games.json` (game files in `~/Games`, pictures in `~/.local/share/game-enhancement/pictures`, named after the game's id). Command line: `filelens games`, `game-level SYSTEM LEVEL`, `game-plan GAME`, `game-play GAME --confirmed true`, `game-stop`.

## 11. Evidence, notebook and reports

Every observation becomes an evidence item with an id, where it was found and whether it was observed or derived. Tick items to link them to a finding in the **Notebook**. **Export report** saves the study.

A website that has changed since your last notes gets a new notebook. As long as that one is empty, the Notebook tab offers your earlier notes about the same address: **Go on with these notes** copies them into the new one. The earlier notebook stays as it is.

## 12. Tools & helpers

The **Tools & helpers** plate lists the programs File Lens uses on this computer (rizin, Ghidra, JADX, sandbox, adb, Frida, Claude Code, ffmpeg…). A missing helper turns off only its own feature, with a note.

## 13. For agents: command line and MCP

`node dist-agent/filelens.mjs help` lists the agent commands; `filelens deep help` lists Deep Lens's; `filelens mcp` runs File Lens as an MCP server (with the `deeplens_*` tools) so an AI agent can use it.
