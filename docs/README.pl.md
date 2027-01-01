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

# File Lens · Polski

**Ulepszenia zabezpieczeń w wersji 0.3.4** — File Lens korzysta z biblioteki `ws` 8.23.4. Ogranicza to obciążenie przy przetwarzaniu wyjątkowo dużych lub złożonych wiadomości i zmniejsza ryzyko przerwania analizy witryny.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) to osobna aplikacja dla Linuksa, która uzupełnia File Lens. Po jej zainstalowaniu możesz czytać objaśnienia obok kodu, a od wersji 1.2 także przeszukiwać zdekodowane odpowiedzi w zapisach HAR. Strona projektu zawiera przykłady oraz instalatory dla systemów Linux, Windows i Mac.

## Instalacja

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Przed instalacją porównaj sumę SHA-256 pobranego pliku z wartością w pliku [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

W systemie Linux przetestowano analizę z użyciem przeglądarki Firefox w wersji AppImage i po rozpakowaniu pakietu DEB. Pakiety dla Windows i macOS sprawdzono w systemie Linux bez uruchamiania aplikacji na docelowych platformach.

Instalator dla Windows i aplikacja dla macOS nie mają podpisu cyfrowego. Aplikacja dla macOS nie przeszła też procesu notaryzacji Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Pierwsze kroki

1. W menu z globusem wybierz Polski i kliknij **Zastosuj**.
2. Wybierz **Otwórz plik…** lub przeciągnij plik do okna. W sekcji **Raport aplikacji** dodaj plik HAR i kliknij **Utwórz raport**.
3. Interfejs i raporty działają offline. Język raportów i odpowiedzi AI można ustawić osobno. Sprawdź dane przed wysłaniem ich do zewnętrznych dostawców. Tłumaczenie wstępne.

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[Co możemy poprawić w File Lens? Napisz do nas.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
