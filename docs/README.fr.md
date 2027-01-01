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

# File Lens · Français

**Améliorations de sécurité de la version 0.3.4** — File Lens utilise `ws` 8.23.4 pour limiter le temps consacré aux messages particulièrement volumineux ou complexes. Cette mesure réduit le risque d’interruption de l’analyse d’un site web.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) complète File Lens sous Linux et s’installe séparément. Consultez les explications à côté du code et, depuis la version 1.2, recherchez du texte dans les réponses décodées des enregistrements HAR. La page du projet présente des exemples et propose des programmes d’installation pour Linux, Windows et Mac.

## Installation

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Avant l’installation, comparez la somme SHA-256 du fichier téléchargé à celle indiquée dans [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

Sous Linux, l’analyse avec Firefox a été testée avec l’AppImage et le paquet DEB décompressé. Les paquets Windows et macOS ont été vérifiés sous Linux sans lancement sur ces deux systèmes.

Le programme d’installation Windows et l’application macOS ne sont pas signés. L’application macOS n’est pas non plus notariée par Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Premiers pas

1. Dans le menu du globe, choisissez Français et cliquez sur **Appliquer**.
2. Utilisez **Ouvrir un fichier…** ou déposez un fichier dans la fenêtre. Dans **Rapport d’application**, ajoutez un fichier HAR puis cliquez sur **Générer le rapport**.
3. L’interface et les rapports fonctionnent hors ligne. Choisissez séparément la langue des rapports et des réponses de l’IA. Vérifiez les données avant tout envoi à un fournisseur externe. Traduction provisoire.

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[Comment améliorer File Lens ? Donnez-nous votre avis.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
