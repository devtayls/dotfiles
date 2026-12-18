#!/bin/bash

# Claude Code theme switcher
# Usage: ./switch-theme.sh <theme_name>|list|current
#
# Themes are ~/.claude/themes/<name>.json (built by sync-themes.py). Selecting
# one sets "theme": "custom:<name>" in ~/.claude/settings.json, which running
# sessions pick up live.

THEMES_DIR="$HOME/.claude/themes"
SETTINGS="$HOME/.claude/settings.json"

list_themes() {
    for theme in "$THEMES_DIR"/*.json; do
        [ -f "$theme" ] || continue
        basename "$theme" .json
    done
}

switch_theme() {
    local theme="$1"

    if [ ! -f "$THEMES_DIR/${theme}.json" ]; then
        echo "Error: no Claude Code theme '$theme' in $THEMES_DIR (run: task claude-themes)"
        return 1
    fi

    python3 -I - "$SETTINGS" "custom:$theme" <<'EOF' || return 1
import json, os, re, sys, tempfile
path, value = os.path.realpath(sys.argv[1]), sys.argv[2]
text = open(path).read()
# Replace only the top-level "theme" line so the rest of the file keeps its
# formatting; fall back to a full rewrite when the key isn't there yet.
line = re.compile(r'^(  "theme":\s*)"[^"]*"', re.M)
if line.search(text):
    text = line.sub(lambda m: m[1] + json.dumps(value), text, count=1)
else:
    settings = json.loads(text)
    settings["theme"] = value
    text = json.dumps(settings, indent=2) + "\n"
# settings.json is a stow symlink: write the real file via temp + rename so
# the link survives and a running session never reads a partial file.
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
with os.fdopen(fd, "w") as f:
    f.write(text)
os.chmod(tmp, os.stat(path).st_mode)
os.replace(tmp, path)
EOF
    echo "Claude Code theme: $theme"
}

case "${1:-}" in
    "" | -h | --help)
        echo "usage: $0 <theme_name>|list|current"
        ;;
    list)
        list_themes
        ;;
    current)
        grep -o '"theme": *"[^"]*"' "$SETTINGS" | sed 's/.*"custom:\{0,1\}\([^"]*\)"$/\1/'
        ;;
    *)
        switch_theme "$1"
        ;;
esac
