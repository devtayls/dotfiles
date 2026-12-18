-- gruvbox.nvim picks dark/light from 'background'; this pins one so each can be
-- its own colorscheme (colors/gruvbox-<background>.lua) matching the terminal names.
local M = {}

function M.load(background)
	-- Changing 'background' re-sources g:colors_name; clear it first so the
	-- previous scheme isn't reloaded
	vim.cmd.highlight("clear")
	vim.g.colors_name = nil
	vim.o.background = background

	require("gruvbox").load()

	vim.g.colors_name = "gruvbox-" .. background
end

return M
