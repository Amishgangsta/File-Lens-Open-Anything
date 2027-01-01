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

# File Lens en español

File Lens examina archivos, programas y sitios web y muestra las evidencias que respaldan sus conclusiones. La interfaz en español es una versión preliminar. A partir de la versión 0.2.6 se puede elegir entre los diez idiomas.

**Mejoras de seguridad en la versión 0.3.4** — File Lens usa `ws` 8.23.4 para limitar el procesamiento de mensajes de gran tamaño o complejidad. Así se reduce el riesgo de que se interrumpa el análisis de un sitio web.

## Plain-Sight

[Plain-Sight](https://github.com/Amishgangsta/Plain-Sight) complementa File Lens en Linux. Se instala por separado y permite consultar las explicaciones junto al código y buscar texto en las respuestas decodificadas de capturas HAR desde la versión 1.2. La página del proyecto muestra ejemplos y ofrece instaladores para Linux, Windows y Mac.

## Instalación

[File Lens 0.3.4](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/tag/v0.3.4) · Antes de instalar, compare la suma SHA-256 del archivo descargado con la que figura en [SHA256SUMS.txt](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/SHA256SUMS.txt).

- Linux x86-64 — [FileLens-0.3.4-x86_64.AppImage](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-x86_64.AppImage)
- Debian / Ubuntu — [filelens_0.3.4_amd64.deb](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/filelens_0.3.4_amd64.deb)
- Windows x64 — [FileLens-Setup-0.3.4.exe](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-Setup-0.3.4.exe)
- macOS Apple silicon — [FileLens-0.3.4-mac-arm64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-arm64.zip)
- macOS Intel — [FileLens-0.3.4-mac-x64.zip](https://github.com/Amishgangsta/File-Lens-Open-Anything/releases/download/v0.3.4/FileLens-0.3.4-mac-x64.zip)

En Linux se probó el análisis de Firefox con la AppImage y el paquete DEB descomprimido. Los paquetes de Windows y macOS se revisaron en Linux sin ejecutar la aplicación en esos sistemas.

El instalador de Windows y la aplicación para macOS no tienen firma digital. La aplicación para macOS tampoco está notarizada por Apple.

Linux (AppImage)

```sh
chmod +x FileLens-0.3.4-x86_64.AppImage
./FileLens-0.3.4-x86_64.AppImage
```

Debian / Ubuntu

```sh
sudo apt install ./filelens_0.3.4_amd64.deb
```

## Primeros pasos

1. Abra el menú del globo terráqueo en la parte superior. El idioma predeterminado es el del sistema. Elija Español y pulse **Aplicar**.
2. Pulse **Abrir archivo…** o arrastre un archivo a la ventana. Consulte las observaciones en **Evidencias**.
3. Para generar un **Informe de aplicación**, elija un análisis guardado o añada un archivo HAR. Pulse **Generar informe**. Puede elegir otro idioma para los informes nuevos.
4. El **Análisis conjunto** usa dos programas de IA con sesión iniciada. Puede solicitar respuestas en inglés y mantener la interfaz en español. Revise qué datos se enviarán a los proveedores antes de iniciar el análisis.

Los paquetes de idiomas funcionan sin conexión. Los proveedores de IA pueden requerir conexión y una suscripción. Los archivos originales, las URL y los identificadores de evidencia se conservan. Las grabaciones pueden contener datos confidenciales. Algunos textos técnicos y el manual completo siguen en inglés.

[Manual en inglés](MANUAL.md) · [English](../README.md) · [Deutsch](README.de.md)

[¿Qué podemos mejorar en File Lens? Cuéntanos.](https://github.com/Amishgangsta/File-Lens-Open-Anything/discussions)
