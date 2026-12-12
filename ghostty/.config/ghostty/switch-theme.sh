#!/bin/bash

# Dynamic script to switch Ghostty themes
# Usage: ./switch-theme.sh <theme_name>
# Example: ./switch-theme.sh "Everforest Dark Hard"

SCRIPT_DIR="$(dirname "$0")"
CONFIG_FILE="$SCRIPT_DIR/theme.conf"
# Absolute path for theme files (Ghostty accepts absolute paths for `theme =`)
THEMES_DIR="$(cd "$SCRIPT_DIR" && pwd)/themes"

# Function to map Neovim-friendly names to Ghostty theme names
# Built-in themes return a name; custom themes return an absolute file path.
map_theme() {
    case "$1" in
        "ember") echo "$THEMES_DIR/ember.conf" ;;
        "ember-soft") echo "$THEMES_DIR/ember-soft.conf" ;;
        "ember-light") echo "$THEMES_DIR/ember-light.conf" ;;
        "everforest") echo "Everforest Dark Hard" ;;
        "everforest-dark-hard") echo "Everforest Dark Hard" ;;
        "everforest-dark-medium") echo "Everforest Dark Med" ;;
        "everforest-dark-soft") echo "Everforest Dark Soft" ;;
        "everforest-light-hard") echo "Everforest Light Hard" ;;
        "everforest-light-medium") echo "Everforest Light Med" ;;
        "everforest-light-soft") echo "Everforest Light Soft" ;;
        "nightfox") echo "Nightfox" ;;
        "dayfox") echo "Dayfox" ;;
        "dawnfox") echo "Dawnfox" ;;
        "duskfox") echo "Duskfox" ;;
        "nordfox") echo "Nordfox" ;;
        "terafox") echo "Terafox" ;;
        "carbonfox") echo "Carbonfox" ;;
        "evergarden"|"evergarden-spring") echo "Everforest Dark Hard" ;;  # Ghostty doesn't have evergarden
        "catppuccin-mocha") echo "Catppuccin Mocha" ;;
        "catppuccin-macchiato") echo "Catppuccin Macchiato" ;;
        "catppuccin-frappe") echo "Catppuccin Frappe" ;;
        "catppuccin-latte") echo "Catppuccin Latte" ;;
        "tokyonight") echo "TokyoNight" ;;
        "tokyonight-storm") echo "TokyoNight Storm" ;;
        "tokyonight-day") echo "TokyoNight Day" ;;
        "gruvbox-dark") echo "Gruvbox Dark" ;;
        "gruvbox-light") echo "Gruvbox Light" ;;
        "nord") echo "Nord" ;;
        "rose-pine") echo "Rose Pine" ;;
        "rose-pine-dawn") echo "Rose Pine Dawn" ;;
        "rose-pine-moon") echo "Rose Pine Moon" ;;
        "dracula") echo "Dracula" ;;
        "kanagawa") echo "Kanagawa Wave" ;;
        "miasma") echo "Miasma" ;;
        "sonokai") echo "Sonokai" ;;
        *) echo "$1" ;;  # Return as-is if no mapping found
    esac
}

# Function to list available mapped themes
list_themes() {
    echo "Available theme shortcuts:"
    echo "  ember -> $THEMES_DIR/ember.conf (custom)"
    echo "  ember-soft -> $THEMES_DIR/ember-soft.conf (custom)"
    echo "  ember-light -> $THEMES_DIR/ember-light.conf (custom)"
    echo "  everforest -> Everforest Dark Hard"
    echo "  everforest-dark-hard -> Everforest Dark Hard"
    echo "  everforest-dark-medium -> Everforest Dark Med"
    echo "  everforest-dark-soft -> Everforest Dark Soft"
    echo "  everforest-light-hard -> Everforest Light Hard"
    echo "  everforest-light-medium -> Everforest Light Med"
    echo "  everforest-light-soft -> Everforest Light Soft"
    echo "  nightfox -> Nightfox"
    echo "  dayfox -> Dayfox"
    echo "  dawnfox -> Dawnfox"
    echo "  duskfox -> Duskfox"
    echo "  nordfox -> Nordfox"
    echo "  terafox -> Terafox"
    echo "  carbonfox -> Carbonfox"
    echo "  catppuccin-mocha -> Catppuccin Mocha"
    echo "  catppuccin-macchiato -> Catppuccin Macchiato"
    echo "  catppuccin-frappe -> Catppuccin Frappe"
    echo "  catppuccin-latte -> Catppuccin Latte"
    echo "  tokyonight -> TokyoNight"
    echo "  tokyonight-storm -> TokyoNight Storm"
    echo "  tokyonight-day -> TokyoNight Day"
    echo "  gruvbox-dark -> Gruvbox Dark"
    echo "  gruvbox-light -> Gruvbox Light"
    echo "  nord -> Nord"
    echo "  rose-pine -> Rose Pine"
    echo "  rose-pine-dawn -> Rose Pine Dawn"
    echo "  rose-pine-moon -> Rose Pine Moon"
    echo "  dracula -> Dracula"
    echo "  kanagawa -> Kanagawa Wave"
    echo "  miasma -> Miasma"
    echo "  sonokai -> Sonokai"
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
