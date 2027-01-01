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

# File Lens · Italiano

**Miglioramenti alla sicurezza nella versione 0.3.4** — File Lens usa `ws` 8.23.4 per limitare le risorse dedicate ai messaggi particolarmente grandi o complessi. Questo riduce il rischio di interruzioni durante l’analisi dei siti web.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) affianca File Lens su Linux e si installa separatamente. Puoi leggere le spiegazioni accanto al codice e, dalla versione 1.2, cercare testo nelle risposte decodificate delle registrazioni HAR. La pagina del progetto mostra alcuni esempi e offre i programmi di installazione per Linux, Windows e Mac.

## Installazione

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Prima di installare, confronta la somma SHA-256 del file scaricato con quella indicata in [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

Su Linux è stata provata l’analisi con Firefox usando l’AppImage e il pacchetto DEB estratto. I pacchetti per Windows e macOS sono stati controllati su Linux senza avviare l’applicazione sui rispettivi sistemi.

Il programma di installazione per Windows e l’app per macOS non sono firmati. L’app per macOS non è autenticata da Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Primi passi

1. Nel menu del globo scegli Italiano e premi **Applica**.
2. Usa **Apri file…** o trascina un file nella finestra. In **Rapporto sull’applicazione** aggiungi un file HAR e premi **Genera rapporto**.
3. Interfaccia e rapporti funzionano offline. Scegli separatamente la lingua dei rapporti e delle risposte IA. Controlla i dati prima di inviarli a fornitori esterni. Traduzione preliminare.

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[Come possiamo migliorare File Lens? Scrivici.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
