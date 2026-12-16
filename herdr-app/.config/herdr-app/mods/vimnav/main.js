// vim-tmux-navigator for Herdr: ctrl-h/j/k/l goes to programs that navigate their own splits
// (nvim, which hands the edge back with `herdr-app do pane.go`); anywhere else it moves Herdr panes.
// Lives as an empty floating block in the layout: key commands reach shown copies only.
import { View, div } from "gpui-kit";
import { focused, panes, run, nextCommand } from "herdr";

const KEYS = { left: "ctrl-h", down: "ctrl-j", up: "ctrl-k", right: "ctrl-l" };
const NAVIGATES_ITSELF = new Set(["nvim", "vim", "tmux"]);

export default class VimNav extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const direction = await nextCommand();
        if (!KEYS[direction]) continue;
        const f = focused();
        const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
        if (pane && NAVIGATES_ITSELF.has(pane.program?.key)) {
          run("terminal.send_key", { keys: KEYS[direction] });
        } else {
          run("pane.go", { direction });
        }
      }
    });
  }

  render() {
    return div();
  }
}
