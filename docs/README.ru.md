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

# File Lens · Русский

**Улучшения безопасности в версии 0.3.4** — File Lens использует библиотеку `ws` 8.23.4. Она снижает нагрузку при обработке необычно больших или сложных сообщений и уменьшает риск прерывания анализа сайта.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) — дополнение к File Lens для Linux, которое устанавливается отдельно. Читайте пояснения рядом с кодом, а начиная с версии 1.2 ищите текст в декодированных ответах в записях HAR. На странице проекта есть примеры и установщики для Linux, Windows и Mac.

## Установка

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Перед установкой сравните контрольную сумму SHA-256 загруженного файла со значением в [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

В Linux проверили анализ сайтов через Firefox в AppImage и распакованном пакете DEB. Содержимое пакетов для Windows и macOS проверили в Linux. На самих этих системах приложение не запускали.

Установщик для Windows и приложение для macOS не подписаны. Приложение для macOS также не прошло нотариальное заверение Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Первые шаги

1. В меню с глобусом выберите Русский и нажмите **Применить**.
2. Нажмите **Открыть файл…** или перетащите файл в окно. В разделе **Отчёт о приложении** добавьте файл HAR и нажмите **Создать отчёт**.
3. Интерфейс и отчёты работают без сети. Языки отчётов и ответов ИИ выбираются отдельно. Проверьте данные перед отправкой внешним сервисам. Перевод предварительный.

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[Как улучшить File Lens? Поделитесь своим мнением.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
