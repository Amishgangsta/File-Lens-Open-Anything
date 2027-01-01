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

# File Lens · Português (Brasil)

**Melhorias de segurança na versão 0.3.4** — O File Lens usa a biblioteca `ws` 8.23.4 para limitar os recursos usados no processamento de mensagens muito grandes ou complexas. Isso reduz o risco de interrupções durante a análise de sites.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) é um aplicativo complementar ao File Lens para Linux, instalado separadamente. Leia as explicações ao lado do código e, a partir da versão 1.2, pesquise texto nas respostas decodificadas de gravações HAR. A página do projeto mostra exemplos e oferece instaladores para Linux, Windows e Mac.

## Instalação

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Antes de instalar, compare a soma SHA-256 do arquivo baixado com o valor indicado em [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

No Linux, a análise com Firefox foi testada com o AppImage e o pacote DEB extraído. Os pacotes para Windows e macOS foram verificados no Linux, sem executar o aplicativo nos sistemas de destino.

O instalador para Windows e o aplicativo para macOS não têm assinatura digital. O aplicativo para macOS também não foi autenticado pela Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Primeiros passos

1. No menu do globo, escolha Português (Brasil) e clique em **Aplicar**.
2. Use **Abrir arquivo…** ou arraste um arquivo para a janela. Em **Relatório do aplicativo**, adicione um HAR e clique em **Gerar relatório**.
3. A interface e os relatórios funcionam offline. Escolha separadamente o idioma dos relatórios e das respostas da IA. Verifique os dados antes de enviá-los a provedores externos. A tradução é preliminar.

[English](../README.md) · [Manual](MANUAL.md) · [GitHub](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/latest)

[Como podemos melhorar o File Lens? Conte para a gente.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
