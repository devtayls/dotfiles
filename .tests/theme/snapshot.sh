#!/bin/bash
# Snapshot test for the theme system.
#
# Copies the dotfiles working tree into a throwaway $HOME, stows it, stubs every
# command that would reach a live app (tmux, ghostty signals, herdr-app, nvim
# remote), then switches through every known theme name via both entry points:
# the `theme` CLI and Neovim's ColorScheme autocmd. Everything each switch
# changes is recorded and compared against snapshot.txt.
#
# Usage: snapshot.sh            compare against snapshot.txt (exit 1 on diff)
#        snapshot.sh --update   rewrite snapshot.txt
#
# Ghostty's built-in palettes are read from /Applications/Ghostty.app, so a
# Ghostty update can legitimately change the build section.

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
DOTFILES="$(cd "$HERE/../.." && pwd)"
GOLDEN="$HERE/snapshot.txt"
REAL_NVIM="$(command -v nvim)"
REAL_LAZY="$HOME/.local/share/nvim/lazy"
# The real binary, not mise's shim: in the sandbox $HOME mise hasn't trusted any config
MATUGEN="$(mise which matugen)"
export MATUGEN

# Short path: the fake nvim socket must fit macOS's 104-byte sun_path limit
SANDBOX="$(mktemp -d /tmp/theme-snap.XXXXXX)"
trap 'rm -rf "$SANDBOX"' EXIT

export HOME="$SANDBOX/home"
export TMPDIR="$SANDBOX/tmp"
export XDG_STATE_HOME="$HOME/.local/state"
export CALLS="$SANDBOX/calls.log"
unset XDG_CONFIG_HOME XDG_DATA_HOME TMUX
mkdir -p "$HOME" "$TMPDIR" "$SANDBOX/bin" "$SANDBOX/rtp/colors"
: > "$CALLS"

# Lives at ~/dotfiles like the real one: several scripts hardcode that path
rsync -a --exclude .git --exclude gitleaks-reports "$DOTFILES/" "$HOME/dotfiles/"
stow -d "$HOME/dotfiles" -t "$HOME" --no-folding dots tmux ghostty herdr-app claude-code neovim

# --- stubs: log the call, succeed, touch nothing real ---------------------------
stub() {
    cat > "$1" <<EOF
#!/bin/bash
echo "$(basename "$1") \$*" >> "\$CALLS"
exit 0
EOF
    chmod +x "$1"
}
for cmd in tmux killall pgrep; do stub "$SANDBOX/bin/$cmd"; done
mkdir -p "$HOME/.local/bin"
stub "$HOME/.local/bin/herdr-app"
cat > "$SANDBOX/bin/nvim" <<EOF
#!/bin/bash
if [ "\${1:-}" = "--server" ]; then echo "nvim \$*" >> "\$CALLS"; exit 0; fi
exec "$REAL_NVIM" "\$@"
EOF
chmod +x "$SANDBOX/bin/nvim"
export PATH="$SANDBOX/bin:$PATH"

# A fake running Neovim, so `theme` exercises its remote-send nudge
mkdir -p "$TMPDIR/nvim.$USER/x"
python3 -I -c 'import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])' \
    "$TMPDIR/nvim.$USER/x/nvim.1.0"

normalize() { sed -e "s#/private$SANDBOX#<SANDBOX>#g" -e "s#$SANDBOX#<SANDBOX>#g"; }

# --- build chain ----------------------------------------------------------------
# A synthetic 64x64 "album cover" (four colour blocks), made here so no artwork
# lives in the repo; deterministic, so matugen's output is too.
fixture_cover() {
    python3 -I - "$1" <<'EOF'
import struct, sys, zlib
W = H = 64
blocks = [(0x1f, 0x4e, 0x5f), (0xe0, 0x7a, 0x3a), (0xf2, 0xe6, 0xc9), (0x22, 0x2a, 0x44)]
rows = b"".join(b"\0" + b"".join(bytes(blocks[(y >= H // 2) * 2 + (x >= W // 2)]) for x in range(W)) for y in range(H))
chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
open(sys.argv[1], "wb").write(png)
EOF
}

build() {
    echo "== build: herdr-app/sync-themes.py"
    "$HOME/.config/herdr-app/sync-themes.py" || echo "exit $?"
    echo "== build: claude-code/sync-themes.py"
    "$HOME/.claude/sync-themes.py" || echo "exit $?"
    echo "== build: spotify-theme (fixture cover)"
    fixture_cover "$SANDBOX/cover.png"
    "$HOME/.local/bin/spotify-theme" --no-apply "$SANDBOX/cover.png" || echo "exit $?"
    echo "== generated palettes (sha256/12)"
    for f in "$HOME"/.config/herdr-app/themes/*.json "$HOME"/.claude/themes/*.json; do
        printf '%s %s\n' "$(shasum -a 256 "$f" | cut -c1-12)" "${f#"$HOME"/}"
    done
}

# Every name any part of the system knows about, plus an unknown one
theme_names() {
    python3 -I - "$HOME" <<'EOF'
import pathlib, re, sys
home = pathlib.Path(sys.argv[1])
names = {"does-not-exist"}
for line in (home / ".config/theme/themes.tsv").read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        names.add(line.split("\t")[0])
names.update(p.stem for p in (home / ".config/tmux/themes").glob("*.conf") if not p.stem.startswith("_"))
names.update(p.stem for p in (home / ".config/herdr-app/themes").glob("*.json"))
names.update(p.stem for p in (home / ".claude/themes").glob("*.json"))
print("\n".join(sorted(names)))
EOF
}

# For each known name: which tools have nothing for it. Empty output = all agree.
coverage() {
    python3 -I - "$HOME" "$1" "$2" <<'EOF'
import pathlib, sys
home, names, available = pathlib.Path(sys.argv[1]), sys.argv[2].split(), set(sys.argv[3].split())
registry = {}
for line in (home / ".config/theme/themes.tsv").read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, ghostty = line.split("\t")
        registry[name] = ghostty
builtin = pathlib.Path("/Applications/Ghostty.app/Contents/Resources/ghostty/themes")
for name in names:
    g = registry.get(name)
    missing = [tool for tool, ok in (
        ("registry", g is not None),
        ("ghostty", g is not None and ((home / ".config/ghostty/themes" if g.endswith(".conf") else builtin) / g).exists()),
        ("tmux", (home / f".config/tmux/themes/{name}.conf").exists()),
        ("nvim", name in available),
        ("herdr", (home / f".config/herdr-app/themes/{name}.json").exists()),
        ("claude", (home / f".claude/themes/{name}.json").exists()),
    ) if not ok]
    if missing:
        print(f"{name}: missing {' '.join(missing)}")
EOF
}

# --- what one switch left behind -------------------------------------------------
record() {
    echo "  state:   $(cat "$XDG_STATE_HOME/theme/current" 2>/dev/null || echo '(none)')"
    echo "  ghostty: $(cat "$HOME/.config/ghostty/theme.conf" 2>/dev/null || echo '(none)')"
    python3 -I - "$HOME" <<'EOF'
import json, pathlib, re, sys
home = pathlib.Path(sys.argv[1])
s = json.loads((home / ".config/herdr-app/settings.json").read_text())
print(f"  herdr:   appearance={s.get('appearance')}")
layout = (home / ".config/herdr-app/layouts/taylor.json").read_text()
tints = sorted({m.lower() for m in re.findall(r'"#([0-9a-fA-F]{6})[0-9a-fA-F]{2}"', layout)})
print(f"  herdr-layout-tints: {' '.join(tints)}")
m = re.search(r'^  "theme":\s*"([^"]*)"', (home / ".claude/settings.json").read_text(), re.M)
print(f"  claude:  {m[1] if m else '(none)'}")
EOF
    sed 's/^/  call:    /' "$CALLS"
    : > "$CALLS"
}

# Colorschemes the real Neovim can load: installed plugins plus the config's own
# colors/. Read from disk so the real config (and lazy.nvim) never starts.
real_colorschemes() {
    for f in "$REAL_LAZY"/*/colors/* "$DOTFILES"/neovim/.config/nvim/colors/*; do
        [ -f "$f" ] || continue
        f="${f##*/}"
        echo "${f%.*}"
    done | sort -u
}

# Neovim with only the theme module loaded and a stand-in for each colorscheme
# the real Neovim has (so missing ones fail like they would for real);
# vim.system is made synchronous so the fan-out finishes before we look.
nvim_colorscheme() {
    local name="$1"
    "$REAL_NVIM" --headless --clean \
        -c "set rtp^=$HOME/.config/nvim" -c "set rtp^=$SANDBOX/rtp" \
        -c "lua local o = vim.system; vim.system = function(c, opts, cb) local r = o(c, opts):wait(); if cb then cb(r) end; return r end" \
        -c "lua require('themes').init()" \
        -c "lua io.open(os.getenv('CALLS'), 'w'):close()" \
        -c "colorscheme $name" \
        -c "sleep 10m" -c "qa!" 2>&1 | awk '{ print "  nvim:    " $0 }'
}

# What Neovim does on its own at startup (applying the persisted theme)
nvim_startup() {
    "$REAL_NVIM" --headless --clean \
        -c "set rtp^=$HOME/.config/nvim" -c "set rtp^=$SANDBOX/rtp" \
        -c "lua local o = vim.system; vim.system = function(c, opts, cb) local r = o(c, opts):wait(); if cb then cb(r) end; return r end" \
        -c "lua require('themes').init()" \
        -c "sleep 10m" -c "qa!" 2>&1 | awk '{ print "  nvim:    " $0 }'
}

run() {
    build
    local names
    names="$(theme_names)"
    local available
    available="$(real_colorschemes)"
    while read -r name; do
        printf 'let g:colors_name = "%s"\n' "$name" > "$SANDBOX/rtp/colors/$name.vim"
    done <<< "$available"

    # Fixed starting point so the first recorded step doesn't depend on the working tree
    "$HOME/.local/bin/theme" everforest > /dev/null
    : > "$CALLS"

    echo
    echo "== theme names"
    echo "$names"
    echo
    echo "== theme coverage (gaps only)"
    coverage "$names" "$available"
    echo
    echo "== theme list"
    "$HOME/.local/bin/theme" list
    echo
    echo "== theme colors ember"
    "$HOME/.local/bin/theme" colors ember

    while read -r name; do
        echo
        echo "== theme $name"
        "$HOME/.local/bin/theme" "$name" 2>&1 | sed 's/^/  out:     /' || true
        record
    done <<< "$names"

    "$HOME/.local/bin/theme" ember > /dev/null
    : > "$CALLS"
    echo
    echo "== nvim startup (state: ember)"
    nvim_startup
    record

    while read -r name; do
        echo
        echo "== nvim :colorscheme $name"
        nvim_colorscheme "$name"
        record
    done <<< "$names"

    # A built-in colorscheme outside the registry: should change only Neovim
    echo
    echo "== nvim :colorscheme habamax (not registered)"
    nvim_colorscheme habamax
    record
}

ACTUAL="$SANDBOX/actual.txt"
# Subshell, not `if ! run`: errexit is ignored inside an if condition
set +e
( set -e; run ) 2>&1 | normalize > "$ACTUAL"
status=${PIPESTATUS[0]}
set -e
if [ "$status" -ne 0 ]; then
    tail -20 "$ACTUAL" >&2
    echo "theme snapshot: harness failed (see above)" >&2
    exit 2
fi

if [ "${1:-}" = "--update" ]; then
    cp "$ACTUAL" "$GOLDEN"
    echo "updated $GOLDEN ($(grep -c '^== ' "$GOLDEN") sections)"
elif [ ! -f "$GOLDEN" ]; then
    echo "no snapshot yet; run with --update" >&2
    exit 1
elif diff -u "$GOLDEN" "$ACTUAL"; then
    echo "theme snapshot: no changes"
else
    echo "theme snapshot: CHANGED (rerun with --update if intended)" >&2
    exit 1
fi
