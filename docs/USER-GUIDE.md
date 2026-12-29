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

# File Lens — getting started

This guide covers the basics: install File Lens, connect your AI, open something, ask about it, and build a copy.
Everything else is in the full [manual](MANUAL.md).

---

## 1. Install File Lens

Download the file for your computer from the [Releases page](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest).

| Computer | What to do |
|---|---|
| Linux (any) | Download the `.AppImage`. Make it runnable (right-click → Properties → *Allow executing*, or `chmod +x FileLens-*.AppImage`) and double-click it. |
| Linux (Ubuntu, Debian, Mint) | Download the `.deb` and run `sudo apt install ./filelens_*_amd64.deb`. File Lens appears in the app menu. |
| Windows 10/11 | Run `FileLens-Setup-*.exe`. Windows will warn because the installer is not signed yet: click **More info → Run anyway**. |
| Mac | Unzip, drag **File Lens** into Applications, then run this once in Terminal: `xattr -cr "/Applications/File Lens.app"`. |

> The Windows and Mac versions have not been tested on real Windows or Mac computers yet. If something goes wrong, please [open an issue](https://github.com/Amishgangsta/File-Lens-Open-Anything/issues).

> The AI choice described in section 2 arrives in the release after 0.2.0. Until then it is available when you build File Lens from source (see the README).

---

## 2. Connect your AI (do this first)

File Lens does not include an AI of its own. It uses an AI program you already have and are signed in to. It uses your own subscription, and File Lens adds no charges and sets no limits.

### Step 1: Install and sign in to at least one AI program

Pick any of these. You only need one, but you can have several.

| AI program | Subscription it uses | Install | Sign in (in a terminal) |
|---|---|---|---|
| **Claude Code** | Claude Pro / Max, or an Anthropic key | `npm install -g @anthropic-ai/claude-code` | `claude auth login` |
| **Codex** | ChatGPT Plus / Pro, or an OpenAI key | `npm install -g @openai/codex` | `codex login` |
| **Grok Build** | SuperGrok or X Premium+, or an xAI key | from xAI's Grok Build page | `grok login` |
| **Gemini CLI** | a Google account, or a Gemini key | `npm install -g @google/gemini-cli` | run `gemini` once and choose *Sign in with Google* |
| **OpenCode** | OpenCode Zen / Go, or any provider you add to it | `npm install -g opencode-ai` | `opencode auth login` |
| **Extra slot** | an **OpenRouter** key, or any service that speaks the Anthropic API | needs Claude Code installed (it runs through it) | no sign-in, you paste your key into File Lens |

The `npm` commands need [Node.js](https://nodejs.org) installed. Each program's own website also has other ways to install it.

### Step 2: Choose your AI in File Lens

1. Open File Lens and click **✦ AI** at the top right (next to **Deep** and the **Normal | 3D** switch).
2. Look at **Your AI programs**. Each AI is listed as *installed / not installed* and *signed in / not signed in*. If you just installed or signed in to one, click **Look again**.
3. **Tear down / inspect with**: pick the AI that takes things apart and studies them.
4. **Put it back together with**: pick the AI that builds the copy. It can be the same AI or a different one.
5. **Model** (next to each choice): leave it **empty** to use that AI's normal model. Or click the box and pick a suggestion, or type any model name the AI knows and press **Enter**.

Choices save immediately. There is no Save button.

### Using OpenRouter (or another service) through the extra slot

1. In the **✦ AI** window, find the **Extra slot** box.
2. **Address** is already set to `https://openrouter.ai/api`. Change it only if you use another service that speaks the Anthropic API.
3. **Model**: type the model's name as that service writes it, for example `anthropic/claude-opus-5-5`, `x-ai/grok-4` or `deepseek/deepseek-v4`. Click outside the box to save.
4. **Key**: paste your key and click **Save**. It is stored encrypted on your computer. **Remove** deletes it.
5. In **Tear down / inspect with** or **Put it back together with**, choose **Extra slot**.

---

## 3. Open something

On the first screen (**Open a study**):

- **Open file…** for a program, app, game, document or archive,
- **Open folder…** for a whole folder,
- or type a **website address** and click **Inspect website**.

You can also drag a file onto the window. File Lens says what it is and opens the right view for it. Everything it finds is listed on the right under **Evidence**.

For a website, start with the **survey** at the top of the screen. Pick a level (1 Quick look, 2 Standard, 3 Deep, 4 Everything) and click **Run survey**. You get a table of every kind of page the site has: how many pages, whether they share one design, sign-in, languages, the companies each loads, and at level 3 and up the back end (API calls, AI providers and models, prices). The recommended rows are ticked; change the ticks if you like, then click **Scan these**. Surveys are saved: pick one from **Open a saved survey** to come back to it.

To scan through your VPN, click **Firefox (your VPN)** above the page limits. File Lens uses your own Firefox, with your VPN add-on and sign-ins, when Firefox was started with its control switch (`firefox --remote-debugging-port 9222`, added to the Firefox launcher once). Switch your VPN on in Firefox, click **1. Use my Firefox**, then **2. Check VPN address**. A green line shows the address the scan will use; a red line means the VPN looks off. Tick **Scan signed in** if you want the scan to see what you see when signed in; nothing is pressed there then. Then run the scan as usual; File Lens closes only its own tabs.

Scanning a site again? Leave **Skip pages already scanned** ticked: the new scan skips pages earlier scans already did and starts on the ones they found but did not reach.

Or skip the survey and click **Run full inspection** to follow links up to the page limit. You watch it live: the page as File Lens sees it, the step it is on, and each page ticking off. With **Scan signed in**, File Lens presses nothing. Otherwise it tries the controls it finds in a fresh browser profile for each page. It skips form submit buttons and some actions it recognizes by their English labels. The report explains why pressing stopped, for example if a frame did not answer, a worker could send data or the page reached ten minutes.

**Test only where you have permission.** The temporary profile keeps cookies and storage separate from your scan. During a press, GET and HEAD requests can still reach the site with cookies set in that profile. They can change something on the server even after the temporary profile is gone.

When it finishes, the **Back end** tab shows what runs behind the site: its servers, every API call it made and what each answered, the outside companies it uses (payments, sign-in, age check, storage, tracking), the AI providers and models named in its code with their routes and costs, and its prices. It is saved as BACKEND.md in the scan folder, and the build uses it to give your copy a working local back end, not just the look. To read it again later, open the scan folder in File Lens and click BACKEND.md: the Overview shows it formatted.

---

Want one report of a web app from everything you recorded? Open **Application report** on the start screen, pick a saved scan and/or add HAR, HTML, CSS, screenshots, a Chrome Recorder file or a Playwright trace, and click **Build report**. It shows each screen with its picture, styles and calls, and each step you recorded with what it set off.

---

## 4. Ask the AI about it (tear down)

1. With something open, click **✦ AI**.
2. Scroll to **Ask the AI to tear it down**. The **Target** is already filled in with what you opened. You can also type another full path or a website address.
3. Type a question, for example:
   - *What does this program do?*
   - *Which servers does it talk to?*
   - *How is the save file written?*
4. Click **Ask**. While the AI works you see which tools it is using. Then the answer appears, with the evidence it found.

The AI only reads. It does not change your file. Earlier questions and answers are kept under **Earlier questions**.

---

## 5. Build a copy (put it back together)

1. Open a website or app, then go to **BUILD** (top bar) or the **Build Brief** tab.
2. Check the line **Builder: …**. It shows which AI will build. Change it right there or in **✦ AI**.
3. Give the build a **name**, add any **notes**, and click **Start building**.
4. **Build progress** shows the AI's plan with ticks and the copy running live next to the original. Use **Overlay** with the see-through slider to lay the original on top.
5. When it finishes, File Lens opens **your new version in your browser** by itself. **Open it in the browser** opens it again.
6. **Check a build** measures the copy against the original (text, pixels, layout). **Match the original** keeps correcting and re-checking in rounds. The copy is built to work like the original, not just look like it: every control the scan pressed must do the same thing.

**Pictures and 3D models (optional).** If you have a fal.ai, OpenAI, OpenRouter, xAI or Meshy key, add it on the build panel and tick **Let the builder make pictures and 3D models with these keys**.

---

## 6. Deep or Clean room

The **DEEP** switch in the top bar decides how far File Lens may look:

- **◉ Deep**: everything, including reading inside programs (code, decompiling).
- **◌ Clean room**: only what is visible from outside (screens, words, layout, behaviour). Nothing from inside is read or shown, also not by the AI tools. Builds started in Clean room are told to work only from that.

Switching back to **Deep** looks at the open file again; what you typed stays. Only you can switch to Deep, not a tool or an AI.

---

## 7. When something doesn't work

| What you see | What to do |
|---|---|
| The AI says *not installed* | Install it (section 2), then click **Look again** in **✦ AI**. |
| The AI says *not signed in* | Run its sign-in command from the table in section 2, then click **Look again**. |
| Extra slot says *no key yet* | Paste your key in the **Extra slot** box and click **Save**. |
| A feature says a helper is missing | Open **Tools & helpers** (left side). It lists what is missing and what it is for. Everything else still works. |
| Windows warns about the installer | **More info → Run anyway** (the installer is not signed yet). |
| Mac says the app is damaged | Run `xattr -cr "/Applications/File Lens.app"` once. |

Still stuck? [Open an issue](https://github.com/Amishgangsta/File-Lens-Open-Anything/issues) and say what you clicked and what you saw.
