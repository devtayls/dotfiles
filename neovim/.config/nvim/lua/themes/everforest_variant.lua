-- Loads everforest-nvim with a fixed background/contrast so each variant can be
-- its own colorscheme (colors/everforest-<background>-<contrast>.lua).
local M = {}

function M.load(background, contrast)
	local everforest = require("everforest")

	-- Changing 'background' re-sources g:colors_name; clear it first so the
	-- previous scheme (possibly another everforest variant) isn't reloaded
	vim.cmd.highlight("clear")
	vim.g.colors_name = nil
	vim.o.background = background

	local configured = everforest.config.background
	everforest.config.background = contrast
	everforest.load()
	everforest.config.background = configured

	vim.g.colors_name = ("everforest-%s-%s"):format(background, contrast)
end

return M
