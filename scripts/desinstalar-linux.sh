#!/usr/bin/env bash
# Desinstala Visor Universal del usuario actual (lo instalado por instalar-linux.sh).
# Conserva los plugins instalados y la configuración (~/.local/share/VisorUniversal)
# salvo que se pase --purgar.
#
# Uso: scripts/desinstalar-linux.sh [--purgar] [--prefijo DIR]
set -euo pipefail

PREFIX="${PREFIX:-$HOME/.local}"
PURGAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --purgar) PURGAR=1 ;;
    --prefijo) PREFIX="$2"; shift ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done

APP_ID="visor-universal"
APPS_DIR="$PREFIX/share/applications"
ICONS_DIR="$PREFIX/share/icons/hicolor"
MIME_DIR="$PREFIX/share/mime"

# Quitar el lanzador de mimeapps.list si se marcó como predeterminado.
LISTA="${XDG_CONFIG_HOME:-$HOME/.config}/mimeapps.list"
if [ -f "$LISTA" ] && grep -q "$APP_ID.desktop" "$LISTA"; then
  sed -i -e "s/$APP_ID\.desktop;\?//g" -e '/^[^[=]*=$/d' "$LISTA"
fi

rm -f "$PREFIX/bin/$APP_ID" "$APPS_DIR/$APP_ID.desktop" "$MIME_DIR/packages/$APP_ID.xml"
rm -rf "$PREFIX/lib/$APP_ID"
for d in 32x32 128x128 256x256 512x512; do rm -f "$ICONS_DIR/$d/apps/$APP_ID.png"; done
rm -f "$ICONS_DIR/scalable/apps/$APP_ID.svg"

command -v update-mime-database >/dev/null && update-mime-database "$MIME_DIR" >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -f -t "$ICONS_DIR" >/dev/null 2>&1 || true

if [ "$PURGAR" = 1 ]; then
  rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/VisorUniversal"
  echo "Datos y plugins de usuario eliminados."
fi
echo "Visor Universal desinstalado."
