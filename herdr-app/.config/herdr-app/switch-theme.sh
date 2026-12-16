#!/bin/bash

# Herdr desktop app theme switcher
# Usage: ./switch-theme.sh <theme_name>|list|current
#
# Themes are JSON files in ~/.config/herdr-app/themes/. app.theme only fills the
# light or dark slot matching the theme, so appearance is pinned to that side too;
# otherwise a light theme picked while macOS is dark would not show.

HERDR_HOME="$HOME/.config/herdr-app"
THEMES_DIR="$HERDR_HOME/themes"
SETTINGS="$HERDR_HOME/settings.json"
HERDR_APP="$HOME/.local/bin/herdr-app"

list_themes() {
    for theme in "$THEMES_DIR"/*.json; do
        [ -f "$theme" ] || continue
        basename "$theme" .json
    done
}

switch_theme() {
    local theme="$1"
    local theme_file="$THEMES_DIR/${theme}.json"

    if [ ! -f "$theme_file" ]; then
        echo "Error: no Herdr theme '$theme' in $THEMES_DIR"
        return 1
    fi

    python3 -I - "$theme_file" "$SETTINGS" <<'EOF' || return 1
import json, sys
theme_file, settings_file = sys.argv[1], sys.argv[2]
bg = json.load(open(theme_file))["background"].lstrip("#")
r, g, b = (int(bg[i:i + 2], 16) / 255 for i in (0, 2, 4))
appearance = "light" if 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 else "dark"
try:
    settings = json.load(open(settings_file))
except FileNotFoundError:
    settings = {}
settings["appearance"] = appearance
with open(settings_file, "w") as f:
    json.dump(settings, f, indent=2)
    f.write("\n")
EOF

    # Herdr may not be running; the theme applies from settings on next launch
    if [ -x "$HERDR_APP" ]; then
        "$HERDR_APP" do app.theme --name "$theme" >/dev/null 2>&1 || true
    fi
    # Layout tints are hex (theme names can't carry alpha), so re-derive them
    "$HERDR_HOME/herdr-opacity.py" --theme "$theme" || true
    echo "Herdr theme: $theme"
}

case "${1:-}" in
    "" | -h | --help)
        echo "usage: $0 <theme_name>|list|current"
        ;;
    list)
        list_themes
        ;;
    current)
        cat ~/.local/state/theme/current 2>/dev/null
        ;;
    *)
        switch_theme "$1"
        ;;
esac
