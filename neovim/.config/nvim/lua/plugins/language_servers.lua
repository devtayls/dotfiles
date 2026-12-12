return {
	{
		"neovim/nvim-lspconfig",
		dependencies = {
			"hrsh7th/cmp-nvim-lsp",
			"which-key.nvim",
		},
		lazy = false,
		keys = {
			-- Open Hover window of Symbols
			{ "<leader>lh", vim.lsp.buf.hover, desc = "hover def" },
			-- Open Quicklist of Symbols
			{ "<leader>lO", vim.lsp.buf.document_symbol, desc = "quicklist sym" },
			-- Open Telscope of Symbols
			{ "<leader>lo", ":Telescope lsp_document_symbols<CR>", desc = "telescop sym" },

			-- Format buffer
			{ "<leader>lr", vim.lsp.buf.references, desc = "references" },
			{ "<leader>ls", vim.lsp.buf.signature_help, desc = "sig help" },
		},
		config = function()
			-- Get capabilities from cmp-nvim-lsp
			vim.lsp.config("*", {
				capabilities = require("cmp_nvim_lsp").default_capabilities(),
			})

			vim.api.nvim_create_autocmd("LspAttach", {
				group = vim.api.nvim_create_augroup("user_lsp_attach", { clear = true }),
				callback = function(args)
					local client = vim.lsp.get_client_by_id(args.data.client_id)
					local options = {
						buffer = args.buf,
					}

					-- Enable semantic highlighting (richer than treesitter) when the server supports it
					if client and client.server_capabilities.semanticTokensProvider then
						vim.lsp.semantic_tokens.enable(true, { bufnr = args.buf })
					end

					-- Enter to go to definition
					vim.keymap.set("n", "<CR>", vim.lsp.buf.definition, options)
					-- Code actions (buffer-local, only available when LSP is attached)
					vim.keymap.set("n", "<leader>ca", vim.lsp.buf.code_action, options)
				end,
			})

			-- Terraform
			vim.lsp.enable("terraformls")

			-- Lua
			-- lsp_config docs have a much more involved config. If something is weird, maybe grab that config?
			vim.lsp.config("lua_ls", {
				settings = {
					Lua = {
						format = {
							enable = true,
						},
						runtime = {
							-- Tell the language server which version of Lua you're using (most likely LuaJIT in the case of Neovim)
							version = "LuaJIT",
						},
						diagnostics = {
							-- Get the language server to recognize the `vim` global
							globals = { "vim" },
						},
						workspace = {
							-- Make the server aware of Neovim runtime files
							library = vim.api.nvim_get_runtime_file("", true),
							checkThirdParty = false,
						},
					},
				},
			})
			vim.lsp.enable("lua_ls")

			-- Biome
			vim.lsp.config("biome", {
				filetypes = {
					"javascript",
					"javascriptreact",
					"typescript",
					"typescriptreact",
					"json",
					"jsonc",
				},
			})
			vim.lsp.enable("biome")

			-- typos lsp
			vim.lsp.config("typos_lsp", {
				-- Logging level of the language server. Logs appear in :LspLog. Defaults to error.
				cmd_env = { RUST_LOG = "error" },
				init_options = {
					-- How typos are rendered in the editor, can be one of an Error, Warning, Info or Hint.
					-- Defaults to error.
					diagnosticSeverity = "Warning",
				},
			})
			vim.lsp.enable("typos_lsp")

			-- YAML
			vim.lsp.config("yamlls", {
				settings = {
					yaml = {
						schemaStore = {
							-- Enable built-in schemaStore support
							enable = true,
							-- Avoid TypeError: Cannot read properties of undefined (reading 'length')
							url = "",
						},
					},
				},
			})
			vim.lsp.enable("yamlls")

			-- Bash
			vim.lsp.enable("bashls")

			-- Docker
			vim.lsp.enable("dockerls")

			-- Go
			vim.lsp.config("gopls", {
				settings = {
					gopls = {
						analyses = {
							unusedparams = true,
						},
						staticcheck = true,
					},
				},
			})
			vim.lsp.enable("gopls")

			-- Expert - official Elixir LSP
			vim.lsp.enable("expert")
		end,
	},
}
