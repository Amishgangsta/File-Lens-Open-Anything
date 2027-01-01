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

English · [Deutsch](docs/README.de.md) · [Español](docs/README.es.md) · [Português (Brasil)](docs/README.pt-BR.md) · [Français](docs/README.fr.md) · [Italiano](docs/README.it.md) · [Polski](docs/README.pl.md) · [简体中文](docs/README.zh-CN.md) · [日本語](docs/README.ja.md) · [Русский](docs/README.ru.md)

<p align="center">
  <img src="build/icons/256x256.png" alt="File Lens application icon" width="128">
</p>

<h1 align="center">FILE LENS</h1>

<h3 align="center">Open Anything. Understand Everything.</h3>

<p align="center">
  <strong>Reverse Engineering · Software Reconstruction · Game Remastering · Application Development · Digital Forensics</strong>
</p>

<p align="center">
  Understand how software works. Turn evidence into working software.<br>
  Verify the result against the original — or build something entirely new.
</p>

<p align="center">
  <img alt="Linux · Windows · macOS" src="https://img.shields.io/badge/Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-desktop-2d81ff?style=flat-square">
  <img alt="250 MCP tools" src="https://img.shields.io/badge/tools-250%20MCP-f5a623?style=flat-square">
  <img alt="Runs on your computer" src="https://img.shields.io/badge/runs-on%20your%20computer-2ea043?style=flat-square">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2ea043?style=flat-square"></a>
  <a href="https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest"><img alt="Download" src="https://img.shields.io/badge/download-releases-2d81ff?style=flat-square"></a>
</p>

<p align="center"><strong><a href="https://www.youtube.com/watch?v=iX1ax1gZN0k">Watch the File Lens launch video</a></strong> · Produced with Beast Studio</p>

<p align="center"><strong><a href="docs/USER-GUIDE.md">Getting Started Guide</a></strong> · <a href="#download-and-install">Download</a> · <a href="docs/MANUAL.md">Full Manual</a> · <a href="https://amishgangsta.github.io/File-Lens-Open-Anything/">Website</a> · <a href="https://www.youtube.com/@FileLensOpenAnything">YouTube</a></p>

<p align="center">
  <a href="#website-inspection">Websites</a> ·
  <a href="#flagship-metroid-prime-2-echoes--remastered-not-just-upscaled">Metroid Prime 2</a> ·
  <a href="#commercial-development-case-study-lock-witness">Commercial Development Case Study</a> ·
  <a href="#head-to-head-benchmark">Benchmarks</a> ·
  <a href="#the-workbench">Workbench</a> ·
  <a href="#plainsight-companion">PlainSight</a> ·
  <a href="#capabilities">Capabilities</a> ·
  <a href="#deep-lens--forensics-built-in">Deep Lens</a> ·
  <a href="#download-and-install">Download</a>
</p>

## PlainSight companion

On Linux, Windows and macOS, open a saved `.answers.json` file in [PlainSight 1.5.0](https://github.com/Amishgangsta/Plain-Sight/releases/tag/v1.5.0) and select **See proof** to check the evidence behind a finding.

### Open directly from File Lens on Linux

[PlainSight](https://github.com/Amishgangsta/Plain-Sight) helps you understand what File Lens finds. Select **View in PlainSight** to open a supported file in a separate window and read an explanation alongside the original.

- **Follow a decision in code.** Open a C++ or JavaScript file and select a step in the explanation to highlight the source line behind it.
- **Find an answer inside a recording.** Open a HAR recording in PlainSight 1.2 or later and search for a word you saw on the page. PlainSight searches decoded response text so you can see which server returned it and inspect the JSON it sent.

PlainSight is a separate download. On Linux, install [PlainSight 1.4.0 or newer](https://github.com/Amishgangsta/Plain-Sight/releases/latest) for **Explain this**. For the AppImage, make it executable and keep its original filename in `~/Applications`, `~/AppImages` or `~/.local/bin`.

## What's new in 0.3.4

### Security enhancements for website inspections

When File Lens inspects a website, it exchanges messages with the browser. A single oversized or unusually complex message can tie up that connection and interrupt an inspection.

Version 0.3.4 updates the WebSocket library (`ws`) to 8.23.4. It stops decompressing messages once they exceed the size limit and reduces the time spent processing certain incoming frames. These changes help keep browser inspections responsive.

Technical details cover [decompression limits](https://github.com/advisories/GHSA-8862-65x6-997w) and [WebSocket frame processing](https://github.com/advisories/GHSA-25qv-j4h4-x525).

## What's new in 0.3.3

New Deep Lens studies now go in `~/Documents/DeepLens-cases`. Thanks to [@xmha97](https://github.com/xmha97) for [suggesting the change](https://github.com/Amishgangsta/File-Lens-Open-Anything/issues/3).

**Already have studies?** Open the study picker and look for **Previous folder**. Those studies stay in `~/DeepLens-cases`. File Lens keeps studies with matching names separate. If Documents syncs to the cloud, check your sync settings before adding sensitive files.

We also updated dependencies to address security advisories. The release lockfile returned zero known vulnerabilities in the npm audit at build time.

## Highlights from 0.3.2

### Explore a website in 3D

Open a website capture in the **3D** workshop. Choose **Layers** to see what makes up a page, **Devices** to compare the captured screen sizes, or **Files** to explore resources across the capture. Select a different page to see how it was built.

### See what a button did

On a site you have permission to test, run a full inspection with **Scan signed in** off. File Lens tries controls in a temporary browser profile and records what changed. The report explains when it stopped or skipped a control. Turn **Scan signed in** on to skip automatic clicks.

**Use a test site.** A click can still change data on the server, even after File Lens discards the temporary profile. Read [what File Lens presses and what it skips](#what-happens-when-file-lens-tries-a-control) before scanning.

### Inspect files and keep your notes

- **Android packages.** Follow the inspection in the workshop as File Lens reads the package. The layers reflect entries found in the APK.
- **Clean room.** The desktop app, command line and AI tools share the inspection setting. Switch back to **Deep** in the app to inspect file contents.
- **Notebooks.** File Lens merges edits when the desktop app and command line save notes on the same file.
- **Large files.** New limits on archive expansion and image decoding help keep a small compressed file from exhausting memory.

[Download File Lens](#download-and-install) · [Getting started](docs/USER-GUIDE.md) · [Website inspection](#website-inspection)

## What's new in 0.3.1

Everything that changed since 0.3.0, and how to use it.

<p align="center">
  <a href="docs/images/File-Lens-3D-APK-preview.jpg"><img src="docs/images/File-Lens-3D-APK-preview.jpg" alt="File Lens design preview showing the layers of an Android APK between two robotic arms, with file sizes on the left and a package overview on the right" width="100%"></a><br>
  <sub><strong>3D inspection design preview.</strong> An Android app package (APK) shown in layers, with labels for folders, compiled code and resources.</sub>
</p>

- **3D look.** The open file stands on a table as a hologram you can turn, take apart into its real parts and look inside. Sizes and colours come from the file itself. See [how to use it](#how-to-use-the-3d-look). If 3D cannot run on a computer, File Lens opens in Normal and says so.
- **AppImage updates.** The AppImage now names its version, home page and update address, and each release includes a `.zsync` file, so AppImage managers can find a new version and download only what changed. See [how to update](#how-to-update-the-appimage).
- **Smaller changes** to the code view, picture comparisons and label colours. See [other changes](#other-changes-in-031).

### How to use the 3D look

1. **Start in 3D.** File Lens opens in 3D the first time you start 0.3.1. Select **Normal** or **3D** at the top right to switch at any time.
2. **See a real file in 3D.** Choose **Open file…** in the panel on the right.
3. **Keep your choice.** File Lens uses your normal settings and remembers the look you pick for the next start.

| What you can do in 3D | How to use it |
|:--|:--|
| **Turn it and move closer** | Drag the hologram to turn it. Scroll to move closer or further away. |
| **Take it apart** | Open **Overview**, then move the slider on the left between **Together** and **Apart**. A long list of files is grouped by top folder, with the biggest groups first and the smallest ones put together. |
| **Look at one part** | Select a part in the hologram or in the list on the left. File Lens shows its size and its share of the file. For programs it also shows where the part starts. |
| **Look at every slice of a file** | Open the file's own plate, for example **Linux program**. Each bar is a slice of the file, and a taller bar is more mixed up inside. Move the pointer over a bar to see its position and its bytes. For a file over 32 MB, File Lens reads evenly spread samples instead of every byte, and says so. |
| **Follow the code** | Open **Code view** and choose a function. The hologram shows up to eight functions that call it and up to eight that it calls. Select a name to open that function. |
| **See the pages of a scanned website** | Open the website's own plate after a scan. The hologram shows the first 16 visited pages and the links between them. The panel lists the whole scan. |
| **See what changed between two versions** | Run **Compare versions**, then move the slider between **On top of each other** and **Side by side**. The hologram shows the first seven groups of parts. The panel has the full comparison. |
| **Choose a game or check your helpers** | Open **Games** or **Tools & helpers** and select an item in the hologram or the list. |
| **Go to another plate** | Select it on the ring at the bottom. **Show all** shows every plate, and Esc closes it. |
| **Open the evidence, notebook or activity** | Use the tabs at the top left. **Study** brings the parts back. |
| **Make the panel wider** | Select **‹** beside the panel. **›** makes it narrow again. |
| **Type instead of clicking** | Type `3d`, `normal`, `take apart`, `put together`, `spin`, `reset view` or `show all` in the command line at the bottom. |
| **Keep the inside of a file closed** | Select **Deep** at the top to change to **Clean room**. The hologram then shows nothing from inside the file. |
| **Start 3D again after a problem** | Select **Try again** in the message at the top. |

<table>
  <tr>
    <td width="33%" valign="top">
      <a href="docs/images/File-Lens-3D-inspection.jpg"><img src="docs/images/File-Lens-3D-inspection.jpg" alt="Two robotic arms flank a circular projection surrounded by code, graphs and waveforms" width="100%"></a><br>
      <sub><strong>Inspection in progress.</strong> Code, graphs and waveforms surround the file under inspection.</sub>
    </td>
    <td width="33%" valign="top">
      <a href="docs/images/File-Lens-3D-website.jpg"><img src="docs/images/File-Lens-3D-website.jpg" alt="Desktop, tablet and mobile layouts below panels for HTML, CSS, JavaScript and assets" width="100%"></a><br>
      <sub><strong>Website inspection.</strong> Compare the same page at desktop, tablet and mobile widths.</sub>
    </td>
    <td width="33%" valign="top">
      <a href="docs/images/File-Lens-3D-layers.png"><img src="docs/images/File-Lens-3D-layers.png" alt="Stacked APK layers with META-INF highlighted in the file list and package details on the right" width="100%"></a><br>
      <sub><strong>Android package layers.</strong> The file list highlights META-INF alongside a compact view of the APK layers.</sub>
    </td>
  </tr>
</table>

<sub>3D interface design previews. Select an image to view it at full size.</sub>

The switch and the 3D texts are in all ten languages. Deep Lens follows the look you choose. The 3D room stands still while you play a game, so the game gets the graphics chip.

### How to update the AppImage

1. **If you have 0.3.0, download a newer AppImage once.** Version 0.3.0 has no update address, so AppImage managers cannot update it.
2. **For later versions, use an AppImage manager** such as AppImageUpdate. Open the File Lens AppImage in it and check for updates.
3. **Let it download the changes.** It uses the `.zsync` file beside the new release to fetch only the parts that differ.

File Lens itself does not check for updates.

### Other changes in 0.3.1

| Change | How to use it |
|:--|:--|
| **The window stays usable while code is analysed** | Open **Code view** and keep working. If you open another file, File Lens stops analysing the earlier one. |
| **Blue instead of magenta in picture comparisons** | Compare two website captures or run `screenshot-compare`. Red marks what changed. Blue marks an area that only one picture has. |
| **Blue, white or red labels instead of purple and pink** | Nothing to do. You see them in Android apps, Python files, program tracing and the firmware map. |
| **A file that changed after you opened it** | 3D shows no bytes from the new file. Open the file again to see it. The full Android app inspection also tells you when this happened. |
| **Daylight and Darkroom belong to the Normal look** | Select **◐** at the top in Normal, or type `theme`. Typing `theme` in 3D also changes to Normal. |
| **The Manual explains the 3D look** | Open **Manual** and read “The 3D look”. |
| **The window is darker for a moment while it starts** | Nothing to do. |
| **New parts inside: three.js for the 3D view and the Saira lettering** | Nothing to do. Their licences are in [THIRD-PARTY.md](docs/THIRD-PARTY.md). |
| **One command builds the Linux packages with their update file** | For developers: run `npm run dist:linux`. See [Build from Source](#build-from-source). |
| **Every build starts clean** | For developers: nothing to do. The Linux, Windows and Mac builds first remove program files left from an earlier build. |

## What's new in 0.3.0

- **Explain this** opens an Answers page in PlainSight on Linux. Open a supported Windows or Linux program or a web recording, then select the button to see what File Lens found and which evidence supports it. File Lens prepares these answers locally. A recording is copied alongside its answers, so treat the local copies as private.
- **View in PlainSight** can now find an installed Linux package or a supported AppImage as well as a source installation.
- **Ask** gives your chosen AI more guidance on checking claims, tracing decisions and explaining uncertainty. If the guidance leads to a contradiction or overlooks available evidence, the model is asked to reconsider once using the original instructions within the same request.

## What's New in 0.2.7

**Firefox scans work again.** In File Lens 0.2.6, **Use my Firefox** and **Open the separate Firefox** could not start a scan. The separate Firefox showed `d.mask is not a function`. Versions 0.2.3 to 0.2.5 were built with the same setting. Scans with the built-in browser were not affected.

- **Use my Firefox** and the separate Firefox connect and scan again.
- When Firefox does not connect, File Lens now shows the actual reason. It tells you when another program is already controlling Firefox.
- When you quit, File Lens waits up to 3 seconds for Firefox to be let go. Your Firefox stays open and the next program can use it.

Tested with Firefox 160 on Linux. Firefox scans have not been tested on Windows or Mac.

## What's new in 0.2.6

File Lens now offers **10 languages**. Brazilian Portuguese, French, Italian, Polish, Simplified Chinese, Japanese and Russian join English, German and Spanish.

1. Open the **globe** in the top bar. File Lens follows your system language when available and otherwise uses English.
2. Choose the interface language, the language for new reports and the requested language for AI replies. For example, you can work in Spanish and export an investigation report in English.
3. Select **Apply** to save your choices without closing the study. Open **Manual** for a quick guide in the selected language.

The interface and standard report labels work offline. Existing reports, original recordings and evidence IDs stay unchanged. Ask and Joint Analysis request the chosen reply language from your AI provider.

The nine translations are machine-assisted previews. Some technical text, native menus and the full manual remain in English. To [report a translation issue](https://github.com/Amishgangsta/File-Lens-Open-Anything/issues), include the language, screen name and suggested wording. Leave out private data.

## What's New in 0.2.4

| Feature | How to use it |
|:--|:--|
| **Joint Analysis** | Open **AI** and choose two different supported AI programs. Each answers independently and reviews the other’s answer. One drafts a joint report and the other reviews it. The report keeps unresolved objections. |
| **View in PlainSight** | On Linux, open C++ source files and headers, JavaScript, JSON and HAR recordings in the [PlainSight companion](#plainsight-companion). File Lens detects installed Linux packages, supported AppImages and source copies. HAR support requires PlainSight 1.2 or later. |
| **Firefox setup** | On Linux, **Use my Firefox** can offer to set up your personal launcher after a connection failure. See [Firefox setup](#firefox-setup). |
| **Website capture** | The summary reports browser requests and saved HAR entries separately. When the browser reports a redirect, the recorder attaches its response to the original request and avoids creating an empty duplicate. |
| **Command line** | Browse guides and tool groups with `guide`, `guide-search`, `toolsets` and `toolset-enable`. New evidence, CLI and MCP version labels follow the application version. |
| **Windows and local replay** | Screenshots open in a separate picture window. File Lens adds checks on links, new windows and which sites may access a local recording. |

Joint Analysis requires two installed, signed-in AI programs. The extra API slot does not qualify. A complete run makes six AI requests and can consume both accounts’ allowances. Check what you share with providers before starting. The report and reviews are saved locally. Agreement does not guarantee correctness.


<br>

<p align="center">
  <a href="#flagship-metroid-prime-2-echoes--remastered-not-just-upscaled"><img src="docs/images/metroid-samus-split.jpg" alt="Metroid Prime 2: Echoes, one frame split down the middle: the GameCube original on the left with jagged edges and blurry armor, File Lens Game Enhancement on the right with clean edges and sharp detail" width="100%"></a>
  <br>
  <sub><b>Metroid Prime 2: Echoes, one frame.</b> Left: the GameCube original. Right: File Lens Game Enhancement. Played on your own computer, from your own disc; all game data remains local.</sub>
</p>

<br>

<table>
  <tr>
    <td width="25%" valign="top">
      <h3>🔍 Open Anything</h3>
      Files, folders, programs, Android apps, websites, firmware, and game discs. File Lens classifies files and identifies their internal architecture and functional behavior, with traceable evidence supporting each finding.
    </td>
    <td width="25%" valign="top">
      <h3>🛠️ Software Reconstruction</h3>
      Turn the evidence into a build brief and a new project, then verify the reconstructed software against the original: layouts to the pixel, programs to the byte.
    </td>
    <td width="25%" valign="top">
      <h3>🎮 Remaster Your Games</h3>
      Beyond conventional resolution enhancement: rebuilt game code, modern controls, per-machine settings, and a path toward editing the game itself.
    </td>
    <td width="25%" valign="top">
      <h3>🔒 Private by Design</h3>
      Inspection runs on your computer. Games, applications, and files remain on local hardware; nothing is uploaded unless you use a feature that requires the network.
    </td>
  </tr>
</table>

<br>

<table>
  <tr>
    <th align="center">99.0%</th>
    <th align="center">99.9%</th>
    <th align="center">952,140</th>
    <th align="center">86 / 86</th>
    <th align="center">250</th>
  </tr>
  <tr>
    <td align="center">Desktop Layout Accuracy</td>
    <td align="center">Mobile Layout Accuracy</td>
    <td align="center">Metroid main-program instructions rebuilt byte-for-byte</td>
    <td align="center">Metroid Prime 2 game modules rebuilt byte-for-byte</td>
    <td align="center">Tools listed by MCP</td>
  </tr>
</table>

<p align="center"><sub>Developer-recorded benchmark and reconstruction results; details and limitations appear below. The tool count includes Deep Lens.</sub></p>

---

## Website inspection

File Lens extends beyond conventional website capture. It maps both front-end and back-end architectures based on all available code, network activity, API interactions, dependencies, and observable system behavior, and provides traceable evidence supporting each finding.

### 1. Site Survey

Select the desired depth of analysis, and File Lens catalogs all discoverable website content in a single table. Define the scope of reconstruction without arbitrary page limits.

| Level | Scope of Analysis | Estimated Duration |
|---|---|---|
| **1. Quick Look** | Every page in the published sitemaps and links, grouped into sections that share a design, plus languages and authentication-restricted sections | Under a minute |
| **2. Standard** | Everything in Quick Look, plus one example of each distinct page type opened to record its title, size, and the external services it loads (payments, AI, sign-in, age verification, and tracking) | A few minutes |
| **3. Deep** | Everything in Standard, plus the back-end architecture derived from accessible website scripts: API calls; AI providers, models, routes, and costs; and plans, prices, and coin packs | A few minutes |
| **4. Everything** | Everything in Deep, plus structural design validation that compares two pages from each group, and a count of every page's buttons, tabs, and switches | About 5 minutes |

Each row of the results table represents a distinct website section. It shows the number of pages, whether they share a design, whether sign-in is required, languages, external services, size, API calls, structural design validation, and the pages the full inspection will visit. Translated pages are grouped into the row of the pages they translate and are left out of that row's page count. A section that exists only in translation has its own row. A summary shows the total number of pages including every translation, the languages, and the time and disk space a full inspection of the selected rows will need. Select the rows you want and click **Scan these**. Surveys are saved and can be reopened at any time.

### 2. Inspect selected pages

Choose how many pages and link levels to explore. The initial settings are eight pages and two levels. File Lens can capture desktop and mobile screenshots, layout measurements, requests, responses, scripts, fonts and cookies. It can exercise eligible controls on the page. Use an account and environment suitable for testing.

The browser and HAR totals cover different records. The browser count tracks observed requests. The HAR lists saved HTTP transactions and may include extra downloads for resources the browser did not report. Some intermediate redirects may be missing from browser events. A retry can follow a redirect and return only the final response. Check server logs if you need to confirm every hop. Firefox limits response-body capture to 50 MiB per body and 300 MiB overall. Check the recording for missing responses.

Use the built-in browser or connect to your own Firefox session. Firefox can use your existing add-ons and sign-ins.

#### What happens when File Lens tries a control?

With **Scan signed in** off, File Lens opens each page in a temporary profile. It records the effects of clicks on controls such as tabs and switches. Look in the report for controls it skipped and the reason a test stopped. Each page has a ten-minute limit for these checks.

File Lens skips form submit buttons and recognizes some purchase, delete and sign-out actions by their English labels. It can miss other wording or languages. Requests using GET or HEAD can still reach the server with cookies and change site data. Only run these checks where you have permission and can safely test changes. Selecting **Scan signed in** disables automatic clicks.

#### Firefox Setup

Choose **Firefox** and **Use my Firefox**. If File Lens cannot connect and finds a supported Linux launcher, it offers to add `--remote-debugging-port 9222` to your personal launcher. This change persists. It lets programs on this computer control Firefox while the switch is active. You can cancel and use the built-in browser.

After accepting, fully quit Firefox, reopen it from the menu and select **Use my Firefox** again. Then select **Check VPN address**, which is required before a Firefox scan. File Lens shows the address Firefox uses beside your computer's own address and warns you when they match, a sign that the VPN is off. You can still scan without a VPN. To undo setup, remove `--remote-debugging-port 9222` from the launcher shown in the prompt and restart Firefox.

**Resume a scan.** Select **Skip pages already scanned** to reuse earlier scan history for that site. The number of new pages depends on what remains accessible.

**Application report.** Combine a saved scan with HAR, HTML, CSS, screenshots, Chrome Recorder JSON or Playwright traces. File Lens connects steps, screens and requests when enough information is available. Check report notes for unreadable files, missing times and unmatched screenshots. Text changes appear as lengths, but individual keys, URLs and screenshots can still reveal private information. Review REPORT.md and report.json before sharing.

### 3. Map the Back End

The **Back end** tab (also saved as BACKEND.md) documents the observable back-end architecture:

- Observed servers and API calls, with response structures and examples. Some common account and credential fields are masked. Review the examples before sharing.
- The external services it uses for payments, sign-in, age verification, bot protection, storage, hosting, analytics, and monitoring
- The **AI providers and models** named in its code, with their routes, costs, and whether each one is active
- Its **plans, prices, and coin packs**, and the underlying technology stack

Opening BACKEND.md or ASSEMBLY.md from a saved scan in File Lens displays the report formatted, with headings, lists, and tables, and a plain-text view is one click away.

Every item identifies the file and the location where it was found. Code that runs privately on a company's servers cannot be observed externally, and File Lens states this clearly.

### 4. Front-End and Back-End Reconstruction

The build brief includes the layout, observed control behavior, and the back-end map. The selected AI development agent (Claude Code, Codex, Grok Build, Gemini CLI, OpenCode, or any OpenRouter model) is instructed to treat the original as the design. The development agent constructs a local back end with the same API calls, responses, prices, and AI model list, plus a single setting for connecting live AI service providers. The reconstructed application launches locally in your browser.

### Website Case Study

On one of our tested websites, the survey found **4,831 pages**: about 350 in the main language and the remainder consisting of translated pages, organized into 49 distinct page types (40 individual pages and 9 groups that share a design, each design independently validated). Level 1 finished in 2 seconds. Level 4, which opened every distinct page type and analyzed the observable back-end architecture, completed in 4 minutes and 36 seconds. File Lens found 45 distinct API call types in 21 groups, five payment service providers, 16 AI models distributed across several AI providers and the site's own servers, and every subscription plan with its sale prices.

---

## Flagship: Metroid Prime 2: Echoes — Remastered, Not Just Upscaled

**Reconstruct the game. Improve the experience. Preserve the original.**

Game Enhancement is part of the File Lens platform: a workflow for preserving, rebuilding, and modernizing classic games, with a path toward editing reconstructed game logic rather than conventional resolution upscaling. The workflow preserves local data privacy: your disc, your saves, and the rebuilt game never leave your computer.

<p align="center">
  <img src="docs/images/metroid-ship-split.jpg" alt="Samus's gunship landing on Aether: the left half from the GameCube original, the right half enhanced, with sharp hull edges and readable rock detail" width="100%">
  <br>
  <sub>Samus's gunship sets down on Aether. Same frame, loaded from the same save state both times.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/metroid-gameplay-split.jpg" alt="First-person gameplay at the landing site, the visor HUD crisp on the enhanced side" width="100%"><br>
      <sub><b>In play:</b> the visor, the arm cannon, and the landing site.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/metroid-landing-split.jpg" alt="Samus standing on her ship in the cavern, original and enhanced halves" width="100%"><br>
      <sub><b>The arrival:</b> Samus on her ship in the cavern.</sub>
      <br><br>
      <img src="docs/images/metroid-detail.jpg" alt="Twice-zoomed detail of Samus's helmet and shoulder: stair-stepped edges on the original, clean edges on the enhanced version" width="100%"><br>
      <sub><b>Zoomed 2×:</b> stair-stepped edges become clean ones.</sub>
    </td>
  </tr>
</table>

<sub>Captured December 8, 2026, with Dolphin on the File Lens development laptop. Original: 1× internal resolution with no texture filtering, reflecting the original GameCube rendering configuration. Enhanced: Game Enhancement's settings, with 3× internal resolution and 8× anisotropic filtering. Each pair shows identical gameplay frames from one save state, rendered under two configurations.</sub>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Reconstruction</h3>
      <p>952,140 main-program instructions and 681,284 instructions across all 86 REL modules were reconstructed as assembly and rebuilt byte-for-byte. The reconstructed disc was reported to boot and play in Dolphin.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Enhancement</h3>
      <p>Launch with enhanced rendering settings and modern controller mappings. Compare the original and enhanced presentation while keeping the original game files unchanged.</p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/game-rebuild.png" alt="File Lens rebuilding Metroid Prime 2's main program from source: rebuilt program identical to the original, byte for byte, same SHA-256; 952,140 instructions, 69,292 labels, 9 seconds" width="100%">
  <br>
  <sub>File Lens reconstructs Metroid Prime 2's main program as PowerPC assembly source, rebuilds it, and compares the result: identical to the original, byte for byte, with the same SHA-256. File Lens processes 952,140 instructions in 9 seconds on a previous-generation development laptop.</sub>
</p>

### Remaster, Not Just Upscale

Game remastering extends beyond conventional resolution enhancement to encompass program logic, controller responsiveness, asset modernization, and runtime optimization. File Lens establishes byte-identical program reconstruction as a foundation for these enhancements, with individual modifications subject to implementation and validation.

| Enhancement | Current Documented Status |
|:--|:--|
| Higher internal 3D rendering resolution | Demonstrated with Dolphin and the supported PlayStation backend |
| Edge-aware 2D smoothing | xBRZ demonstrated on Top Gear; Scale2x reference algorithm implemented |
| Controller detection and mapping | Implemented in the game launcher; hardware-specific mappings require validation |
| Dead zones, response curves, and sensitivity | Reference control core implemented; application at the live input boundary remains work in progress |
| Additional controller inputs | Original/enhanced view, quick save, quick load, and return-to-menu actions implemented; physical-button validation incomplete |
| Performance-aware rendering | Per-machine settings and measured baselines; steady 60 FPS is a target, not a universal guarantee |
| Native recompilation | Gran Turismo 2 feasibility prototype translates the main program and six overlays into C; partial boot and first rendered screens documented |
| Game logic and behavior editing | Remastering objective using reconstructed code and game-specific adapters; generalized editing is not yet demonstrated |
| Geometry, texture, audio, and asset modernization | Game-specific remastering objectives; native rendering and audio support remain incomplete |
| Running without a conventional emulator | Gran Turismo 2 native-execution prototype; full gameplay is not yet demonstrated |

### Private by Design

- **Your games stay yours.** Original discs are accessed locally, while save data and reconstructed programs are stored on local hardware. Nothing is uploaded.
- **The original is never changed.** Enhancements are applied when the game runs; reconstructed files are stored in a separate directory.
- **Nothing is distributed.** File Lens distributes no original game files; you bring your own copy.

### Measured on Real Hardware

Developer-recorded 60-second tests on a laptop equipped with Intel UHD graphics:

| Game | Enhancement | Recorded Performance |
|:--|:--|--:|
| Top Gear | xBRZ smoothing | 158 FPS possible, displayed at 60 |
| Gran Turismo 2 | 2× resolution | 260 FPS possible, displayed at 60 |
| Metroid Prime 2 | 1× resolution | 59.9 FPS average |
| Metroid Prime 2 | 2× resolution | 58.0 FPS average |
| Metroid Prime 2 | 3× resolution | 47.3 FPS average |

These measurements describe the documented test machine and scenes, not guaranteed performance on every game or device.

### Native Remastering Research: Gran Turismo 2

The native feasibility prototype translates **440,154 MIPS instructions** across the main program and six overlays into C. A custom runtime supplies selected hardware functions and has rendered the first notice screen and decoded the initial frame of the introductory cinematic without a conventional emulator. The movie stream currently stalls, and native 3D geometry, rendering, and audio remain incomplete.

<!-- SCREENSHOT SLOT: docs/images/gt2-native.png — authentic native-runtime rendered screen. -->

### Built Into File Lens: The Games Tab

<p align="center"><img src="docs/images/games-tab.png" alt="The File Lens Games tab: Metroid Prime 2: Echoes, Top Gear and Gran Turismo 2 as cards with Play enhanced and Original buttons, the controller and emulator status, and the rendering quality settings per system" width="100%"><br><sub><b>The Games tab inside File Lens.</b> Captured December 8, 2026.</sub></p>

Game Enhancement is part of File Lens itself: open the **Games** tab (or the *Game Enhancement* start-menu entry, which opens File Lens directly to it). Each game is presented through a dedicated visual interface with two buttons, **Play enhanced** and **Original**; rendering quality is configured per system according to the host system's capabilities. The tab works with the mouse, the keyboard (arrow keys, Enter, and O), or a game controller (stick or D-pad; Cross to play and Square for the original visual presentation on PlayStation, A and X on Xbox). PS4, PS5, and Xbox controllers are detected automatically over Bluetooth or USB connectivity. The Xbox button layout has not been tested on a real controller yet.

While a game runs, additional PlayStation controller inputs provide direct access to enhancement and session controls: **PS** closes the game and returns control to File Lens, the **touchpad** switches between the original and enhanced visual presentation, **Share** quick-saves, and **L3 + R3** quick-loads. Saves are shared with the standalone emulators (Dolphin and RetroArch), and the game files are never changed.

The same functions are available to agents and on the command line: `filelens games`, `game-level`, `game-plan` (pre-execution analysis of file modifications and runtime commands), `game-play` (requires `--confirmed true`), and `game-stop`. Native recompilation research is documented in [research/game-native](research/game-native/README.md). Original game assets are not distributed.

---

## Commercial Development Case Study: Lock Witness

### From Software Research to Commercial Deployment on Google Play

File Lens extends beyond conventional reverse engineering into commercial application development. The platform contributed to the research and development of **Lock Witness**, an original commercial Android application for device owners that records failed-unlock incidents and preserves evidence locally.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Original Application</h3>
      <p>Lock Witness is a standalone product, not a recreation of an existing application. File Lens supported its development by facilitating software investigation and implementation research.</p>
      <p><a href="https://play.google.com/store/apps/details?id=com.lockwitness.app"><strong>View Lock Witness on Google Play</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3>Commercial Deployment</h3>
      <p>Lock Witness is publicly available on Google Play, with monthly, annual, and lifetime purchase options. The store listing records an update on July 22, 2026.</p>
      <p>Deep Lens subsequently analyzed a LockWitness 1.0.4 test release, including Android decompilation and name-map restoration.</p>
    </td>
  </tr>
</table>

> **To our knowledge, File Lens is the only platform in its genre with a documented use case in the development and publication of an original commercial Android application that has been publicly available for months.**

This claim is based on our development history and our review of publicly documented competitor use cases; it is not an assertion that every competing project or unpublished use case has been examined. The store listing confirms distribution; the development contribution is attested by the creator.

**Research → Design → Develop → Test → Publish → Audit**

<!-- SCREENSHOT SLOT: docs/images/lock-witness.png — approved Lock Witness application screenshot or store listing. -->

---

## Head-to-Head Benchmark

### File Lens vs. REA vs. Craft Anything

On December 2, 2026, all three platforms were given the same task: reconstruct the home page of one of our tested websites, using the same original capture and the same scoring method.

| Measurement | **File Lens** | REA | Craft Anything |
|:--|--:|--:|--:|
| Desktop layout accuracy | **99.0%** | 97.4% | 57.3% |
| Mobile layout accuracy | **99.9%** | 97.1% | 65.5% |
| Elements within 4 px — desktop | 90 | **124** | 31 |
| Elements within 4 px — mobile | 84 | **115** | 23 |
| Total working time | 14m 34s | **12m 18s** | 2h 45m 56s |
| Model input tokens | **3.9M** | 7.5M | 98.9M |
| Check-and-correct rounds | 1 | 1 continuous session | 19 |
| Original wording | Preserved | Preserved | Partially reworded |
| Assets taken from original | None | Logo font file | Not recorded |

<table>
  <tr>
    <td align="center" width="33%"><h2>11.4×</h2>Faster than Craft Anything</td>
    <td align="center" width="33%"><h2>96.1%</h2>Fewer input tokens than Craft Anything</td>
    <td align="center" width="33%"><h2>48%</h2>Fewer input tokens than REA</td>
  </tr>
</table>

**The page tested:** The home page of an AI photo and video service, about 6,200 px tall on desktop and 6,900 px on a mobile display. It has a black background with white text throughout; a top menu with a logo, four section links, a sign-in link, and a call-to-action button; a large opening section with side cards; a scrolling strip; rows of image-based content cards; an automatic slideshow of user stories; three "how it works" steps; a safety section; expandable questions and answers; a final call to action; and a footer. Screenshots of the site are not shown.

Desktop viewport: 1366 × 900; mobile viewport: 390 × 844. Layout accuracy is the average, across the original's visible elements, of max(0, 1 − pixels off / 100), with missing elements scored zero. This is a single developer-run benchmark, not an independent certification or proof of general superiority. REA finished faster and had more elements within 4 pixels; File Lens led in overall layout accuracy and input-token metrics.

[Detailed benchmark records](benchmarks/2026-12-02-home-page/)

---

## The Workbench

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>01 · Inspect</h3>
      <p>Open files, folders, websites, executables, Android packages, and game images. Identify the target, inspect its structure, and surface relevant findings.</p>
    </td>
    <td width="50%" valign="top">
      <h3>02 · Understand</h3>
      <p>Explore functions, references, decompiled pseudocode, resources, application behavior, and dependencies. Findings are linked to evidence.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>03 · Build</h3>
      <p>Produce an actionable build brief and provide the specification to an AI development agent to create a new project. Use the research to reconstruct an authorized target or inform an original design.</p>
    </td>
    <td width="50%" valign="top">
      <h3>04 · Verify</h3>
      <p>Compare the output with the reference, identify discrepancies, and run bounded correction rounds while tracking time, tokens, and measurable results.</p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/code-view.png" alt="The File Lens code view on Metroid Prime 2's main program: 9,783 functions, a function list, PowerPC disassembly, a feature finder and the evidence panel" width="100%">
  <br>
  <sub><b>Code view</b> on Metroid Prime 2's main program: 9,783 functions, disassembly, incoming and outgoing function calls, feature search, and Ghidra C code, with the evidence panel on the right.</sub>
</p>

### Two Inspection Modes

| | Clean Room | Deep Inspection |
|:--|:--|:--|
| Purpose | Reconstruct from externally observable behavior | Understand internal implementation |
| Inputs | Screenshots, visible text, layout, behavior, and permitted external observations | Code, resources, binary structures, and permitted runtime traces |
| Internal code reading | Restricted by the desktop action guard | Available where supported |
| Build brief | External observations | Evidence from authorized internal analysis |

The desktop clean-room guard restricts registered internal inspection actions; it is not an operating-system sandbox for an independent coding agent. Use authorized targets and appropriate agent permissions.

[Getting Started Guide](docs/USER-GUIDE.md) · [Full Workbench Manual](docs/MANUAL.md) · [Clean-Room Guard Implementation](electron/readMode.ts)

---

## Capabilities

An overview follows. Every area is described in detail in the [full capability list](docs/CAPABILITIES.md), and every tool is compared with REA and Craft Anything in the [parity checklist](docs/PARITY.md).

| Domain | Supported Inspection and Reconstruction |
|:--|:--|
| Websites | Four survey levels, observed API calls and services, desktop and phone views, browser capture, back-end maps, saved reports and HAR inspection |
| Windows PE | EXE/DLL structure, resources, manifests, imports/exports, sections, entropy, hardening, packer indicators, and Authenticode verification |
| Linux ELF | Libraries, build ID, compiler indicators, PIE, NX, RELRO, canary, and FORTIFY |
| Native code | **File Lens's integrated native analysis engine. No external program required:** function identification (symbols, exports, unwind tables, and calls), disassembly for x86, x86-64, ARM, ARM64, MIPS, PowerPC, and RISC-V, references, call trees, control-flow maps that follow switch tables, and **C-like pseudocode from File Lens's own decompiler** for x86 and x86-64 programs (if/else, loops, switch, calls with their arguments, strings; rapid full-program analysis); rizin and Ghidra optional (Ghidra also decompiles ARM and other processors) |
| .NET | Types, metadata, P/Invoke, resources, and C# decompilation using ILSpy |
| Java | JAR/class inspection, packages, methods, and Java decompilation using Vineflower |
| Android | APK manifest, permissions, components, resources, DEX, smali, signing certificates, and security findings |
| Connected Android devices | ADB inventory, APK collection, runtime observation, and optional Frida instrumentation of authorized test copies |
| Electron | Application bundles, fuses, IPC, window security settings, secrets, and source maps |
| WebAssembly | Imports/exports, functions, memory, producers, and debug names |
| PDF | JavaScript, launch actions, forms, XFA, and embedded content |
| Office | VBA source, Excel 4 macros, DDE, remote templates, and embedded and linked objects |
| Windows shortcuts | Target commands, arguments, tracker metadata, and suspicious content indicators |
| Text and Markdown | File contents displayed in the Overview; Markdown reports (including saved BACKEND.md and ASSEMBLY.md) displayed formatted, with a plain-text view |
| Comparison | Changes between supported versions of files or application folders |
| Controlled Linux execution | Optional bubblewrap and strace observation with explicit approval |

For websites, File Lens surveys all discoverable pages, maps the externally observable back-end architecture (API calls and their responses, external services, AI providers and models, and prices) and reconstructs the observed functionality as a local implementation. Code and data that exist only inside the company's servers are not visible externally and are not recovered.

### X-Ray: Games and Software Preservation

File Lens reads supported game discs and cartridges, exposes their file structures and program code, and supports format-specific extraction, conversion, and reconstruction.

| Target | Recorded Result |
|:--|:--|
| **Metroid Prime 2: Echoes — GameCube** | 952,140 main-program instructions reassembled and linked byte-for-byte in 9 seconds on a previous-generation development laptop; all 86 REL modules (681,284 instructions) rebuilt identically in 20 seconds; rebuilt disc reported to boot and play in Dolphin |
| **Atari 5200** | Complete cartridge reconstructed from assembly and checked against the original SHA-256 |
| **Forza Motorsport 3 — Xbox 360** | 3,059 files inventoried, LZX decompression, textures converted to PNG and car models to OBJ, with CRC-32 checks |
| **Need for Speed Most Wanted 5-1-0 — PSP** | Archive, compression, texture, and model decoding; music formats, lengths, and replacement limits measured |

Additional supported X-ray targets include GameCube/Wii (including NKit), NES, SNES, Genesis, Game Boy/Color/Advance, Nintendo 64, Atari 5200, and Dreamcast.

Byte-identical assembly reconstruction is not equivalent to recovery of the original high-level source code. The recorded results above are developer-reported and apply to the named targets.

<p align="center">
  <img src="docs/images/game-xray.png" alt="File Lens X-ray of the Metroid Prime 2: Echoes GameCube disc: game ID G2ME01, 215 files by type, 20 data packages with 46,593 resources, extraction buttons and 13 evidence records" width="100%">
  <br>
  <sub><b>X-ray</b> of the Metroid Prime 2 disc: the game's internal structure and resource composition, inside its data packages, with each observation preserved as an evidence record. Disc data is processed incrementally, without loading the entire disc image into memory.</sub>
</p>

---

## Deep Lens — Forensics, Built In

File Lens investigates and reconstructs software. **Deep Lens**, now part of File Lens as its own **Deep Lens** tab, extends the same workflow into evidence preservation, drive analysis, data recovery, and forensic auditing. The desktop interface, `filelens deep` command line, and Deep Lens MCP tools are delivered through a unified software distribution.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Evidence Integrity</h3>
      <ul>
        <li>Read-only case copies and SHA-256 verification</li>
        <li>Hash-chained custody logs</li>
        <li>Evidence timelines and reproducible forensic workflows</li>
        <li>HTML and JSON forensic reports</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Storage and Recovery</h3>
      <ul>
        <li>Full-drive imaging using GNU ddrescue</li>
        <li>Partition and file-system analysis</li>
        <li>Deleted file recovery and raw carving</li>
        <li>NTFS alternate streams, slack space, and hidden data</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Application Auditing</h3>
      <ul>
        <li>Android JADX decompilation and ProGuard/R8 mappings</li>
        <li>Python package-to-source comparison</li>
        <li>Windows signatures and installer inspection</li>
      </ul>
    </td>
    <td valign="top">
      <h3>Offline Security Analysis</h3>
      <ul>
        <li>ClamAV and YARA integration</li>
        <li>Hidden, appended, and embedded data inspection</li>
        <li>Evidence-supported identification of security indicators</li>
      </ul>
    </td>
  </tr>
</table>

Deep Lens has 23 documented passing tests, and its recovery has been verified on test images and a virtual drive; validation on physical drives is a documented next step. Deep Lens integration was validated within File Lens by repeating two documented forensic investigations from their preserved copies: the G-Code study reproduced all 16 original findings, and the LockWitness study reproduced 35 of 43; the remaining eight findings depended on an unavailable build file ([proof](docs/DEEPLENS-PROOF.md)).

<p align="center">
  <img src="docs/images/deep-lens.png" alt="The Deep Lens tab inside File Lens: the G-Code full check study with 1 target, 17 evidence records, zero evidence records requiring review and 17 custody entries, the target's SHA-256, and Verify integrity and Write report buttons" width="100%">
  <br>
  <sub><b>Deep Lens tab inside File Lens:</b> a documented forensic investigation, with a cryptographically verified target and every action recorded in the custody log.</sub>
</p>

[Deep Lens Forensic Validation Results](docs/DEEPLENS-PROOF.md)

---

## Built for Analysts and AI Agents

File Lens combines a visual desktop workbench with a command-line interface and an MCP server, with Deep Lens forensics included.

| Interface | Role |
|:--|:--|
| Desktop | Interactive inspection, build briefs, website capture, reconstruction verification, and game X-ray |
| CLI | Repeatable analysis and machine-readable output |
| MCP | 250 tools listed by default, including 10 Deep Lens tools. Use CLI help and Deep Lens help for command-line availability. |
| AI Agent Integration | File Lens provides independent AI agent selection for software analysis and reconstruction, supporting existing subscriptions and compatible API providers. File Lens imposes no spending limits; usage and expenditure are governed by user-configured limits and applicable provider subscription or billing arrangements. |
| Evidence notebook | Stable evidence identifiers, target hashes, findings, and Markdown export |

The agent is inside the File Lens installation folder. The Debian package installs it at `/opt/File Lens/resources/agent/filelens-agent`. For the AppImage, extract the image once and use the copy in the extracted folder. On Windows, use `resources\agent\filelens-agent.cmd` in the folder you chose during setup. The commands are shown below. Use `guide` to list topics, `guide start` for a walkthrough, `guide-search website` to find relevant guides and `toolsets` to list tool groups. `toolset-enable all --enabled false` previews the essentials-only list. Append `--serve` to start an MCP server with that selection for this session.

An MCP-capable agent can be configured to call the available inspection tools. Claude Code, Codex, and Grok Build were tested on the development laptop; Gemini CLI and OpenCode follow their published command lines. Desktop-only functionality is not necessarily exposed through MCP.

```bash
# From the source: npm install && npm run agent:build, then node dist-agent/filelens.mjs help

# Debian or Ubuntu package
"/opt/File Lens/resources/agent/filelens-agent" help
"/opt/File Lens/resources/agent/filelens-agent" mcp

# AppImage: extract it once, then run the agent from the extracted folder
./FileLens-0.3.4-x86_64.AppImage --appimage-extract
./squashfs-root/resources/agent/filelens-agent help
./squashfs-root/resources/agent/filelens-agent mcp

# Windows: from the folder you chose during setup
resources\agent\filelens-agent.cmd help
resources\agent\filelens-agent.cmd mcp
```

[Agent Tool Inventory](agent/tools.ts) · [Full Capability List](docs/CAPABILITIES.md) · [Manual](docs/MANUAL.md)

---

## Local-First Security

Static inspection reads local bytes without executing the target. Network-dependent features, including website observation and AI-assisted building, are used when requested; those features may transmit relevant data to their configured services.

Linux executable observation uses optional bubblewrap/strace with explicit approval, a time limit, and networking disabled by default. Clean-room restrictions and forensic evidence preservation serve different purposes and are not substitutes for full containment of untrusted code.

### Protective Feature: Credential Security and Isolation

Malicious software dependencies designed to steal stored API keys, access tokens, and authentication credentials represent a well-documented security risk. The September 2025 Shai-Hulud software supply chain attack, documented by the Cybersecurity and Infrastructure Security Agency (CISA), demonstrated how compromised npm packages could harvest and expose sensitive developer credentials. File Lens incorporates credential isolation and protective safeguards specifically designed to mitigate these threats.

**Source:** [CISA — Widespread Supply Chain Compromise Impacting npm Ecosystem](https://content.govdelivery.com/accounts/USDHSCISA/bulletins/3f408db)


- **Each AI builder receives only its own authentication credentials.** Codex receives its OpenAI key, Grok Build its xAI key, Gemini CLI its Google key, and Claude Code its Anthropic key. Every other key on your computer, including cloud, payment, GitHub, database, and other AI provider keys, is isolated from the development agent and from the code generated by File Lens and the software dependencies installed during development.
- **Each AI builder operates within an isolated environment, with restricted access to private system files on Linux.** The development agent operates within an isolated environment using an empty substitute for the user's home directory. The isolated environment contains only the designated project, authorized authentication credentials, and required development tools. SSH and GPG keys, the SSH key agent, cloud and GitHub logins, browser profiles, the desktop keychain, other AI programs' logins, File Lens's saved keys, your documents, and other projects remain inaccessible within the isolated environment to the development agent, generated code, and installed software dependencies. Write access is restricted to the designated project directory. Each build's activity log states that isolation is active.
- **Image-generation and 3D service credentials never reach the AI.** The integrated File Lens image-generation service uses them, and the builder can only submit image-generation requests through the integrated service. The service reads and deletes the temporary credential file at initialization, prior to development agent execution.
- **Credentials stored within File Lens are encrypted** with your computer's keychain and are never displayed in full. Store authentication credentials within File Lens rather than in a plain `keys.env` file, which any program you run can read.
- **The File Lens source repository contains no embedded credentials.** It is scanned for secrets, and GitHub push protection is enabled.

[Security policy](SECURITY.md)

---

## Project Status

| Component | Current Documented State |
|:--|:--|
| File Lens desktop | 0.3.4 with English and nine language previews |
| Linux x86-64 | Firefox inspection tested with the AppImage and the unpacked Debian package. The PlainSight handoff requires a separate Linux installation of PlainSight. |
| Windows x64 | Unsigned installer. Package contents verified on Linux. Native launch untested. |
| macOS (experimental) | Unsigned and unnotarized. The 0.2.6 agent ran on Apple silicon. The 0.3.3 desktop was untested on Mac. Both 0.3.4 ZIPs were inspected on Linux. Native launch on Apple silicon and Intel remains untested. See the [0.2.6 release notes](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.2.6) for failures in the broader Mac test suite. |
| Deep Lens | Built into File Lens: Deep Lens tab, `filelens deep` command line, MCP tools, and 22 forensic plug-ins |
| Game Enhancement | Built into File Lens: Games tab, start-menu entry, 5 CLI/MCP tools; rendering enhancements working; experimental native recompilation; broader remastering under development |
| Commercial case study | Lock Witness publicly listed on Google Play |
| Competitive benchmark | Developer-recorded, December 2, 2026 |

---

## Download and Install

**New to File Lens? Start with the [Getting Started Guide](docs/USER-GUIDE.md).** It covers installation, configuring AI provider integration (Claude, Codex, Grok, Gemini, OpenCode, or OpenRouter), target selection, analysis, and software reconstruction.

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) has all ten language choices. Choose the package for your system.

| System | Download |
|---|---|
| Linux x86-64 | [AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage) or [Debian / Ubuntu](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb) |
| Windows x64 | [Setup EXE](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe) |
| macOS (experimental) | [Apple silicon ZIP](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip) or [Intel ZIP](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip) |

Download [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt) alongside your package. On Linux, run `sha256sum --ignore-missing -c SHA256SUMS.txt` and confirm your filename shows OK before continuing.

- AppImage — run `chmod +x FileLens-0.3.4-x86_64.AppImage`, then `./FileLens-0.3.4-x86_64.AppImage`.
- Debian or Ubuntu — run `sudo apt install ./filelens_0.3.4_amd64.deb`.

JADX and the Ghidra script are bundled. The command-line agent ships with every installation in `resources/agent/` and runs on File Lens's built-in Node.js, so a separate Node.js installation is not needed. The exact commands for Linux and Windows are under [Built for Analysts and AI Agents](#built-for-analysts-and-ai-agents); `mcp` starts the MCP server. Optional helpers are installed separately and accessible through the system PATH: rizin (code view), Ghidra (C-like decompilation), ILSpy `ilspycmd` (.NET source), Java, and bubblewrap and strace (Linux sandbox). For Java source, File Lens looks for a JAR named `vineflower*.jar` in `~/tools`, `~/.local/share`, or `/opt/re-tools`.

**What took too many steps?** [Tell me in Discussions](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions) what you opened, what you wanted to find and where you got stuck. I’d especially like to hear how installation went on Windows and Mac. [Report a bug](https://github.com/Amishgangsta/File-Lens-Open-Anything/issues) with your operating system and File Lens version. Please leave out private files, account details and raw recordings.

---

## Build from Source

Maintainers can follow the [public release checklist](docs/RELEASE-CHECKLIST.md) when preparing a new version.

**Prerequisites:** Node.js 24 or 26 and npm. The source tests use built-in WebSocket and Zstandard support.

```bash
npm ci
npm run dist:linux     # release/linux-<version>/: AppImage, its .zsync update file, .deb and SHA256SUMS.txt
npm run dist:win       # release/File Lens Setup <version>.exe (works on Linux too)
```

The Linux packages need Python 3.11 or newer, `binutils`, `squashfs-tools`, `dpkg` and `zsync` (for `zsyncmake`). `scripts/linux_release.py` adds the update address to the AppImage, makes the `.zsync` file and checks the result. `python3 scripts/linux_release.py verify` checks it again.

JADX is downloaded automatically by the pre-build script if it is not already present in `vendor/jadx/`. `npm run electron:build` builds the app and the agent without packaging them.

Building the Windows installer on Linux requires only 64-bit Wine (`apt install --no-install-recommends wine64 wine`). `scripts/after-pack.cjs` sets the program's icon and version details with resedit, and `scripts/build-windows.cjs` has electron-builder extract the NSIS uninstaller with its own JavaScript reader instead of running it under 32-bit Wine.

**Development Mode**

```powershell
npm run electron:dev
```

This launches the Electron shell with Vite hot module replacement (HMR). The renderer reloads automatically when files change; changes to the main process require a restart.

**Other Commands**

```powershell
npm run typecheck      # TypeScript type check, no emit
npm test               # Vitest unit tests
npm run lint           # ESLint
```

---

## Technology Stack

| Component | Library / Tool |
|---|---|
| UI framework | React 19 |
| Language | TypeScript 5.9 |
| Styling | Tailwind CSS 3 |
| Build | Vite 7 |
| Desktop shell | Electron 42 |
| Packaging | electron-builder |
| APK/ZIP parsing | JSZip |
| DEX decoding | Custom TypeScript (MUTF-8 strings, type/proto/field/method pools, class definitions, smali disassembler) |
| Manifest decoding | Custom TypeScript (Android binary XML, UTF-8/UTF-16 string pools, typed values) |
| Resource decoding | Custom TypeScript (`resources.arsc` table format) |
| Java decompilation | Vineflower for JAR and class files (installed separately); JADX for Android apps (bundled) |
| Native code engine | File Lens's integrated native analysis engine: its own program loader, analysis, and decompiler, with the iced-x86 and Capstone decoders compiled in (WebAssembly) |
| Tests | Vitest |

The core APK, DEX, binary XML, and resource-table parsers and the native code engine and decompiler are implemented in TypeScript. JAR and class files are decompiled with Vineflower and Android apps with JADX; other optional engines are listed above.

---

<p align="center">Created and architected by <strong>Randy Vickers</strong>.</p>

<h3 align="center">Coding agent / agentic coding tools utilized</h3>

<p align="center">
  Codex, Claude Code, Grok Build
</p>

---

## License

[MIT](LICENSE). Copyright (c) 2026 Randy Vickers.

File Lens is distributed under the MIT License, permitting use, modification, redistribution, and commercial application, subject to preservation of the original copyright and license notices; attribution to File Lens by Randy Vickers is encouraged.
