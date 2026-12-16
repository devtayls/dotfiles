// tmux-style prefix: ctrl-b opens this, the next key runs a command.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";

// key_char -> [label, command, args]
const LEADER_KEYS = {
  "|": ["split right", "pane.split", { direction: "right" }],
  "-": ["split down", "pane.split", { direction: "down" }],
  e: ["toggle sidebar", "layout.toggle", { id: "sidebar" }],
  x: ["close pane", "pane.close"],
  t: ["new tab", "tab.new"],
  ",": ["rename tab", "tab.rename"],
  s: ["picker", "mod.open", { name: "picker" }],
  p: ["command palette", "app.palette"],
  "?": ["help", "app.help"],
};

// Holding shift for "|" mustn't count as the leader's next key.
const MODIFIER_KEYS = new Set(["shift", "control", "ctrl", "alt", "cmd", "platform", "function", "fn"]);

export default class Leader extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  press(e) {
    const binding = LEADER_KEYS[e.key_char ?? e.key];
    closeOverlay(props().overlay);
    if (binding) run(binding[1], binding[2] ?? {});
  }

  render(cx) {
    const t = theme();
    return v_flex()
      .id("leader")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (MODIFIER_KEYS.has(e.key)) return;
        this.press(e);
        cx.stop_propagation();
      })
      .size_full()
      .p(14)
      .gap(4)
      .rounded(8)
      .bg(t.popover)
      .text_size(13)
      .children(
        Object.entries(LEADER_KEYS).map(([key, [label]]) =>
          h_flex()
            .gap(12)
            .child(div().w(24).font_semibold().text_color(t.accent).child(key))
            .child(div().text_color(t.muted).child(label)),
        ),
      );
  }
}
