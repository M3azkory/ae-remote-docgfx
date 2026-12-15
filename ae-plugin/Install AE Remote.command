#!/bin/bash
# Installs the AE Remote panel for After Effects (macOS).
# Double-click this file. Then restart After Effects and open
# Window > Extensions > AE Remote.

set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/com.korydorfx.aeremote"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.korydorfx.aeremote"

echo "Installing AE Remote…"
mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
cp -R "$SRC" "$DEST"

# Allow unsigned panels (needed for your own extensions)
for v in 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo ""
echo "Done. Installed to:"
echo "  $DEST"
echo ""
echo "Now restart After Effects and open: Window > Extensions > AE Remote"
read -n 1 -s -r -p "Press any key to close…"
