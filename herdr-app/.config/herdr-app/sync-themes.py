#!/usr/bin/env -S python3 -I
"""Build Herdr desktop app themes from the theme registry's Ghostty palettes.

Every name in ~/.config/theme/themes.tsv (e.g. "rose-pine" -> "Rose Pine")
becomes ~/.config/herdr-app/themes/<name>.json, so `theme <name>` resolves the
same palette in Ghostty and Herdr. Themes in that folder that aren't in the
registry (e.g. a hand-made everforest-light.json) are left alone.

Usage: sync-themes.py [--dry-run] [name ...]   (names: only those themes)
"""
import json
import pathlib
import re
import sys

HOME = pathlib.Path.home()
REGISTRY = HOME / ".config/theme/themes.tsv"
GHOSTTY_CUSTOM = HOME / ".config/ghostty/themes"
GHOSTTY_BUILTIN = pathlib.Path("/Applications/Ghostty.app/Contents/Resources/ghostty/themes")
HERDR_THEMES = HOME / ".config/herdr-app/themes"

HEX = r"(#[0-9a-fA-F]{6})"


def ghostty_mapping():
    mapping = {}
    for line in REGISTRY.read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, ghostty = line.split("\t")
        # *.conf is one of our files; anything else is a Ghostty built-in
        mapping[name] = (GHOSTTY_CUSTOM if ghostty.endswith(".conf") else GHOSTTY_BUILTIN) / ghostty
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
    only = {a for a in sys.argv[1:] if not a.startswith("--")}
    HERDR_THEMES.mkdir(parents=True, exist_ok=True)
    failed = 0
    for name, path in sorted(ghostty_mapping().items()):
        if only and name not in only:
            continue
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
