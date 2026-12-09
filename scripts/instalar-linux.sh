#!/usr/bin/env bash
# Instala Visor Universal para el usuario actual en Linux (sin sudo).
#
#   ~/.local/lib/visor-universal/visor-universal          ejecutable
#   ~/.local/lib/visor-universal/bundled-plugins/*.uvplugin  plugins oficiales
#   ~/.local/bin/visor-universal                          enlace para la terminal
#   ~/.local/share/applications/visor-universal.desktop   lanzador + «Abrir con»
#   ~/.local/share/icons/hicolor/*/apps/visor-universal.* iconos
#   ~/.local/share/mime/packages/visor-universal.xml      tipo MIME de .uvplugin
#
# Igual que registrar-abrir-con.ps1 en Windows: añade Visor Universal a «Abrir con»
# para cada formato soportado, pero NO cambia la aplicación predeterminada de ninguno
# (salvo que se pida con --predeterminado).
#
# Uso: scripts/instalar-linux.sh [--sin-compilar] [--predeterminado] [--prefijo DIR]
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PREFIX="${PREFIX:-$HOME/.local}"
COMPILAR=1
PREDETERMINADO=0

while [ $# -gt 0 ]; do
  case "$1" in
    --sin-compilar) COMPILAR=0 ;;
    --predeterminado) PREDETERMINADO=1 ;;
    --prefijo) PREFIX="$2"; shift ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done

APP_ID="visor-universal"
LIB_DIR="$PREFIX/lib/$APP_ID"
BIN_LINK="$PREFIX/bin/$APP_ID"
APPS_DIR="$PREFIX/share/applications"
ICONS_DIR="$PREFIX/share/icons/hicolor"
MIME_DIR="$PREFIX/share/mime"
DESKTOP="$APPS_DIR/$APP_ID.desktop"

info() { printf '\033[1;34m»\033[0m %s\n' "$*"; }
fallo() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# --- Requisitos de ejecución -------------------------------------------------
if [ "$( (ldconfig -p 2>/dev/null || /sbin/ldconfig -p 2>/dev/null) | grep -c 'libwebkit2gtk-4\.1\.so')" = 0 ]; then
  fallo "Falta WebKitGTK 4.1. Instálalo con: sudo apt install libwebkit2gtk-4.1-0 (Debian/Ubuntu) o sudo dnf install webkit2gtk4.1 (Fedora)."
fi
if [ "$( (ldconfig -p 2>/dev/null || /sbin/ldconfig -p 2>/dev/null) | grep -c 'libpoppler-glib\.so')" = 0 ]; then
  fallo "Falta Poppler (motor de PDF, el mismo de Okular). Instálalo con: sudo apt install libpoppler-glib8t64 (Debian/Ubuntu) o sudo dnf install poppler-glib (Fedora)."
fi

# --- Compilación -------------------------------------------------------------
BIN="$REPO/target/release/$APP_ID"
if [ "$COMPILAR" = 1 ]; then
  command -v cargo >/dev/null || fallo "Falta Rust (cargo). Instálalo desde https://rustup.rs o usa --sin-compilar con un binario ya compilado."
  if ! pkg-config --exists webkit2gtk-4.1 poppler-glib 2>/dev/null; then
    fallo "Para compilar faltan las cabeceras: sudo apt install libwebkit2gtk-4.1-dev libpoppler-glib-dev build-essential libssl-dev librsvg2-dev"
  fi
  info "Compilando (release)…"
  (cd "$REPO" && cargo build --release -p visor-universal)
fi
[ -x "$BIN" ] || fallo "No existe $BIN. Compila con 'cargo build --release' o quita --sin-compilar."

# --- Ejecutable y plugins ------------------------------------------------------
info "Instalando en $LIB_DIR"
mkdir -p "$LIB_DIR/bundled-plugins" "$(dirname "$BIN_LINK")"
install -m 755 "$BIN" "$LIB_DIR/$APP_ID.nuevo"
mv -f "$LIB_DIR/$APP_ID.nuevo" "$LIB_DIR/$APP_ID"
find "$LIB_DIR/bundled-plugins" -maxdepth 1 -name '*.uvplugin' -delete
cp "$REPO"/dist-plugins/*.uvplugin "$LIB_DIR/bundled-plugins/"
ln -sfn "$LIB_DIR/$APP_ID" "$BIN_LINK"

# --- Iconos ------------------------------------------------------------------
info "Instalando iconos"
for par in "32x32:32x32.png" "128x128:128x128.png" "256x256:128x128@2x.png" "512x512:icon.png"; do
  tam="${par%%:*}"; src="${par#*:}"
  install -Dm644 "$REPO/src-tauri/icons/$src" "$ICONS_DIR/$tam/apps/$APP_ID.png"
done
install -Dm644 "$REPO/assets/logo.svg" "$ICONS_DIR/scalable/apps/$APP_ID.svg"

# --- Tipos MIME soportados (leídos de los manifiestos de los plugins) ---------
MIMES="$(
  for f in "$REPO"/plugins/*/manifest.json; do
    tr -d '\n' < "$f" | grep -o '"mimeTypes"[^]]*' | grep -o '"[a-z0-9.+-]*/[a-zA-Z0-9.+-]*"' | tr -d '"'
  done
  # Alias habituales en freedesktop shared-mime-info para los mismos formatos.
  printf '%s\n' application/x-yaml text/x-markdown text/x-log text/x-csrc text/x-chdr \
    text/x-c++src text/x-c++hdr text/x-java text/x-go text/x-rust text/x-sql text/x-php \
    application/x-shellscript text/x-csharp application/javascript \
    image/vnd.microsoft.icon application/x-fictionbook application/x-cbz \
    application/vnd.openxmlformats-officedocument.presentationml.template application/x-visor-uvplugin
)"
MIME_LIST="$(printf '%s\n' "$MIMES" | grep -v '^$' | sort -u | tr '\n' ';')"

# --- MIME propio para los paquetes .uvplugin -----------------------------------
mkdir -p "$MIME_DIR/packages"
cat > "$MIME_DIR/packages/$APP_ID.xml" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-visor-uvplugin">
    <comment>Plugin de Visor Universal</comment>
    <sub-class-of type="application/zip"/>
    <glob pattern="*.uvplugin" weight="80"/>
    <icon name="visor-universal"/>
  </mime-type>
</mime-info>
XML

# --- Lanzador ----------------------------------------------------------------
info "Creando lanzador $DESKTOP"
mkdir -p "$APPS_DIR"
cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Version=1.5
Name=Visor Universal
GenericName=Visor de documentos
Comment=PDF, Word, Excel, PowerPoint, eBooks, Markdown, código e imágenes sin Office ni Adobe
Exec="$LIB_DIR/$APP_ID" %F
TryExec=$LIB_DIR/$APP_ID
Icon=$APP_ID
Terminal=false
StartupNotify=true
StartupWMClass=$APP_ID
Categories=Office;Viewer;
Keywords=pdf;word;excel;powerpoint;epub;markdown;visor;documentos;
MimeType=$MIME_LIST
Actions=nueva-ventana;

[Desktop Action nueva-ventana]
Name=Nueva ventana
Exec="$LIB_DIR/$APP_ID" --new-window
EOF
chmod 644 "$DESKTOP"
command -v desktop-file-validate >/dev/null && desktop-file-validate "$DESKTOP" || true

# --- Refrescar cachés del escritorio -------------------------------------------
command -v update-mime-database >/dev/null && update-mime-database "$MIME_DIR" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -f -t "$ICONS_DIR" >/dev/null 2>&1 || true

if [ "$PREDETERMINADO" = 1 ]; then
  info "Asignando Visor Universal como aplicación predeterminada de sus formatos"
  # shellcheck disable=SC2086
  xdg-mime default "$APP_ID.desktop" $(printf '%s' "$MIME_LIST" | tr ';' ' ')
fi

case ":$PATH:" in
  *":$(dirname "$BIN_LINK"):"*) ;;
  *) info "Aviso: $(dirname "$BIN_LINK") no está en tu PATH; añádelo para lanzar 'visor-universal' desde la terminal." ;;
esac

# Compartir con el móvil (plugin visor-share): el PC sirve en el puerto TCP 47821.
if command -v systemctl >/dev/null && systemctl is-active --quiet ufw 2>/dev/null; then
  info "ufw está activo: para emparejar el móvil abre el puerto en tu red local, p. ej.:"
  info "  sudo ufw allow from 192.168.0.0/16 to any port 47821 proto tcp comment 'Visor Universal'"
fi

printf '\033[1;32m✓\033[0m Visor Universal instalado. Búscalo en el menú de aplicaciones o ejecuta: %s [archivo…]\n' "$APP_ID"
