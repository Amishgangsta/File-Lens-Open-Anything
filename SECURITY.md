# Security

File Lens is a local-first APK security and development tool. All parsing happens in-browser by default. Optional integrations with external services and CLI tools are user-initiated and explicitly opt-in.

## Core principles

- **Local by default.** APK parsing, decoding, and analysis run in the browser with no data leaving the machine unless the user explicitly triggers an integration.
- **No silent transmission.** File Lens never uploads, emails, or sends APK data anywhere without a direct user action.
- **No execution without a sandbox.** APKs are not executed on the host machine. Dynamic analysis features (if added) will require an explicitly configured Android emulator or sandbox environment chosen by the user.
- **User controls all external calls.** VirusTotal lookups, backend decompile requests, certificate validation services — none of these run automatically. Each requires a deliberate user action and visible feedback.

## What File Lens does

- Parses APK archives as ZIP data locally in the browser.
- Decodes AndroidManifest.xml, DEX class/method structure, resources.arsc, and META-INF certificates using local TypeScript implementations.
- Computes local SHA fingerprints for certificate files.
- Exports JSON and Markdown reports locally.

## Planned integrations (opt-in)

These are explicitly permitted under the new direction:

| Integration | Trigger | Data sent |
|---|---|---|
| VirusTotal file hash lookup | User clicks "Check hash" | SHA-256 of the APK only, not the file itself |
| VirusTotal file submission | User clicks "Submit to VirusTotal" | Full APK file |
| Backend decompile service | User clicks "Decompile with JADX" | DEX bytes for the selected file |
| CLI tool bridge (Electron/Tauri) | User configures tool path in settings | APK path on local disk; tool runs locally |
| Certificate validation | User clicks "Validate chain" | Certificate bytes only |

## CLI tool bridge (desktop packaging)

When File Lens is packaged as a desktop app (Electron or Tauri), it may shell out to locally installed tools chosen by the user:

- `apktool` — full APK decompilation and resource decoding
- `jadx` — DEX to Java decompilation
- `aapt2` / `apkanalyzer` — resource and manifest inspection
- `apksigner` / `jarsigner` — signature verification
- `adb` — device interaction and dynamic trace capture

All tool paths are user-configured. File Lens never downloads or bundles these tools automatically.

## What File Lens will never do

- Execute an APK on the host machine outside a user-configured Android sandbox.
- Silently upload APK data to any server.
- Add hidden telemetry, analytics, or usage tracking.
- Install APKs on connected devices without an explicit user action.
- Store APK data in a cloud database without user consent.
