#!/usr/bin/env -S python3 -I
"""Tint the Herdr layout's translucent backgrounds with the current theme.

Theme color names can't carry alpha in Herdr, so every 8-digit hex background
in the layout is rewritten to <theme background><alpha>. Backgrounds with alpha
00 stay fully clear (the ones behind terminals); the rest get the new opacity.

Usage: herdr-opacity.py [PERCENT] [--panes PERCENT] [--theme NAME] [--layout NAME]
  PERCENT  cards (sidebar, tabs, bars), 0-100; omit to keep the current opacity
  --panes  pane frames, 0-100; defaults to keeping the current pane opacity
  --theme  defaults to ~/.local/state/theme/current
  --layout defaults to taylor
"""
import argparse
import json
import pathlib
import re

HERDR = pathlib.Path.home() / ".config/herdr-app"
STATE = pathlib.Path.home() / ".local/state/theme/current"
HEX8 = re.compile(r"^#[0-9a-fA-F]{8}$")

ap = argparse.ArgumentParser()
ap.add_argument("percent", nargs="?", type=int)
ap.add_argument("--panes", type=int)
ap.add_argument("--theme")
ap.add_argument("--layout", default="taylor")
args = ap.parse_args()

theme = args.theme or STATE.read_text().strip()
rgb = json.loads((HERDR / f"themes/{theme}.json").read_text())["background"].lstrip("#").lower()
layout_path = HERDR / f"layouts/{args.layout}.json"
layout = json.loads(layout_path.read_text())

def to_alpha(percent):
    return None if percent is None else f"{round(max(0, min(100, percent)) * 2.55):02x}"


card_alpha, pane_alpha = to_alpha(args.percent), to_alpha(args.panes)


def retint(value, alpha):
    if not (isinstance(value, str) and HEX8.match(value)):
        return value
    old_alpha = value[7:].lower()
    # 01, not 00, on the root: a fully clear root seems to turn window translucency off
    if old_alpha in ("00", "01"):
        return f"#{rgb}{old_alpha}"
    return f"#{rgb}{alpha or old_alpha}"


def walk(node, in_pane=False):
    if isinstance(node, dict):
        for k, v in node.items():
            if k == "background" or (k in ("chrome", "canvas", "surface") and node is layout.get("colors")):
                node[k] = retint(v, pane_alpha if in_pane else card_alpha)
            else:
                walk(v, k == "pane")
    elif isinstance(node, list):
        for x in node:
            walk(x, in_pane)


walk(layout)
# Pane frames carry the tint; a terminal backdrop would stack on top (heavier panes)
layout["terminal_opacity"] = 0
layout_path.write_text(json.dumps(layout, indent=2) + "\n")
print(f"{args.layout}: #{rgb} cards={args.percent} panes={args.panes} (None = unchanged)")
