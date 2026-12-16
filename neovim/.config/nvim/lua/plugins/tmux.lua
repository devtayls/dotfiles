-- In the Herdr app (not inside tmux), Herdr's vimnav mod passes ctrl-h/j/k/l to nvim;
-- at the last split in that direction, hand the move back to Herdr's panes.
local in_herdr = vim.env.HC_TERMINAL_ID ~= nil and vim.env.TMUX == nil

local function herdr_navigate(wincmd, direction)
	return function()
		local win = vim.api.nvim_get_current_win()
		vim.cmd.wincmd(wincmd)
		if vim.api.nvim_get_current_win() == win then
			vim.system({ "herdr-app", "do", "pane.go", "--direction", direction })
		end
	end
end

return {
	{
		"christoomey/vim-tmux-navigator",
		init = function()
			vim.g.tmux_navigator_disable_when_zoomed = true
			vim.g.tmux_navigator_no_mappings = in_herdr and 1 or nil
		end,
		keys = in_herdr and {
			{ "<C-h>", herdr_navigate("h", "left"), desc = "Window/pane left" },
			{ "<C-j>", herdr_navigate("j", "down"), desc = "Window/pane down" },
			{ "<C-k>", herdr_navigate("k", "up"), desc = "Window/pane up" },
			{ "<C-l>", herdr_navigate("l", "right"), desc = "Window/pane right" },
		} or nil,
	},
}
