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

# File Lens · 简体中文

**0.3.4 版安全性增强** — File Lens 已将 WebSocket 库升级到 `ws` 8.23.4，减少处理超大或复杂消息时的资源占用，降低网站分析中断的风险。

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) 是 File Lens 在 Linux 上的配套应用，需要单独安装。您可以对照源代码阅读讲解。从 1.2 版开始，还可以搜索 HAR 记录中已解码的响应内容。项目页面提供了使用示例，以及适用于 Linux、Windows 和 Mac 的安装程序。

## 安装

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · 安装前，请将下载文件的 SHA-256 校验值与 [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt) 中的对应值进行比对。

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

已在 Linux 上使用 AppImage 和解包后的 DEB 测试 Firefox 网站分析功能。Windows 和 macOS 安装包仅在 Linux 上检查了内容，尚未在相应系统上启动应用。

Windows 安装程序和 macOS 应用均未签名。macOS 应用也未经 Apple 公证。

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## 快速入门

1. 点击地球图标，选择简体中文，然后点击**应用**。
2. 点击**打开文件…**，也可将文件拖入窗口。在**应用报告**中添加 HAR 文件，然后点击**生成报告**。
3. 界面和报告支持离线使用。可分别设置报告和 AI 回复的语言。向外部服务发送数据前请先检查内容。翻译为预览版。

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[您希望 File Lens 改进哪些地方？欢迎留言。](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
