#!/usr/bin/env -S python3 -I
"""Build Herdr desktop app themes from the Ghostty theme switcher.

Every name that ghostty/switch-theme.sh maps (e.g. "rose-pine" -> "Rose Pine")
becomes ~/.config/herdr-app/themes/<name>.json, so `theme <name>` resolves the
same palette in Ghostty and Herdr. Themes in that folder that Ghostty doesn't
map (e.g. a hand-made everforest-light.json) are left alone.

Usage: sync-themes.py [--dry-run]
"""
import json
import pathlib
import re
import sys

HOME = pathlib.Path.home()
GHOSTTY_SWITCHER = HOME / "dotfiles/ghostty/.config/ghostty/switch-theme.sh"
GHOSTTY_CUSTOM = GHOSTTY_SWITCHER.parent / "themes"
GHOSTTY_BUILTIN = pathlib.Path("/Applications/Ghostty.app/Contents/Resources/ghostty/themes")
HERDR_THEMES = HOME / ".config/herdr-app/themes"

# Matches map_theme cases like:  "evergarden"|"evergarden-spring") echo "Everforest Dark Hard" ;;
CASE = re.compile(r'^\s*((?:"[^"]+"\|?)+)\)\s*echo\s+"([^"]+)"')
HEX = r"(#[0-9a-fA-F]{6})"


def ghostty_mapping():
    mapping = {}
    for line in GHOSTTY_SWITCHER.read_text().splitlines():
        if m := CASE.match(line):
            target = m[2].replace("$THEMES_DIR", str(GHOSTTY_CUSTOM))
            path = pathlib.Path(target) if target.startswith("/") else GHOSTTY_BUILTIN / target
            for name in re.findall(r'"([^"]+)"', m[1]):
                mapping[name] = path
    return mapping


def convert(path):
    kv, palette = {}, {}
    for line in path.read_text().splitlines():
        if m := re.match(rf"^\s*palette\s*=\s*(\d+)\s*=\s*{HEX}", line):
            palette[int(m[1])] = m[2].lower()
        elif m := re.match(rf"^\s*([\w-]+)\s*=\s*{HEX}", line):
            kv[m[1]] = m[2].lower()
    theme = {
        "background": kv["background"],
        "foreground": kv["foreground"],
        "selection": kv.get("selection-background", palette[8]),
    }
    if "cursor-color" in kv:
        theme["cursor"] = kv["cursor-color"]
    theme["ansi"] = [palette[i] for i in range(16)]
    return theme


def main():
    dry_run = "--dry-run" in sys.argv
    HERDR_THEMES.mkdir(parents=True, exist_ok=True)
    failed = 0
    for name, path in sorted(ghostty_mapping().items()):
        if not path.exists():
            print(f"skip {name}: {path} not found")
            continue
        try:
            theme = convert(path)
        except (KeyError, IndexError) as e:
            print(f"skip {name}: {path.name} is missing {e}")
            failed += 1
            continue
        if not dry_run:
            (HERDR_THEMES / f"{name}.json").write_text(json.dumps(theme, indent=2) + "\n")
        print(f"{name} <- {path.name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
