-- Colorscheme plugins (terminal sync is handled by lua/themes/init.lua)
return {
	{
		"EdenEast/nightfox.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("nightfox").setup({
				options = {
					transparent = true,
				},
			})
		end,
	},
	{
		"neanias/everforest-nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("everforest").setup({
				background = "soft",
				transparent_background_level = 2,
				on_highlights = function(hl, palette)
					-- Clear backgrounds to let terminal transparency show through
					hl.Normal = { fg = palette.fg, bg = "NONE" }
					hl.NormalFloat = { fg = palette.fg, bg = "NONE" }
					hl.SignColumn = { fg = palette.fg, bg = "NONE" }
				end,
			})
		end,
	},
	{
		"rose-pine/neovim",
		name = "rose-pine",
		lazy = false,
		priority = 1000,
		config = function()
			require("rose-pine").setup({
				styles = {
					transparency = true,
				},
			})
		end,
	},
	{
		"evergardentheme/nvim",
		name = "evergarden",
		lazy = false,
		priority = 1000,
		config = function()
			vim.g.evergarden_transparent_background = true
		end,
	},
	{
		"ember-theme/nvim",
		name = "ember",
		lazy = false,
		priority = 1000,
		config = function()
			require("ember").setup({
				variant = "ember",
				transparent = true,
			})
		end,
	},
	{
		"xero/miasma.nvim",
		lazy = false,
		priority = 1000,
	},
	{
		"sainnhe/sonokai",
		lazy = false,
		priority = 1000,
		config = function()
			vim.g.sonokai_transparent_background = 1
		end,
	},
	{
		"catppuccin/nvim",
		name = "catppuccin",
		lazy = false,
		priority = 1000,
		config = function()
			require("catppuccin").setup({
				transparent_background = true,
			})
		end,
	},
	{
		"folke/tokyonight.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("tokyonight").setup({
				-- Plain "tokyonight" defaults to moon; Ghostty's TokyoNight is night
				style = "night",
				transparent = true,
			})
		end,
	},
	{
		"rebelot/kanagawa.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("kanagawa").setup({
				transparent = true,
			})
		end,
	},
	{
		"Mofiqul/dracula.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("dracula").setup({
				transparent_bg = true,
			})
		end,
	},
	{
		"gbprod/nord.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("nord").setup({
				transparent = true,
			})
		end,
	},
	-- Only provides "gruvbox"; colors/gruvbox-{dark,light}.lua pin the background
	{
		"ellisonleao/gruvbox.nvim",
		lazy = false,
		priority = 1000,
		config = function()
			require("gruvbox").setup({
				transparent_mode = true,
			})
		end,
	},
}
