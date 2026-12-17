// A pane footer (revealed on hover) with a grip that drags the pane: drop it on tmux-bar and it
// becomes a tab of its own; drop it on another pane's footer in the same tab to swap with that pane
// or sit beside it. tmux-bar does every move (it's always shown; a footer hides once the pointer
// leaves its pane); the footers only say which pane is dragged and where it's over.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, panes, theme, shared, setShared } from "herdr";

const ZONES = [
  { zone: "left", label: "← beside" },
  { zone: "swap", label: "⇄ swap" },
  { zone: "right", label: "beside →" },
];

// Herdr doesn't tell mods where panes are, so a footer is the only part of a pane a mod can
// locate: its width is the pane's, so the drop side comes from across it.
function dropZone(fx) {
  if (fx < 0.25) return "left";
  if (fx > 0.75) return "right";
  return "swap";
}

export default class SplitHandle extends View {
  render() {
    // tmux-bar's palette (from the tmux theme), so the handle looks like the bar's active tab.
    const t = { ...theme(), ...(shared("tmux-bar.palette") ?? {}) };
    const { pane, terminal } = props() ?? {};
    const all = panes();
    const me = all.find((p) => p.pane === pane);
    const drag = shared("split-drag");
    const dragging = drag?.pane === pane;
    // Another pane of this tab is being dragged: this footer becomes its drop target.
    const target = Boolean(drag && me && !dragging && drag.tab === me.tab && !me.zoomed);
    // Only a terminal in a split can leave it; a lone pane is already a tab.
    const can = Boolean(terminal && me && !me.zoomed && all.filter((p) => p.tab === me.tab).length > 1);

    if (target) {
      const over = drag.target === pane ? drag.zone : null;
      return h_flex().id("split-handle").size_full().items_center().px(8).gap(4)
        .on_window_mouse_move((e) => {
          const d = shared("split-drag");
          if (!d || !e.bounds) return;
          const hit = e.position.x >= e.bounds.x && e.position.x < e.bounds.x + e.bounds.width
            && e.position.y >= e.bounds.y && e.position.y < e.bounds.y + e.bounds.height;
          if (hit) {
            const zone = dropZone(e.local_position.x / e.bounds.width);
            if (d.target !== pane || d.zone !== zone) setShared("split-drag", { ...d, target: pane, zone, rect: e.bounds });
          } else if (d.target === pane) {
            setShared("split-drag", { ...d, target: null, zone: null, rect: null });
          }
        })
        .children(ZONES.map(({ zone, label }) => h_flex().flex_1().h(22).rounded(11).items_center().justify_center()
          .border(1).border_color(t.accent).text_size(12.5).font_medium()
          .bg(over === zone ? t.accent : t.raised).text_color(over === zone ? t.accent_foreground : t.accent)
          .child(label)));
    }

    // Drawn along the pane's bottom edge (see the layout's header position): Herdr's own grip
    // for rearranging panes lives on the top edge, and anything there blocks it.
    const grip = (id, label) => h_flex().id(id).flex_1().h(22).px(10).gap(6).rounded(11).items_center().justify_center()
      .border(1).border_color(t.accent).text_size(12.5).font_medium().cursor_grab()
      .tooltip("Drag to the bar for a new tab, or onto another pane's footer to move it there")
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
        .child(grip("split-grip", "drag to move"))
        // Released outside the window, or tmux-bar never saw the release: forget the drag.
        .on_window_mouse_move((e) => {
          if (e.pressed_button !== "left" && shared("split-drag")?.pane === pane) setShared("split-drag", null);
        }));
  }
}
