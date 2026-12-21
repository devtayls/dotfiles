# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Personal dotfiles repository using **GNU Stow** for symlink management. Configuration follows XDG Base Directory spec where possible and uses conventional commits with GPG signing.

## Common Commands

### Dotfiles management
Primary interface is **go-task** (`Taskfile.yml` at repo root). Run `task --list` for all commands.

- `task` - Show available tasks
- `task install` - Install Homebrew packages from Brewfile
- `task stow` - Stow all packages via `stow --no-folding */`
- `task status` - Report active dotfiles source
- `task restore` - Restore live symlinks to `~/dotfiles` (undo `task test`)
- `task test [-- <name>]` - Swap live symlinks to a worktree or path for testing
- `task herdr-sync` - Sync Herdr app themes and terminal settings (font, opacity, padding, option-as-alt) from Ghostty config; only adds keys, never removes
- `task herdr-sync:dry-run` - Preview what `herdr-sync` would change
- `task claude-themes` - Rebuild Claude Code custom themes in `~/.claude/themes/` from Herdr's theme JSONs (run after `herdr-sync` when adding a theme); select with `/theme` in Claude Code
- `task theme:check` - Snapshot test for the theme system: runs `theme` and nvim's ColorScheme sync for every known theme name in a sandboxed `$HOME` with live apps stubbed, diffs against `.tests/theme/snapshot.txt`. Run before and after any theme-system change; `task theme:snapshot` accepts an intended change (review the diff first)

Standalone scripts in `dots/.local/bin/` (not surfaced via task):
- `theme` - Switch terminal theme (`theme colors [name]` prints a palette) across nvim/tmux/ghostty/Herdr app/Claude Code. The only thing that switches tools or writes `~/.local/state/theme/current`; nvim's ColorScheme autocmd hands off to it. Accepts only names in the registry `dots/.config/theme/themes.tsv` (`name<TAB>ghostty palette`), which Ghostty, nvim, `theme list` and the Herdr sync all read. Adding a theme: registry line, then `tmux/themes/<name>.conf`, an nvim colorscheme `<name>`, `task herdr-sync`, `task claude-themes`; `task theme:check` lists gaps under "theme coverage"
- `spotify-theme <cover>` - Builds the `spotify` theme from an album cover with matugen (Material You; config `dots/.config/theme/matugen.toml`, ANSI hues harmonized toward the cover). Writes `~/.config/{ghostty,tmux}/themes/spotify.conf` (generated, not in dotfiles), rebuilds Herdr/Claude for `spotify`, and re-applies via `theme spotify` only while `spotify` is current. The Herdr `spotify` mod calls it on every new cover
- `wt-clean` - Interactive fzf picker to prune stale `*__worktrees/` dirs
- `dots-restore` / `dots-status` / `dots-test` - Underlying scripts wrapped by `task`; share state via `dots-common.sh`

### Testing a worktree
- Bare names resolve only under `~/dotfiles__worktrees/<name>`. Herdr's worktrees live in `~/.herdr/worktrees/dotfiles/<name>`, so pass the full path: `task test -- ~/.herdr/worktrees/dotfiles/<name>`
- `task test` already links Herdr mods; don't follow it with `task stow` (run from `~/dotfiles`, that re-links the main checkout)
- **Herdr race:** the swap unstows then stows. If Herdr is running, it rewrites `~/.config/herdr-app/settings.json` and `keys.json` as real files the instant their links vanish, stow aborts on the conflict, and every dotfile is left unlinked. `task restore` has the same problem. Quit Herdr first, or if it already happened: replace each file with its link atomically (`ln -s <target> .f.tmp && mv -f .f.tmp f`), then rerun stow from the source and `dots_set_active` it

### Neovim
- `nvim "+Lazy sync"` - Install/update all Neovim plugins
- `:Lazy` - Open lazy.nvim plugin manager interface

## Architecture

### How Stow Works
This repository uses **GNU Stow** to manage dotfiles via symlinks:

**Repository:** `~/dotfiles/`

**Stow Behavior:**
- Each top-level directory is a "stow package" (e.g., `neovim/`, `tmux/`, `zsh/`)
- Running `task stow` (runs `stow --no-folding */`) symlinks ALL packages at once
- Package directory names are stripped during symlinking

**Examples:**
```
~/dotfiles/neovim/.config/nvim/init.lua  →  ~/.config/nvim/init.lua
~/dotfiles/zsh/.zshrc                    →  ~/.zshrc
~/dotfiles/git/.config/git/gitignore     →  ~/.config/git/gitignore
```

**Important:** When editing dotfiles, you're editing files in `~/dotfiles/`. Files in `~/.config` are symlinks pointing back to this repo.

**CRITICAL — New files require re-stow:** Because `task stow` uses `--no-folding`, each file is symlinked individually. Adding a **new** file to `~/dotfiles/<package>/` does NOT automatically appear in the target location — the target app (Neovim, tmux, etc.) will not see it until you run `task stow` again. After creating any new file in a stow package, run `task stow` before testing. Editing existing files is fine without re-stowing because the symlink already exists.

### Dotfiles Organization
Top-level directories (stow packages):
- `neovim/` - Neovim config (base.nvim template, lazy.nvim plugin manager)
- `tmux/` - Tmux with custom plugins and keybindings
- `zsh/` - Zsh with oh-my-zsh and powerlevel10k
- `git/` - Git configuration and global gitignore
- `ghostty/` - Ghostty terminal emulator (current terminal)
- `herdr-app/` - Herdr desktop app `settings.json`, `keys.json`, the personal `layouts/taylor.json` (clone of shipped `main`: foldable sidebar lists, PR panel, tmux-style bottom bar, no pane headers) and personal mods: `my-side` (clone of `sheet-side` with fold chevrons), `prs` (PostHog's PR panel from github.com/PostHog/herdr, with fold chevron) and `tmux-bar` (bottom bar using `~/.config/tmux/themes/<theme>.conf` colours). Mods are linked as whole folders by `task stow` (`.stow-local-ignore` skips `mods/`), because Herdr refuses imports that resolve outside a mod's folder. Herdr's hot reload doesn't see edits through those folder links: after editing a mod, relink it (`cd ~/.config/herdr-app/mods && ln -s "$(readlink <mod>)" .<mod>.tmp && mv -fh .<mod>.tmp <mod>`) or restart Herdr. Everything else in `~/.config/herdr-app/` is shipped or app state. Also theme scripts: `switch-theme.sh` (called by `theme` and nvim's theme sync) and `sync-themes.py` (rebuilds `~/.config/herdr-app/themes/*.json` from the theme registry's Ghostty palettes; rerun after adding a theme)
- `mise/` - Mise version manager configuration
- `dots/` - Custom dotfiles management script

### Package Management
**Critical: Homebrew vs mise separation**

- **Homebrew (`Brewfile`)** - System packages, CLI tools, GUI apps
  - Does NOT include language runtimes (Elixir, Node, etc.)
  - Run `task install` or `brew bundle install` to sync

- **mise** - Version manager for language runtimes
  - Global: `mise/.config/mise/config.toml`
  - Per-project: `.mise.toml` files
  - Manages: Elixir, Erlang, Node, Python, Go, etc.
  - Replaces: asdf, nvm, rbenv, pyenv

### Version Management (Non-obvious!)
- **Elixir & Erlang:** Managed by **mise**, NOT Homebrew (removed from Brewfile)
- **ElixirLS:** Auto-managed by **elixir-tools.nvim** plugin, NOT Homebrew
- **Node, Python, Go:** Managed by mise per-project

## Development Guidelines

### Security Requirements
- All commits must be GPG signed
- Gitleaks pre-commit hook prevents secret leaks (configured in `lefthook.yml`)
- Use environment variables for sensitive data

### File Management
- All dotfiles live in `~/dotfiles/`, organized by tool in top-level directories
- After adding new files in `~/dotfiles/<package>/`, run `task stow` (see Stow section above — new files are invisible until re-stowed)
- Edit files in `~/dotfiles/` OR via symlinks in `~` (both work)
- Follow XDG Base Directory spec (configs in `.config/` when possible)

### Code Style
- **Lua (Neovim)**: 2-space indentation, snake_case, use `vim.opt`
- **Shell scripts**: `#!/bin/bash`, explicit error handling
- **Git**: Conventional commits, GPG signing, rebase workflow

### Git Commits
- **Do NOT include** the "🤖 Generated with Claude Code" and "Co-Authored-By: Claude" footer in commit messages
- When creating commits, use simple conventional commit messages without attribution footers
- Example: `feat(nvim): add go-to-definition for Elixir` (no Claude attribution needed)

## References

### Peer Dotfiles
Reference configurations from teammates for inspiration and best practices:

- **dkarter** - `~/code/dkarter-dotfiles/`
  - GitHub: https://github.com/dkarter/dotfiles
  - Neovim config: `~/code/dkarter-dotfiles/nvim/.config/nvim/`

- **cfbender** - `~/code/cfbender-dotfiles/`
  - GitHub: https://github.com/cfbender/dotfiles
  - Neovim config: `~/code/cfbender-dotfiles/nvim/.config/nvim/`