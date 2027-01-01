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

# File Lens auf Deutsch

File Lens untersucht Dateien, Programme und Websites und zeigt, worauf seine Ergebnisse beruhen. Die deutsche Oberfläche ist eine Vorschau. Ab Version 0.2.6 stehen alle zehn Sprachen zur Auswahl.

**Sicherheitsverbesserungen in Version 0.3.4** — File Lens verwendet `ws` 8.23.4. Damit reagiert die Website-Analyse auch bei ungewöhnlich großen oder komplexen Nachrichten zuverlässiger.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) ergänzt File Lens unter Linux. Die separat installierte Anwendung erklärt Quellcode Zeile für Zeile und durchsucht ab Version 1.2 dekodierte Antworten in HAR-Aufzeichnungen. Die Projektseite zeigt Beispiele und bietet Installationspakete für Linux, Windows und Mac.

## Installation

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Vergleichen Sie vor der Installation die SHA-256-Prüfsumme Ihrer Datei mit dem Eintrag in [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

Unter Linux wurde die Firefox-Analyse mit dem AppImage und dem entpackten DEB-Paket getestet. Die Pakete für Windows und macOS wurden unter Linux geprüft, aber auf den Zielsystemen nicht gestartet.

Der Windows-Installer und die Mac-App sind nicht signiert. Die Mac-App ist außerdem nicht von Apple notarisiert.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Erste Schritte

1. Öffnen Sie oben das Sprachmenü über das Globussymbol. Die Voreinstellung folgt der Systemsprache. Wählen Sie Deutsch und klicken Sie auf **Übernehmen**.
2. Wählen Sie **Datei öffnen…** oder ziehen Sie eine Datei ins Fenster. Unter **Belege** finden Sie die zugehörigen Beobachtungen.
3. Für einen **Anwendungsbericht** wählen Sie einen gespeicherten Scan oder fügen Sie eine HAR-Datei hinzu. Klicken Sie auf **Bericht erstellen**. Die Sprache für neue Berichte lässt sich separat festlegen.
4. **Gemeinsame Analyse** verwendet zwei angemeldete KI-Programme. Sie können Englisch als Antwortsprache wählen, während die Oberfläche auf Deutsch bleibt. Überprüfen Sie vor der Übermittlung, welche Daten an die Anbieter gehen.

Die Sprachpakete funktionieren offline. KI-Anbieter können eine Verbindung und ein Abonnement benötigen. Originaldateien, URLs und Belegkennungen bleiben unverändert. Aufzeichnungen können vertrauliche Daten enthalten. Einige Fachtexte und das vollständige Handbuch liegen auf Englisch vor.

[Englisches Handbuch](MANUAL.md) · [English](../README.md) · [Español](README.es.md)

[Was können wir an File Lens verbessern? Schreiben Sie uns.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
