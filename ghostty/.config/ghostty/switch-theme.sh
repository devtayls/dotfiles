#!/bin/bash

# Dynamic script to switch Ghostty themes
# Usage: ./switch-theme.sh <theme_name>
# Example: ./switch-theme.sh "Everforest Dark Hard"

SCRIPT_DIR="$(dirname "$0")"
CONFIG_FILE="$SCRIPT_DIR/theme.conf"
# Absolute path for theme files (Ghostty accepts absolute paths for `theme =`)
THEMES_DIR="$(cd "$SCRIPT_DIR" && pwd)/themes"

REGISTRY="$HOME/.config/theme/themes.tsv"

# Map a theme name to Ghostty's theme via the registry (name<TAB>ghostty).
# *.conf entries are our own files (absolute path); others are Ghostty built-ins.
# Unregistered names pass through, so any Ghostty theme name works directly.
map_theme() {
    local target
    target=$(awk -F'\t' -v n="$1" '!/^#/ && $1 == n { print $2; exit }' "$REGISTRY" 2>/dev/null)
    case "$target" in
        "") echo "$1" ;;
        *.conf) echo "$THEMES_DIR/$target" ;;
        *) echo "$target" ;;
    esac
}

# Function to list available mapped themes
list_themes() {
    echo "Available theme shortcuts (from $REGISTRY):"
    awk -F'\t' '!/^#/ && NF == 2 { printf "  %s -> %s\n", $1, $2 }' "$REGISTRY"
    echo ""
    echo "You can also use any Ghostty theme name directly."
    echo "Run: /Applications/Ghostty.app/Contents/MacOS/ghostty +list-themes"
}

# Function to get current theme
get_current_theme() {
    grep "^theme = " "$CONFIG_FILE" | sed 's/^theme = //'
}

# Function to validate theme exists in Ghostty
validate_theme() {
    local theme_name="$1"
    local ghostty_bin="/Applications/Ghostty.app/Contents/MacOS/ghostty"

    # Absolute path: validate by file existence instead of built-in list
    if [[ "$theme_name" == /* ]]; then
        [ -f "$theme_name" ] && return 0 || return 1
    fi

    # Check if Ghostty binary exists
    if [ ! -x "$ghostty_bin" ]; then
        # Can't validate, assume theme exists (graceful degradation)
        return 0
    fi

    # Get list of available themes and check if our theme exists
    if "$ghostty_bin" +list-themes 2>/dev/null | grep -qF "$theme_name"; then
        return 0
    else
        return 1
    fi
}

# Function to switch theme
switch_theme() {
    local theme_input="$1"
    local theme_name

    # Map the theme name
    theme_name=$(map_theme "$theme_input")

    # Validate theme exists in Ghostty
    if ! validate_theme "$theme_name"; then
        echo "Error: Theme '$theme_name' not found in Ghostty" >&2
        echo "Run: /Applications/Ghostty.app/Contents/MacOS/ghostty +list-themes" >&2
        return 1
    fi

    # Overwrite via redirect, not sed -i: theme.conf is a stow symlink and
    # sed -i would replace it with a regular file
    printf 'theme = %s\n' "$theme_name" > "$CONFIG_FILE" || return 1

    # Force Ghostty to reload config immediately
    if pgrep -q ghostty; then
        killall -USR2 ghostty 2>/dev/null
        echo "Switched to theme: $theme_name (config reloaded)"
    else
        echo "Switched to theme: $theme_name (will apply on next launch)"
    fi
    return 0
}

# Main logic
THEME_NAME="$1"

if [ -z "$THEME_NAME" ]; then
    echo "Current theme: $(get_current_theme)"
    echo ""
    list_themes
    echo ""
    echo "Usage: $0 <theme_name>"
elif [ "$THEME_NAME" = "list" ]; then
    list_themes
elif [ "$THEME_NAME" = "current" ]; then
    echo "$(get_current_theme)"
else
    switch_theme "$THEME_NAME"
fi
