// A pane footer (revealed on hover) with a grip that drags the pane out of its split: drop it
// on tmux-bar and it becomes a tab of its own. tmux-bar does the move; this only says which pane.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, panes, theme, shared, setShared } from "herdr";

export default class SplitHandle extends View {
  render() {
    // tmux-bar's palette (from the tmux theme), so the handle looks like the bar's active tab.
    const t = { ...theme(), ...(shared("tmux-bar.palette") ?? {}) };
    const { pane, terminal } = props() ?? {};
    const all = panes();
    const me = all.find((p) => p.pane === pane);
    // Only a terminal in a split can leave it; a lone pane is already a tab.
    const can = Boolean(terminal && me && !me.zoomed && all.filter((p) => p.tab === me.tab).length > 1);
    const dragging = shared("split-drag")?.pane === pane;
    // Drawn along the pane's bottom edge (see the layout's header position): Herdr's own grip
    // for rearranging panes lives on the top edge, and anything there blocks it.
    const grip = (id, label) => h_flex().id(id).flex_1().h(22).px(10).gap(6).rounded(11).items_center().justify_center()
      .border(1).border_color(t.accent).text_size(12.5).font_medium().cursor_grab()
      .tooltip("Drag to the bar to make this a tab")
      .bg(dragging ? t.accent : t.raised).text_color(dragging ? t.accent_foreground : t.accent)
      .hover((s) => s.bg(t.accent).text_color(t.accent_foreground))
      .child(div().text_size(15).child("⠿"))
      .child(label)
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        setShared("split-drag", { pane, terminal, tab: me.tab });
      });
    return h_flex().id("split-handle").size_full().items_center().px(8)
      .when(can, (el) => el
        .child(grip("split-grip", "drag to new tab"))
        // Released outside the window, or tmux-bar never saw the release: forget the drag.
        .on_window_mouse_move((e) => {
          if (e.pressed_button !== "left" && shared("split-drag")?.pane === pane) setShared("split-drag", null);
        }));
  }
}
