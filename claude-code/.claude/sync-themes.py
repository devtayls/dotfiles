#!/usr/bin/env -S python3 -I
"""Build Claude Code custom themes from the Herdr app themes.

Every ~/.config/herdr-app/themes/<name>.json (itself built from the theme
registry's Ghostty palettes by herdr-app's sync-themes.py) becomes
~/.claude/themes/<name>.json, so `/theme` lists the same names as `theme list`.
Run herdr-sync first after adding a theme to the registry.

Usage: sync-themes.py [--dry-run] [name ...]   (names: only those themes)
"""
import json
import pathlib
import sys

HOME = pathlib.Path.home()
HERDR_THEMES = HOME / ".config/herdr-app/themes"
CLAUDE_THEMES = HOME / ".claude/themes"


def rgb(hex_):
    h = hex_.lstrip("#")
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


def mix(a, b, t):
    """Blend hex a toward hex b by t (0 = a, 1 = b)."""
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(rgb(a), rgb(b)))


def is_light(hex_):
    r, g, b = (c / 255 for c in rgb(hex_))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5


def chroma(hex_):
    c = rgb(hex_)
    return (max(c) - min(c)) / 255


def title(name):
    return " ".join(w.capitalize() for w in name.split("-"))


def convert(name, h):
    bg, fg, a = h["background"], h["foreground"], h["ansi"]
    red, green, yellow, blue, magenta, cyan = a[1:7]
    cursor = h.get("cursor", fg)
    # Many palettes set the cursor to the foreground; only treat it as the
    # theme's signature accent when it actually carries color.
    accent = cursor if chroma(cursor) > 0.25 else magenta
    subtle = mix(fg, bg, 0.7)

    def shimmer(c):
        return mix(c, fg, 0.4)

    o = {
        "claude": accent,
        "claudeShimmer": shimmer(accent),
        "text": fg,
        "inverseText": bg,
        "inactive": mix(fg, bg, 0.45),
        "inactiveShimmer": shimmer(mix(fg, bg, 0.45)),
        "subtle": subtle,
        "suggestion": blue,
        "permission": blue,
        "permissionShimmer": shimmer(blue),
        "remember": magenta,
        "success": green,
        "error": red,
        "warning": yellow,
        "warningShimmer": shimmer(yellow),
        "merged": magenta,
        "promptBorder": subtle,
        "promptBorderShimmer": shimmer(subtle),
        "planMode": cyan,
        "autoAccept": magenta,
        "bashBorder": magenta,
        "ide": blue,
        "fastMode": yellow,
        "fastModeShimmer": shimmer(yellow),
        "diffAdded": mix(green, bg, 0.75),
        "diffRemoved": mix(red, bg, 0.75),
        "diffAddedDimmed": mix(green, bg, 0.88),
        "diffRemovedDimmed": mix(red, bg, 0.88),
        "diffAddedWord": mix(green, bg, 0.5),
        "diffRemovedWord": mix(red, bg, 0.5),
        "userMessageBackground": mix(fg, bg, 0.92),
        "userMessageBackgroundHover": mix(fg, bg, 0.86),
        "bashMessageBackgroundColor": mix(magenta, bg, 0.9),
        "memoryBackgroundColor": mix(cyan, bg, 0.9),
        "selectionBg": h.get("selection", mix(fg, bg, 0.75)),
        "composerSidebarBackground": mix(fg, bg, 0.95),
        "rate_limit_fill": accent,
        "rate_limit_empty": subtle,
        "briefLabelYou": blue,
        "briefLabelClaude": accent,
        "red_FOR_SUBAGENTS_ONLY": red,
        "green_FOR_SUBAGENTS_ONLY": green,
        "yellow_FOR_SUBAGENTS_ONLY": yellow,
        "blue_FOR_SUBAGENTS_ONLY": blue,
        "purple_FOR_SUBAGENTS_ONLY": magenta,
        "cyan_FOR_SUBAGENTS_ONLY": cyan,
        "orange_FOR_SUBAGENTS_ONLY": mix(red, yellow, 0.5),
        "pink_FOR_SUBAGENTS_ONLY": mix(red, magenta, 0.5),
    }
    return {
        "name": title(name),
        "base": "light" if is_light(bg) else "dark",
        "overrides": o,
    }


def main():
    dry_run = "--dry-run" in sys.argv
    only = {a for a in sys.argv[1:] if not a.startswith("--")}
    if not dry_run:
        CLAUDE_THEMES.mkdir(parents=True, exist_ok=True)
    failed = 0
    for path in sorted(HERDR_THEMES.glob("*.json")):
        name = path.stem
        if only and name not in only:
            continue
        try:
            theme = convert(name, json.loads(path.read_text()))
        except (KeyError, IndexError, ValueError) as e:
            print(f"skip {name}: {e}")
            failed += 1
            continue
        if not dry_run:
            (CLAUDE_THEMES / f"{name}.json").write_text(json.dumps(theme, indent=2) + "\n")
        print(f"{name} ({theme['base']}) accent {theme['overrides']['claude']}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
