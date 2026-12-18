-- Simplified theme system that syncs terminal themes with Neovim colorscheme changes
local M = {}

-- Names in the theme registry (name<TAB>ghostty); the same name is the nvim
-- colorscheme. Others (built-ins like "habamax") change only Neovim.
local function registered_themes()
	local names = {}
	local ok, lines = pcall(io.lines, vim.fn.expand("~/.config/theme/themes.tsv"))
	if not ok then
		return names
	end
	for line in lines do
		local name = line:match("^([^#\t][^\t]*)\t")
		if name then
			names[name] = true
		end
	end
	return names
end

local function state_path()
	local base = vim.env.XDG_STATE_HOME
	if base == nil or base == "" then
		base = vim.fn.expand("~/.local/state")
	end
	return base .. "/theme/current"
end

local function read_state()
	local f = io.open(state_path(), "r")
	if not f then
		return nil
	end
	local name = vim.trim(f:read("*a") or "")
	f:close()
	return name ~= "" and name or nil
end

-- Hand a colorscheme change to the `theme` orchestrator, which persists it and
-- switches every tool (and other Neovims). Skipped when the state already holds
-- this name: that's `theme` nudging us, or startup re-applying the saved theme.
local function sync_terminal_theme(colorscheme)
	if not registered_themes()[colorscheme] or read_state() == colorscheme then
		return
	end

	-- THEME_ORIGIN tells `theme` not to nudge this Neovim back
	local opts = { text = true, env = { THEME_ORIGIN = vim.v.servername } }
	vim.system({ vim.fn.expand("~/.local/bin/theme"), colorscheme }, opts, function(obj)
		if obj.code ~= 0 then
			vim.schedule(function()
				vim.notify(
					"theme " .. colorscheme .. " failed: " .. (obj.stderr or obj.stdout or ""),
					vim.log.levels.WARN
				)
			end)
		end
	end)
end

-- Initialize the theme sync system
function M.init()
	-- Auto-sync terminal theme when colorscheme changes
	vim.api.nvim_create_autocmd("ColorScheme", {
		group = vim.api.nvim_create_augroup("ThemeSync", { clear = true }),
		callback = function(args)
			sync_terminal_theme(args.match)
		end,
		desc = "Sync terminal theme with Neovim colorscheme",
	})

	-- Create user command for manual theme picker
	vim.api.nvim_create_user_command("ThemePicker", function()
		require("telescope.builtin").colorscheme({ enable_preview = true })
	end, {
		desc = "Open Telescope colorscheme picker with live preview",
	})

	-- Create command to show current themes
	vim.api.nvim_create_user_command("CurrentTheme", function()
		local nvim_theme = vim.g.colors_name or "unknown"
		local themes = { "Neovim: " .. nvim_theme }

		-- Get Tmux theme
		local tmux_script = vim.fn.expand("~/dotfiles/tmux/.config/tmux/switch-theme.sh")
		if vim.fn.filereadable(tmux_script) == 1 then
			vim.system({ tmux_script, "current" }, { text = true }, function(tmux_obj)
				vim.schedule(function()
					local tmux_theme = tmux_obj.stdout and vim.trim(tmux_obj.stdout) or "unknown"
					table.insert(themes, "Tmux: " .. tmux_theme)
					vim.notify(table.concat(themes, "\n"), vim.log.levels.INFO)
				end)
			end)
		else
			vim.notify(table.concat(themes, "\n"), vim.log.levels.INFO)
		end
	end, {
		desc = "Show current Neovim and Tmux themes",
	})

	-- Keybinding
	vim.keymap.set("n", "<leader>t/", function()
		require("telescope.builtin").colorscheme({ enable_preview = true })
	end, { desc = "Colorscheme Picker (Telescope)" })

	-- Load persisted theme (falls back to everforest if file missing or invalid)
	local theme = read_state() or "everforest"

	local ok_cs = pcall(vim.cmd.colorscheme, theme)
	if not ok_cs then
		vim.notify("Theme '" .. theme .. "' unavailable, using everforest", vim.log.levels.WARN)
		vim.cmd.colorscheme("everforest")
	end
end

return M
