#!/bin/bash

# Copy terminal settings from the Ghostty config into Herdr's settings.json
# Usage: ./sync-settings.sh [--dry-run]
#
# Only keys set in Ghostty's config are written; other Herdr settings are kept.
# Theme is not synced here: `theme` / switch-theme.sh owns it.

set -euo pipefail

GHOSTTY_CONFIG="$HOME/.config/ghostty/config"
HERDR_SETTINGS="$HOME/.config/herdr-app/settings.json"

dry_run=false
[[ "${1:-}" == "--dry-run" ]] && dry_run=true

for f in "$GHOSTTY_CONFIG" "$HERDR_SETTINGS"; do
    [[ -f "$f" ]] || { echo "Error: $f not found" >&2; exit 1; }
done

# Ghostty font-size is in points, font-thicken is a bool; Herdr wants
# font_size in px and font_weight 100..900. Echo a JSON object of the
# Herdr keys to set (or {} to leave them alone).
font_settings() {
    local size="$1" thicken="$2"
    jq -n --arg size "$size" --arg thicken "$thicken" '
        (if $size != "" then {font_size: ($size | tonumber)} else {} end)
        + (if $thicken == "true" then {font_weight: 600} else {} end)'
}

ghostty=$(jq -Rn '
    [inputs
     | select(test("^\\s*[^#\\s][^=]*="))
     | capture("^\\s*(?<k>[^=\\s]+)\\s*=\\s*(?<v>.*?)\\s*$")
     | {(.k): .v}]
    | add // {}' "$GHOSTTY_CONFIG")

font=$(font_settings \
    "$(jq -r '.["font-size"] // ""' <<<"$ghostty")" \
    "$(jq -r '.["font-thicken"] // ""' <<<"$ghostty")")

changes=$(jq --argjson g "$ghostty" --argjson font "$font" '
    . as $cur
    | ({}
       + (if $g["font-family"] then {font: $g["font-family"]} else {} end)
       + $font
       + (if $g["background-opacity"] then {terminal_opacity: ($g["background-opacity"] | tonumber)} else {} end)
       + ([$g["window-padding-x"], $g["window-padding-y"]]
          | map(select(.) | split(",")[] | tonumber)
          # Ghostty allows "l,r" pairs; Herdr takes one value for all sides
          | if length > 0 then {terminal_padding: max} else {} end)
       + (if $g["macos-option-as-alt"] then
            {option_as_alt: ({"true": "on", "false": "off"}[$g["macos-option-as-alt"]] // $g["macos-option-as-alt"])}
          else {} end)
       + (if $g["clipboard-write"] then {clipboard_write: ($g["clipboard-write"] != "deny")} else {} end))
    | with_entries(select($cur[.key] != .value))' "$HERDR_SETTINGS")

if [[ "$changes" == "{}" ]]; then
    echo "Herdr settings already match Ghostty"
    exit 0
fi

jq -r --slurpfile cur "$HERDR_SETTINGS" \
    'to_entries[] | "\(.key): \($cur[0][.key] | tojson) -> \(.value | tojson)"' <<<"$changes"

if ! $dry_run; then
    # Redirect instead of mv so the stow symlink stays a symlink
    updated=$(jq --argjson c "$changes" '. + $c' "$HERDR_SETTINGS")
    printf '%s\n' "$updated" >"$HERDR_SETTINGS"
fi
