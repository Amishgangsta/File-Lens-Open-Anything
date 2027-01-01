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

# File Lens · 日本語

**バージョン 0.3.4 のセキュリティ強化** — WebSocket ライブラリを `ws` 8.23.4 に更新しました。極端に大きなメッセージや複雑なメッセージの処理負荷を抑え、ウェブサイトの調査が中断するリスクを軽減します。

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) は Linux 版 File Lens と組み合わせて使うアプリで、別途インストールが必要です。コードと解説を並べて読めます。バージョン 1.2 からは HAR 記録内のデコード済みレスポンスも検索できます。プロジェクトページには使用例と、Linux、Windows、Mac 用のインストーラーがあります。

## インストール

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · インストール前に、ダウンロードしたファイルの SHA-256 を [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt) の値と照合してください。

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

Linux では AppImage と展開した DEB パッケージで Firefox の解析をテストしました。Windows 版と macOS 版は Linux 上でパッケージの内容を確認しました。各 OS での起動は未確認です。

Windows インストーラーと macOS アプリは未署名です。macOS アプリは Apple の公証も受けていません。

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## はじめに

1. 地球のアイコンから日本語を選び、**適用**を押します。
2. **ファイルを開く…**を選ぶか、ファイルをウィンドウにドロップします。**アプリケーションレポート**に HAR ファイルを追加し、**レポートを作成**を押します。
3. 画面とレポートはオフラインで利用できます。レポートと AI の回答言語を個別に設定できます。外部サービスに送る前にデータを確認してください。翻訳は暫定版です。

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[File Lens の改善点をお聞かせください。](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
