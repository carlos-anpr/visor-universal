<div align="center">
  <img src="assets/logo.svg" width="110" height="110" alt="Logotipo de Visor Universal">
</div>

<h1 align="center">Visor Universal</h1>

<p align="center">
  <strong>El visor de documentos que pesa menos que un navegador y abre de todo.</strong><br>
  PDF, Word, Excel, PowerPoint, eBooks, Markdown, código e imágenes en un único ejecutable nativo.<br>
  <strong>Sin Office. Sin Adobe. Sin internet.</strong>
</p>

<p align="center">
  <a href="https://github.com/carlos-anpr/visor-universal/releases/latest">
    <img src="https://img.shields.io/badge/Descargar_para_Windows-1D4ED8?style=for-the-badge&logo=windows11&logoColor=white" alt="Descargar para Windows">
  </a>
  <a href="https://www.rust-lang.org/">
    <img src="https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white" alt="Rust">
  </a>
  <a href="https://tauri.app/">
    <img src="https://img.shields.io/badge/Tauri_v2-24C8D8?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri v2">
  </a>
  <img src="https://img.shields.io/badge/100%25_Offline-0F172A?style=for-the-badge" alt="100 % offline">
  <br>
  <a href="#plugins-oficiales">
    <img src="https://img.shields.io/badge/10_Plugins-1D4ED8?style=for-the-badge" alt="10 plugins oficiales">
  </a>
  <a href="https://www.microsoft.com/windows">
    <img src="https://img.shields.io/badge/Windows_10%2F11-0078D6?style=for-the-badge&logo=windows11&logoColor=white" alt="Windows 10/11">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/Licencia-MIT-22C55E?style=for-the-badge&logo=opensourceinitiative&logoColor=white" alt="Licencia MIT">
  </a>
</p>

<p align="center"><sub>Rust · Tauri v2 · WebView2 / WebKitGTK · 10 plugins · vista dividida · 100 % local · 0 telemetría</sub></p>

---

> **≈ 11 MB. 10 plugins. 0 dependencias. 100 % offline.**  
> Un solo ejecutable para leer, editar, comparar en vista dividida, organizar en grupos y compartir todo lo que te llega. Tus documentos no salen de tu red local.

Si alguna vez has instalado un visor de 200 MB para abrir un PDF de 40 KB, esto es para ti.

## ¿Por qué Visor Universal?

Porque abrir un documento no debería costarte media docena de programas, una suscripción ni subir tus archivos a la nube.

| **≈ 9,8 MB** | **30–372 ms** | **60 FPS** |
|:---:|:---:|:---:|
| Binario nativo en **Rust + Tauri**. Un visor Electron típico pesa más de **150 MB** antes de abrir nada. | Cambio entre pestañas: desde una pestaña en espera hasta un plugin ya montado. Sin recargas. | Desplazamiento fluido en hojas de **50 000 filas** gracias a la cuadrícula virtualizada. |
| **0 Adobe · 0 Office** | **100 % local** | **10 plugins** |
| PDF, Word, Excel, PowerPoint, eBooks y más sin Acrobat, Office ni LibreOffice instalados. | Sin cuentas, sin telemetría, sin CDN. Ni un byte de tus documentos sale de tu red local. | Arquitectura `.uvplugin`: visores y extensiones del shell en caliente. |

| Aspecto | **Visor Universal** | Visor Electron típico |
|:--|:---:|:---:|
| Tamaño del binario | **≈ 9,8 MB** | +150 MB |
| Motor | **Rust + WebView2 nativo** | Chromium embebido completo |
| Office / Adobe | **0 dependencias** | Visores externos o nube |
| Privacidad | **100 % local, sin cuentas** | Sujeta a cuentas y telemetría |
| Plugins | **`.uvplugin` en caliente** | Extensiones con reinicio |
| Formatos | **10 plugins, +52 extensiones** | Variable |

<sub>Tamaño del binario release (puede variar ligeramente entre compilaciones); los diez plugins oficiales añaden ~6,7 MB. Tiempos medidos en Windows 11 sobre el binario release: dependen del plugin y del tamaño del documento.</sub>

## Linux

Funciona en Linux con **WebKitGTK 4.1 ≥ 2.44** (probado en Ubuntu 24.04, GNOME, Wayland y X11). Se instala para tu usuario, sin `sudo`:

```bash
# Requisitos de compilación (Debian/Ubuntu)
sudo apt install libwebkit2gtk-4.1-dev libpoppler-glib-dev build-essential libssl-dev librsvg2-dev
# Rust: https://rustup.rs

scripts/instalar-linux.sh            # compila e instala en ~/.local
scripts/instalar-linux.sh --predeterminado   # además, lo pone como app predeterminada
scripts/desinstalar-linux.sh [--purgar]
```

El instalador crea el lanzador del menú, los iconos, el tipo MIME de `.uvplugin` y añade Visor Universal a **«Abrir con»** de Nautilus para todos sus formatos, sin cambiar tus aplicaciones predeterminadas. Para paquetes del sistema: `cargo tauri build` genera `.deb`, `.rpm` y AppImage con los plugins integrados.

- Datos y plugins: `~/.local/share/VisorUniversal`. Archivos recibidos del móvil: `~/Descargas/Visor Universal` (carpeta XDG).
- Compartir con el móvil usa el puerto TCP **47821** del PC. Si tienes `ufw` activo: `sudo ufw allow from 192.168.0.0/16 to any port 47821 proto tcp`.
- «Copiar imagen» ofrece `image/png` y el archivo, así que `Ctrl+V` pega la imagen en GIMP, LibreOffice o el navegador y el archivo en Nautilus.
- Para que Word y PowerPoint paginen igual que en Windows conviene tener las fuentes métricas compatibles: `sudo apt install fonts-crosextra-carlito fonts-liberation`.
- Los PDF se pintan con **Poppler**, el motor de Okular y Evince: el lienzo de WebKitGTK no soporta los filtros que pdf.js necesita para algunas transparencias. pdf.js sigue a cargo de seleccionar, buscar y editar.
- WebKitGTK no respeta `@page`: al imprimir usa los márgenes del diálogo de GTK, y las hojas de Word se escalan para caber en ellos.

## Capturas

<p align="center">
  <img src="assets/screenshots/pdf-viewer.png" alt="Visor PDF de Visor Universal con miniaturas, búsqueda y edición" width="100%">
</p>

<p align="center"><em><strong>Visor PDF.</strong> Miniaturas, índice, búsqueda con contador, anotaciones, corrector y firma a mano alzada. Guardado atómico y sin Adobe.</em></p>

<p align="center">
  <img src="assets/screenshots/markdown-preview.png" alt="Vista previa de Markdown con Chart.js y tablas" width="100%">
</p>

<p align="center"><em><strong>Markdown en vivo.</strong> Vista previa con KaTeX, Mermaid, Chart.js, tablas GFM y resaltado de código. Todo renderizado en local.</em></p>

<p align="center">
  <img src="assets/screenshots/excel-dashboard.png" alt="Dashboard automático de Excel con KPIs, gráficos y filtros" width="100%">
</p>

<p align="center"><em><strong>Excel 1.3.</strong> Dashboard automático con KPIs, filtros interactivos, gráficos y exportación HTML. Hasta 50 000 filas a 60 FPS.</em></p>

## Descarga e instalación rápida

<p align="center">
  <a href="https://github.com/carlos-anpr/visor-universal/releases/latest"><strong>⬇️ Descargar la última versión</strong></a>
</p>

Elige en [Releases](https://github.com/carlos-anpr/visor-universal/releases/latest) el fichero de tu sistema:

| Sistema | Descarga |
|---|---|
| **Windows 10/11** | `visor-universal.exe` (portable) o `Visor-Universal-vX-win64-portable.zip` (con plugins y scripts «Abrir con») |
| **Ubuntu / Debian** | `Visor.Universal_X_amd64.deb` → `sudo apt install ./Visor.Universal_*.deb` |
| **Fedora / openSUSE** | `Visor.Universal-X-1.x86_64.rpm` → `sudo dnf install ./Visor.Universal-*.rpm` |
| **Cualquier Linux** | `Visor.Universal_X_amd64.AppImage` → `chmod +x` y ábrelo |

Los paquetes de Linux ya incluyen los plugins; detalles en [Linux](#linux).

### Windows

> **Versión portable, sin instalador.** Descarga `visor-universal.exe`, guárdalo en cualquier carpeta y ábrelo. No requiere administrador, no escribe en el registro y no deja servicios en segundo plano.

1. **Descarga** `visor-universal.exe` desde [Releases](https://github.com/carlos-anpr/visor-universal/releases/latest).
2. **Ábrelo.** Windows 11 ya incluye WebView2; en Windows 10 puede que necesites el [runtime de WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). No hace falta nada más.
3. **Instala los plugins que quieras.** Arrastra un archivo `.uvplugin` sobre la ventana o abre **Plugins → Instalar paquete…**. Se activan al instante, sin reiniciar.
4. **Integración opcional «Abrir con».** Añade Visor Universal al menú contextual del Explorador sin tocar tus asociaciones:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\registrar-abrir-con.ps1
```

<sub>El script escribe solo en `HKCU\Software\Classes`, no requiere administrador y **nunca** cambia el programa predeterminado de ninguna extensión. Para revertirlo: `scripts\desregistrar-abrir-con.ps1`. Si usas la versión portable, pásale la ruta del ejecutable con `-ExePath`.</sub>

### Plugins individuales

Los paquetes oficiales están en `dist-plugins/` del repositorio. Arrastra cualquiera a la ventana:

```text
dist-plugins/
├── visor-pdf-1.0.11.uvplugin
├── visor-docx-1.5.0.uvplugin
├── visor-xlsx-1.5.1.uvplugin
├── visor-md-1.1.1.uvplugin
├── visor-code-1.2.6.uvplugin
├── visor-pptx-1.4.0.uvplugin
├── visor-img-1.0.3.uvplugin
├── visor-epub-1.1.1.uvplugin
├── visor-archive-1.0.0.uvplugin
└── visor-share-1.0.0.uvplugin
```

También puedes generarlos tú mismo con `uv-pack` (ver [Crear un plugin](#crea-tu-propio-plugin-en-5-minutos)).

### Dónde vive todo

| Qué | Dónde |
|:--|:--|
| Ejecutable | Donde tú lo guardes: es portable |
| Plugins y estado | `%APPDATA%\VisorUniversal\plugins\` y `%APPDATA%\VisorUniversal\plugins-state.json` |
| Sesión y recientes | `%APPDATA%\VisorUniversal\app-state.json` |
| Modo portable / pruebas | Define `UV_DATA_DIR` con otra carpeta |

## Plugins oficiales

Diez plugins oficiales (nueve visores de formatos + la extensión opcional de compartición LAN), un solo lenguaje: instalar, arrastrar, usar. Todos funcionan sin conexión a internet y bajo una CSP estricta.

Un archivo con una extensión desconocida, o sin ella, se abre en el visor de texto si su contenido es texto plano.

| Plugin | Versión | Formatos / Tipo | Lo mejor |
|:--|:---:|:--|:--|
| **Visor PDF** | `1.0.11` | `.pdf` | Leer, buscar, anotar, firmar y reorganizar páginas |
| **Visor Word** | `1.5.0` | `.docx`, `.doc`, `.rtf` | Páginas y líneas como en Word (motor nativo), búsqueda, formato y tablas |
| **Visor Excel y CSV** | `1.5.1` | `.xlsx`, `.xlsm`, `.xls`, `.ods`, `.csv`, `.tsv` | Formatos y estilos como en Excel, fórmulas, dinámicas, gráficos y dashboard |
| **Visor Markdown** | `1.1.1` | `.md`, `.markdown`, `.mdown`, `.mkd` | Vista previa con KaTeX, Mermaid y Chart.js |
| **Visor Código, Datos y Web** | `1.2.6` | JSON, XML, YAML, TOML, HTML, SVG, TXT y +20 lenguajes | CodeMirror, lista de coincidencias con vista previa, árbol y web |
| **Visor PowerPoint** | `1.4.0` | `.pptx`, `.ppsx`, `.potx` | Diapositivas como en PowerPoint, presentación automática y edición WYSIWYG |
| **Visor Imágenes** | `1.0.3` | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.ico`, `.avif` | Navegación por carpeta y portapapeles dual |
| **Lector de eBooks** | `1.1.1` | `.epub`, `.fb2`, `.cbz` | Índice TOC, modo continuo tipo PDF, Sepia, marcadores y búsqueda |
| **Visor de Comprimidos** | `1.0.0` | `.zip`, `.tar`, `.tgz`, `.gz` | Árbol de contenido, búsqueda, extracción selectiva y apertura directa en pestaña o vista dividida |
| **Compartir con dispositivos** | `1.0.0` | Extensión del shell (LAN + QR) | Emparejamiento QR sin apps, envío PC ↔ Móvil y texto rápido |

<details>
<summary><strong>📄 Visor PDF 1.0.11 — leer y editar sin Acrobat</strong></summary>

- **Navegación completa**: miniaturas, índice de marcadores, primera/anterior/siguiente/última página, campo de página editable y `Ctrl+G` para saltar.
- **Cuatro modos de vista**: una página, dos páginas, dos páginas al revés y portada separada. Zoom de 50 a 300 %, ajustar al ancho o a la página, `Ctrl + rueda` y rotación acumulativa.
- **Búsqueda en todo el documento** con contador exacto (`3 de 12`), resaltado de coincidencias, `Enter`/`Shift+Enter` y opción `Aa`.
- **Edición real sobre el PDF**: cajas de texto, corrector opaco, resaltado de colores, lápiz/firma a mano alzada y notas adhesivas. Deshacer y rehacer.
- **Organización de páginas**: rotar, mover, eliminar, añadir una página en blanco o **anexar otro PDF** al final.
- **Guardado atómico** con `pdf-lib`; tras guardar se recarga conservando página, vista y zoom. Imprime con `Ctrl+P`.
- **Cero Adobe, cero conexión**: todo el render y la edición ocurren en local.
</details>

<details>
<summary><strong>📝 Visor Word 1.5.0 — DOCX fiel, sin Office</strong></summary>

- **Render fiel** con motor nativo: mismas páginas y líneas que Word, con guiones a final de línea, columnas, letra capital, notas, tablas anidadas y marcas de agua por sección.
- **Gráficos, SmartArt, formas y efectos de imagen** dibujados con el motor del Visor PowerPoint.
- **Búsqueda y reemplazo**, edición de formato y tablas, y **exportación a HTML**.
- **Compatibilidad total**: abre `.docx`, `.doc` (Word 97–2003) y `.rtf`. Los formatos antiguos se convierten sin Office ni internet.
- **Guardado seguro**: al guardar un `.doc` o `.rtf` se crea una copia `.docx` y el original permanece intacto.
</details>

<details>
<summary><strong>📊 Visor Excel y CSV 1.3.2 — dinámicas, gráficos y dashboard</strong></summary>

- **Cuadrícula virtualizada** con cabeceras fijas, paneles inmovilizados, zoom y temas claro/oscuro. Hasta **50 000 filas a 60 FPS**.
- **Fórmulas en inglés y español** con recálculo, referencias entre hojas y detección de ciclos. Filtros, ordenación, autosuma, bordes, formatos numéricos y combinación de celdas.
- **Tabla dinámica**: filas, columnas, valores (suma, promedio, recuento, mínimo, máximo), filtros y orden. Se inserta como hoja nueva `Dinámica - <Columna>`.
- **Gráficos**: barras, líneas, área, tarta y anillo; varias series, agregación, fechas por día/mes/año y cinco paletas. Exporta PNG o inserta el gráfico en la hoja.
- **Dashboard automático**: detecta métricas, categorías y fechas; crea KPIs, filtros interactivos, barras, anillo, tendencia y tabla *Top grupos*. **Exportar Dashboard HTML** genera un informe autocontenido.
- **Edición de objetos**: imágenes PNG/JPEG/GIF y gráficos insertados se mueven, redimensionan y conservan su anclaje al guardar.
- **Guardado OOXML** con estilos, CSV/TSV con su delimitador y codificación, y copia `.xlsx` para `.xls`/`.ods`.
- **Carga bajo demanda**: `viewer.js` ~65 KiB; el códec XLSX, Chart.js, las dinámicas y los gráficos solo se cargan cuando se usan.
</details>

<details>
<summary><strong>📝 Visor Markdown 1.1.1 — escribir y ver el resultado</strong></summary>

- **Editor + vista previa en vivo**, modo dividido, índice lateral, barra de formato y búsqueda/reemplazo.
- **GFM completo**: tablas, listas de tareas, alertas de GitHub, notas al pie y bloques de código con resaltado.
- **Matemáticas y diagramas**: **KaTeX**, **Mermaid** y **Chart.js** renderizados sin conexión.
- **Formato y exportación**: atajos `Ctrl+B`/`Ctrl+I`/`Ctrl+K`, zoom, impresión y **Exportar HTML** autocontenido.
- **Rendimiento**: Mermaid, Chart.js, KaTeX, emoji y el resaltador se cargan solo cuando el documento los necesita.
</details>

<details>
<summary><strong>🧑‍💻 Visor Código, Datos y Web 1.2.6 — para todo lo demás</strong></summary>

- **CodeMirror 6**: resaltado por lenguaje, números de línea, plegado, emparejado de corchetes, ajuste de línea, buscar/reemplazar con regex, zoom e impresión.
- **Lista de resultados con vista previa** (estilo Notepad++ / VS Code): en búsquedas sobre ficheros largos muestra el número de línea y el fragmento resaltado de cada coincidencia con salto directo al hacer clic, en una barra fija sin parpadeos.
- **Codificaciones reales**: detecta UTF-8, BOM, UTF-16 y Windows-1252, y conserva codificación y fin de línea al guardar.
- **Datos estructurados** (JSON, JSONC, XML, YAML, TOML): modos Código, Dividida y **Árbol** con filtro, plegado y copia de rutas/valores. Pretty Print, minificar, validación en vivo y conversión JSON ↔ YAML.
- **Web y SVG**: vista previa en iframe aislado con tamaños Escritorio, Tablet y Móvil; scripts desactivados por defecto y ejecutados en sandbox si se activan.
- **Texto plano**: ordenar líneas, quitar duplicados, recortar espacios y cambiar mayúsculas/minúsculas.
- **Carga bajo demanda**: `viewer.js` ~66 KiB; cada gramática y formateador se carga al usarse.
</details>

<details>
<summary><strong>📽️ Visor PowerPoint 1.4.0 — presentar y editar</strong></summary>

- **Render fiel al tema**: fondos, degradados, formas, listas, tablas, imágenes, grupos, notas del orador, miniaturas y clasificador.
- **Rueda del ratón**: con la lámina ajustada a la ventana, cada paso cambia de diapositiva, como en PowerPoint.
- **Modo Presentación**: pantalla completa con `F5` o `Shift+F5` (desde la actual), avance manual o **automático** (3–20 s, bucle, transiciones), salto por número, pantalla negra (`B`) o blanca (`W`) y salida con `Esc`.
- **Modo Editar WYSIWYG**: edición en el sitio sobre la diapositiva, sin `<textarea>`; negrita, cursiva, subrayado, tamaño y color aplicados solo a la selección o al párrafo tocado, conservando viñetas y estilos.
- **Organización**: insertar cuadros de texto e imágenes, mover, duplicar, reordenar, ocultar o eliminar diapositivas, con deshacer/rehacer.
- **Archivo**: guardado OOXML real que conserva temas, patrones, diseños y medios; **Guardar como…** `.pptx`, exportación HTML e impresión A4 horizontal.
- **Gráficos y SmartArt**: columnas, barras, líneas, áreas y tartas, también en 3D; el SmartArt sin dibujo guardado se compone a partir de su definición.
- **Volumen**: biseles, extrusión, materiales, luces y reflejos.
- **Límites honestos**: no reproduce vídeo ni animaciones originales de PowerPoint; el volumen, los gráficos 3D y algunos diseños de SmartArt son aproximados, y el aspecto final depende de las fuentes instaladas.
</details>

<details>
<summary><strong>🖼️ Visor Imágenes 1.0.3 — ver, editar y copiar</strong></summary>

- **Visor rápido**: ajuste inicial, tamaño real, zoom al puntero, desplazamiento, fondos de transparencia y reproducción de WebP/GIF animados.
- **Navegación por la carpeta**: `←`/`→` recorren las imágenes en orden natural (`foto2` antes que `foto10`), con contador y tira de miniaturas.
- **Edición básica**: rotar 90°, voltear, recortar con asas, redimensionar proporcional, lápiz, flecha, rectángulo y texto; deshacer/rehacer.
- **Portapapeles dual en apps y carpetas**: **Copiar imagen** deja a la vez **mapa de bits** (`CF_DIB`, para pegar en WhatsApp, Word, Teams o Paint), **PNG con transparencia** y **archivo** (`CF_HDROP`, para pegar un `.png` directamente en una carpeta del Explorador). Si la imagen no se ha editado se copia el original; si se ha editado, la versión nueva se guarda en `%TEMP%\VisorUniversal\portapapeles\`.
- **Guardado**: PNG, JPEG o WebP según el original; GIF, BMP, ICO y AVIF se exportan como PNG. También imprime.
</details>

<details>
<summary><strong>📚 Lector de eBooks 1.1.1 — EPUB, FB2 y cómics CBZ con máxima comodidad</strong></summary>

- **Formatos completos**: EPUB 2 y 3 (portada, `nav.xhtml`/`toc.ncx`, imágenes embebidas), FictionBook 2 (`.fb2` UTF-8 y Windows-1251 con notas al pie) y cómics `.cbz` con orden natural y carga diferida de imágenes.
- **Dos modos de lectura**: **Capítulos / Páginas** y **Modo Continuo** (scroll fluido tipo PDF que pasa de capítulo automáticamente y sincroniza el índice, progreso y posición).
- **Comodidad visual**: temas **Auto**, **Claro**, **Sepia (`#f4ecd8`)** y **Oscuro**; tipografía Serif/Sans/Mono, tamaño de fuente (`A-`/`A+`), ancho de columna, interlineado (compacto/cómodo/amplio) y alineación (izquierda/justificado).
- **Productividad lectora**: índice lateral jerárquico (`Ctrl+G`), **marcadores** por libro (`B`), memoria automática de última posición leída, tiempo estimado restante, **modo sin distracciones** (`F` / `Esc`) y búsqueda global en todo el libro (`Ctrl+F`).
- **Seguridad estricta**: sanitización HTML por lista blanca, CSS acotado al contenedor y limpieza garantizada de Blob URLs al cerrar.
</details>

<details>
<summary><strong>📱 Compartir con dispositivos 1.0.0 — envío PC ↔ Móvil por Wi-Fi local sin instalar apps</strong></summary>

- **Extensión opcional del shell**: actívala o desactívala desde **Plugins**. En reposo mantiene **0 puertos abiertos**; el servidor LAN en Rust se levanta bajo demanda en `< 5 ms` al emparejar o enviar y se apaga automáticamente tras 5 minutos de inactividad.
- **Emparejamiento largo por código QR**: escanea el QR una sola vez desde tu móvil, tablet u otro PC (abre una PWA sin instalar nada ni pasar por tiendas).
- **Envío bidireccional**:
  - **PC → Móvil**: clic derecho en cualquier pestaña → **Enviar a dispositivo** (o **Compartir por QR rápido…** para archivos puntuales sin emparejar).
  - **Móvil → PC**: envía uno o varios archivos desde tu móvil y se guardan en `Descargas\Visor Universal\` abriéndose automáticamente en una pestaña nueva.
- **Mini portapapeles PC ↔ Móvil**: envía textos y enlaces rápidos en ambas direcciones desde la misma pantalla de **Dispositivos** / **Visor Share**, con botón de copiado y enlaces clicables.
</details>

<details>
<summary><strong>🖥️ Experiencia de escritorio — grupos de pestañas, paleta rápida y cero pérdidas</strong></summary>

- **Grupos de pestañas estilo Chrome**: agrupa documentos abiertos en bloques con nombre y 9 colores (o color **automático**), contrae y expande con transición suave, arrastra pestañas dentro/fuera de grupos o mueve grupos enteros, y restaura todo al reiniciar (`Alt+G` para agrupar la pestaña activa).
- **Paleta rápida (`Ctrl+K`)**: busca al instante (sin distinguir acentos ni mayúsculas) entre pestañas abiertas, grupos, archivos recientes y acciones del shell (`>`).
- **Menú contextual en pestañas**: gestionar grupos, **Abrir ubicación del archivo** en el Explorador de Windows (con el archivo seleccionado), enviar a dispositivos emparejados, cerrar pestaña o cerrar otras.
- **Pestañas múltiples** con indicador de cambios sin guardar y restauración de la sesión completa. La rueda del ratón las recorre desde cualquier punto de la barra superior: hacia arriba, al último documento; hacia abajo, al primero. Las pestañas se crean en espera y se cargan al activarlas; el precargado en inactividad y al pasar el ratón deja el plugin listo antes del clic.
- **Aviso al salir con cambios sin guardar**: si hay un documento pendiente, pregunta si quieres guardarlo, descartarlo o cancelar; si hay varios, muestra la lista completa con iconos y permite **Guardar todos y salir**. Si un guardado falla o cancelas un «Guardar como», el cierre se detiene y se activa esa pestaña para no perder nada.
- **Instancia única**: si ya hay una ventana abierta, abrir otro archivo desde el Explorador lo añade como pestaña, restaura la ventana y la trae al frente. `--new-window` abre una instancia independiente.
- **Crear documento nuevo** con `Ctrl+N` o el botón `+`: Markdown, Word, Excel, texto, JSON o HTML desde plantillas válidas, creadas de forma atómica y abiertas al instante.
- **Drag & drop**: arrastra un documento para abrirlo o un `.uvplugin` para instalarlo en caliente.
- **Gestor de plugins**: instalar desde paquete o carpeta, activar, desactivar y desinstalar sin reiniciar.
- **Tema claro, oscuro o sistema** con variables CSS compartidas entre el shell y los plugins.
- **Guardado atómico** en todos los formatos: archivo temporal + renombrado, para que un fallo nunca deje un documento corrupto.
</details>

## Arquitectura

Un host nativo pequeño, un shell web ligero y plugins que se enchufan en caliente. Sin frameworks pesados en el camino crítico.

```mermaid
flowchart LR
    DOC(["Documento"]) --> IO

    subgraph HOST["Host nativo · Rust + Tauri v2"]
        IPC["Comandos IPC"]
        REG["Registro de plugins"]
        IO["Lectura / escritura atómica"]
        PROTO["Protocolo uvplugin://"]
    end

    subgraph SHELL["Shell · TypeScript"]
        TABS["Pestañas, sesión y tema"]
        LOADER["PluginLoader"]
    end

    subgraph PLUGIN["Plugin .uvplugin"]
        MANIFEST["manifest.json"]
        VIEWER["viewer.js · ESM"]
        STYLES["viewer.css"]
        BACKEND["Backend JSON-RPC · opcional"]
    end

    TABS --> LOADER
    LOADER --> PROTO
    PROTO --> VIEWER
    PROTO --> STYLES
    VIEWER <--> IPC
    TABS <--> IPC
    IPC <--> REG
    REG -.-> MANIFEST
    IPC <--> IO
    VIEWER -.-> BACKEND
```

| Capa | Tecnología | Responsabilidad |
|:--|:--|:--|
| **Host nativo** | Rust + Tauri v2 | IPC, registro y validación de plugins, escritura atómica, protocolo `uvplugin://` |
| **Shell** | TypeScript + esbuild | Pestañas, sesión, tema, barra de estado, carga y precarga de plugins |
| **Plugin** | ESM + CSS + `manifest.json` | Renderizado y edición del documento; backend Rust opcional por JSON-RPC |
| **Empaquetado** | `uv-pack` | Valida el manifiesto y genera el ZIP `.uvplugin` |

- **Instalación en caliente**: el host valida el manifiesto, copia el plugin a `%APPDATA%\VisorUniversal\plugins\<id>\` y lo sirve al shell mediante el protocolo `uvplugin://`. Cero reinicios.
- **Aislamiento**: los plugins no tocan el sistema de archivos directamente; usan la API del host. La CSP es estricta y cada plugin vive bajo su propio origen.
- **Backends nativos opcionales**: un plugin puede declarar un binario Rust y comunicarse por JSON-RPC sobre stdio para tareas pesadas.
- **Caché inteligente**: los recursos versionados (`?v=<versión>`) y los chunks con hash se sirven como inmutables; WebView2 conserva el bytecode entre arranques.
- **Carga bajo demanda**: los plugins grandes dividen su código en chunks y solo descargan lo que el documento necesita.

## Crea tu propio plugin en 5 minutos

Un plugin es una carpeta (o ZIP `.uvplugin`) con un manifiesto, un módulo ESM y estilos. No hace falta compilar Rust.

```text
mi-plugin/
├── manifest.json
├── viewer.js
└── viewer.css
```

**1. `manifest.json`**

```json
{
  "apiVersion": "1.0",
  "id": "mi.plugin",
  "name": "Mi Plugin",
  "version": "1.0.0",
  "description": "Un visor de ejemplo en 5 minutos.",
  "author": "Equipo de ejemplo",
  "extensions": ["md"],
  "mimeTypes": ["text/markdown"],
  "entry": "viewer.js",
  "styles": ["viewer.css"],
  "capabilities": ["read", "write"],
  "backend": null
}
```

**2. `viewer.js`**

```js
export async function createPlugin(container, host) {
  const area = document.createElement('textarea');
  area.className = 'mi-plugin';
  area.value = new TextDecoder().decode(await host.readFile());
  area.addEventListener('input', () => host.setDirty(true));
  container.replaceChildren(area);

  return {
    async save() {
      await host.saveFile(new TextEncoder().encode(area.value));
      host.setDirty(false);
      return true;
    },
    destroy() {
      container.replaceChildren();
    }
  };
}

export default createPlugin;
```

**3. `viewer.css`**

```css
.mi-plugin {
  width: 100%;
  height: 100%;
  padding: 24px;
  border: 0;
  background: var(--uv-bg);
  color: var(--uv-text);
  font-family: var(--uv-font, system-ui, sans-serif);
}
```

**4. Empaqueta e instala**

```powershell
cargo run -p uv-pack -- ruta/a/mi-plugin mi-plugin.uvplugin
```

Arrastra `mi-plugin.uvplugin` sobre Visor Universal y abre un `.md`. Ya está: tu plugin aparece en el gestor y en la pantalla de bienvenida.

### API del host

| Método | Para qué |
|:--|:--|
| `readFile(path?)` | Lee los bytes del documento actual o de otra ruta |
| `saveFile(bytes, targetPath?)` | Guarda de forma atómica; devuelve la ruta final |
| `listSiblingFiles(extensions?)` | Lista archivos de la misma carpeta, filtrados por extensión |
| `copyImage(pngBytes, options?)` | Copia una imagen PNG al portapapeles nativo (mapa de bits, PNG y archivo) |
| `pickFile(filters?)` / `pickSavePath(defaultName?, filters?)` | Diálogos nativos de apertura y guardado |
| `officeFonts(families)` | Fuentes en la nube que Office ya descargó en el equipo (solo lectura) |
| `wordLayout(bytes, prefix)` | Maqueta un `.docx` con el motor nativo y devuelve sus páginas en JSON |
| `setDirty(bool)` / `setStatus({ left, center, right })` | Integración con pestañas y barra de estado |
| `notify(message, level)` | Avisos toast del shell |
| `invokeBackend(method, params)` | Llama al backend Rust del plugin (JSON-RPC) |

Propiedades de solo lectura: `filePath`, `fileName`, `theme`, `assetBaseUrl`, `pluginId` y `apiVersion`.

> **Consejo:** incluye las dependencias en el bundle (por ejemplo con esbuild) y carga los assets desde `host.assetBaseUrl`. En ejecución no hay CDN ni red.

## Compilar desde el código fuente

### Requisitos

| Herramienta | Versión | Uso |
|:--|:--|:--|
| Windows | 10 u 11, 64 bits | Sistema objetivo |
| WebView2 | Actualizado | Motor de la interfaz |
| Rust stable | 1.77+ | Host, `plugin-core` y `uv-pack` |
| Node.js | 20 LTS+ | Shell y plugins |
| npm | 10+ | Dependencias |

### Puesta en marcha

```powershell
git clone https://github.com/carlos-anpr/visor-universal.git
cd visor-universal

cd ui
npm install
npm run build

cd ../plugins/visor-pdf
npm install
npm run build

cd ../..
cargo run -p visor-universal
```

Para desarrollo con recarga del shell: `cd ui; npm run watch`.

### Binario release

```powershell
cargo build --release -p visor-universal
# target\release\visor-universal.exe
```

Instalador / paquete de Windows (opcional, requiere Tauri CLI):

```powershell
cargo install tauri-cli --version "^2"
cargo tauri build
```

### Empaquetar un plugin

```powershell
# Salida: <id>-<version>.uvplugin
cargo run -p uv-pack -- plugins/visor-pdf/dist
```

## Atajos de teclado

| Acción | Atajo |
|:--|:--|
| Abrir documento | <kbd>Ctrl</kbd>+<kbd>O</kbd> |
| Nuevo documento | <kbd>Ctrl</kbd>+<kbd>N</kbd> |
| Guardar / Guardar como | <kbd>Ctrl</kbd>+<kbd>S</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> |
| Cerrar pestaña | <kbd>Ctrl</kbd>+<kbd>W</kbd> |
| Pestaña siguiente / anterior | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> |
| Gestor de plugins | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> |
| Buscar / Ir a / Imprimir | <kbd>Ctrl</kbd>+<kbd>F</kbd> / <kbd>Ctrl</kbd>+<kbd>G</kbd> / <kbd>Ctrl</kbd>+<kbd>P</kbd> |
| Zoom | <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> |
| Deshacer / Rehacer | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> |
| Paleta rápida (pestañas, grupos, recientes y comandos `>`) | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| Agrupar o editar grupo de la pestaña activa | <kbd>Alt</kbd>+<kbd>G</kbd> |

| Plugin | Atajos propios |
|:--|:--|
| PDF | <kbd>Ctrl</kbd>+<kbd>F</kbd> buscar · <kbd>Ctrl</kbd>+<kbd>G</kbd> ir a página · <kbd>Ctrl</kbd>+<kbd>P</kbd> imprimir |
| eBooks | <kbd>←</kbd>/<kbd>→</kbd> capítulo/página · <kbd>Ctrl</kbd>+<kbd>G</kbd> índice · <kbd>B</kbd> marcador · <kbd>F</kbd> modo lectura · <kbd>Ctrl</kbd>+<kbd>F</kbd> buscar |
| Markdown | <kbd>Ctrl</kbd>+<kbd>B</kbd> negrita · <kbd>Ctrl</kbd>+<kbd>I</kbd> cursiva · <kbd>Ctrl</kbd>+<kbd>K</kbd> enlace |
| Excel | <kbd>Ctrl</kbd>+<kbd>B</kbd>/<kbd>I</kbd>/<kbd>U</kbd> formato · <kbd>Ctrl</kbd>+<kbd>F</kbd> buscar |
| PowerPoint | <kbd>F5</kbd> presentar · <kbd>Shift</kbd>+<kbd>F5</kbd> desde la actual · <kbd>B</kbd>/<kbd>W</kbd> negro/blanco · <kbd>Esc</kbd> salir |
| Imágenes | <kbd>←</kbd>/<kbd>→</kbd> anterior/siguiente · <kbd>Esc</kbd> cerrar edición |

## Privacidad por diseño

- **Sin cuentas, sin telemetría, sin analítica.** No hay nada que registrar.
- **Sin red en ejecución.** La CSP bloquea CDNs y recursos externos; los plugins se sirven desde `uvplugin://`.
- **Tus documentos no se suben a ningún sitio.** Se leen y escriben en tu disco mediante el host.
- **Plugins aislados.** No acceden directamente al sistema de archivos: pasan por la API del host y declaran sus capacidades en el manifiesto.
- **Datos transparentes.** Todo vive en `%APPDATA%\VisorUniversal\`; puedes borrarlo o usar `UV_DATA_DIR` para un modo portable.

## Problemas comunes

<details>
<summary><strong>La ventana aparece en blanco</strong></summary>

Falta compilar el shell. Ejecuta `cd ui; npm install; npm run build` y vuelve a lanzar la aplicación.
</details>

<details>
<summary><strong>Un formato no se abre</strong></summary>

El plugin correspondiente no está instalado o está desactivado. Abre **Plugins** (`Ctrl+Shift+P`), actívalo o instala el `.uvplugin`. Si la pestaña sigue abierta, se recarga sola al instalar el plugin.
</details>

<details>
<summary><strong>Windows 10 no muestra la interfaz</strong></summary>

Instala el [runtime de WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). Windows 11 ya lo incluye.
</details>

<details>
<summary><strong>Un plugin no se instala</strong></summary>

Valida el paquete con `cargo run -p uv-pack -- ruta/al/plugin`. El error indica el campo exacto del manifiesto que no cumple el contrato.
</details>

## Estructura del repositorio

```text
visor-universal/
├── crates/
│   ├── plugin-core/        # Manifiesto, registro, instalador ZIP y backend JSON-RPC
│   ├── uv-word/            # Maquetación de Word con WordCraft
│   └── uv-pack/            # CLI para validar y empaquetar .uvplugin
├── src-tauri/              # Host nativo: IPC, protocolo uvplugin://, ventana
├── ui/                     # Shell: pestañas, temas, sesión y cargador de plugins
├── plugins/                # Los 9 plugins oficiales (fuentes y dist)
├── dist-plugins/           # Paquetes .uvplugin listos para instalar
├── assets/
│   ├── logo.svg            # Logotipo vectorial
│   └── screenshots/        # Capturas del README
├── scripts/                # Integración opcional «Abrir con» de Windows
├── test-data/              # Documentos y plugin de ejemplo
└── ARCHITECTURE.md         # Contrato de plugins y arquitectura detallada
```

## Licencia

MIT. Consulta [LICENSE](LICENSE) y los [avisos de terceros](AVISOS.md).

---

<p align="center">
  <strong>¿Te ha servido? Deja una ⭐ en el repositorio.</strong><br>
  <sub>Hecho con Rust, Tauri y WebView2. Sin cookies, sin cuentas, sin nube.</sub>
</p>
