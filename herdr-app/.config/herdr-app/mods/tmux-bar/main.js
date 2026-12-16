// A tmux-style status line: space as the session, its tabs as windows, a clock on the right.
import { View, div, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, layout, run, theme, settings, home, readTextFile } from "herdr";

const H = 26;

// Herdr's tab label (from sheet-tabs): a name you gave wins; otherwise an agent's live
// title ("Fix login bug"), else what the tab runs.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
function tabLabel(tab, allPanes) {
  const lead = allPanes.find((p) => p.tab === tab.id && p.program?.agent) ?? allPanes.find((p) => p.tab === tab.id);
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}
const pad = (n) => String(n).padStart(2, "0");

// The colours of ~/.config/tmux/themes/<name>.conf's status line, or null if it has none.
function parseTmuxTheme(text) {
  const line = (key) => text.match(new RegExp(`^set -g ${key} "(.*)"$`, "m"))?.[1] ?? "";
  const hex = (s, attr) => s.match(new RegExp(`${attr}=(#[0-9a-fA-F]{6})`))?.[1];
  const inactive = line("window-status-format").split("#[")[2] ?? "";
  const colors = {
    chrome: line("status-bg"),
    accent: hex(line("status-left"), "bg"),
    accent_foreground: hex(line("status-left"), "fg"),
    raised: hex(inactive, "bg"),
    muted: hex(inactive, "fg"),
    foreground: line("status-fg"),
  };
  return Object.values(colors).every((c) => /^#[0-9a-fA-F]{6}$/.test(c)) ? colors : null;
}

// The theme Herdr shows now: the layout's pick for this appearance, else settings'.
function themeName() {
  const pick = layout()?.theme ?? settings()?.theme;
  if (typeof pick === "string") return pick;
  return pick?.[settings()?.dark ? "dark" : "light"] ?? null;
}

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}


const arrow = (dir, color, behind) =>
  svg(`mods/tmux-bar/arrow-${dir}.svg`).w(H / 2).h(H).flex_none().text_color(color).bg(behind);

// One segment: label on `bg`; a click (if any) doesn't start a window drag.
function segment(id, text, bg, fg, onClick) {
  return h_flex().id(id).h(H).px(8).gap(5).flex_none().items_center().bg(bg).text_color(fg)
    .when(Boolean(onClick), (el) => el.cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(onClick))
    .child(text);
}

const inside = (p, b) => b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;

export default class TmuxBar extends View {
  init(_props, cx) {
    this.tmux = {}; // theme name -> its tmux colours, or null when it has no tmux theme
    this.scroll = ScrollHandle.new();
    this.revealed = null; // the active tab last scrolled into view
    cx.timer.every(20000, (cx) => cx.notify());
  }

  // Herdr's colours, overridden by the tmux theme of the same name once it has loaded.
  colors(cx) {
    const name = themeName();
    if (name && !(name in this.tmux)) {
      this.tmux[name] = null;
      cx.spawn(async (cx) => {
        const text = await readTextFile(`${home()}/.config/tmux/themes/${name}.conf`).catch(() => null);
        this.tmux[name] = text ? parseTmuxTheme(text) : null;
        cx.notify();
      });
    }
    return { ...theme(), ...(name ? this.tmux[name] : null) };
  }

  togglePanel(child) {
    const panel = findNode(layout(), "panel");
    const body = findNode(layout(), "panel-body");
    if (panel && !panel.hidden && body?.active === child) {
      run("layout.hide", { id: "panel" });
    } else {
      run("layout.select", { stack: "panel-body", child });
      run("layout.show", { id: "panel" });
    }
  }

  // A press selects the tab on release; moving first drags it onto another tab instead.
  tabSegment(s) {
    const id = s.tab.id;
    return segment(s.id, s.text, s.bg, s.fg).cursor_pointer()
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.drag = { id, x: e.position.x, moved: false, over: null, overBounds: null };
      })
      .on_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d?.moved) return;
        d.overBounds = e.bounds;
        if (d.over !== id) { d.over = id; cx.notify(); }
      });
  }

  render(cx) {
    const t = this.colors(cx);
    const space = spaces().find((s) => s.active);
    const tabs = (space?.tabs ?? []).filter((tab) => !tab.settled || tab.active);
    const allPanes = panes();
    const now = new Date();

    // While a tab is dragged over another, a bar marks the side it will land on.
    const drag = this.drag?.moved ? this.drag : null;
    const from = drag ? tabs.findIndex((tab) => tab.id === drag.id) : -1;
    const to = drag && drag.over !== drag.id ? tabs.findIndex((tab) => tab.id === drag.over) : -1;
    const bar = (fg) => div().w(2).h(14).rounded(1).bg(fg);

    const left = [];
    left.push({ id: "tb-session", text: `🐸 ${(space?.name ?? "herdr").toUpperCase()}`, bg: t.accent, fg: t.accent_foreground });
    tabs.forEach((tab, i) => {
      const alert = tab.status === "blocked" ? t.blocked : tab.status === "done" ? t.done : null;
      // The dragged tab becomes a hole in the bar (chrome) rather than fading: the window is
      // translucent, so opacity would mix in whatever is behind it.
      const lifted = i === from;
      const fg = lifted ? (tab.active ? t.accent : t.muted) : tab.active ? t.accent_foreground : t.muted;
      left.push({
        id: `tb-tab-${tab.id}`,
        tab,
        text: h_flex().gap(5).items_center()
          .when(i === to && to < from, (el) => el.child(bar(fg)))
          .child(`${tab.index}`)
          .when(tab.zoomed, (el) => el.child("⤢"))
          .child(div().max_w(220).truncate().child(tabLabel(tab, allPanes)))
          .when(Boolean(alert) && !tab.active, (el) => el.child(div().size(6).rounded(3).bg(alert)))
          .when(i === to && to > from, (el) => el.child(bar(fg))),
        bg: lifted ? t.chrome : tab.active ? t.accent : t.raised,
        fg,
      });
    });

    const panels = [
      { id: "tb-files", text: "Files", onClick: () => this.togglePanel("files") },
      { id: "tb-changes", text: "Changes", onClick: () => this.togglePanel("changes") },
    ];
    const time = { id: "tb-time", text: `${pad(now.getHours())}:${pad(now.getMinutes())}`, bg: t.raised, fg: t.foreground };
    const date = { id: "tb-date", text: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, bg: t.accent, fg: t.accent_foreground };

    // The terminal font (Maple Mono NF), as tmux draws its status line in it.
    const row = h_flex().id("tmux-bar").size_full().items_center().bg(t.chrome)
      .font_family(settings()?.font ?? "Maple Mono NF").text_size(13)
      .on_window_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d) return;
        if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
        if (!d.moved && Math.abs(e.position.x - d.x) > 4) { d.moved = true; cx.notify(); }
        if (d.over && !inside(e.position, d.overBounds)) { d.over = null; cx.notify(); }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        const target = tabs.findIndex((tab) => tab.id === d.over);
        if (!d.moved) run("tab.select", { id: d.id });
        else if (target >= 0 && d.over !== d.id) run("tab.move", { id: d.id, index: target + 1 });
        cx.notify();
      });
    // Like the tmux theme: each window opens with a notch and closes with an arrow.
    const [session, ...windows] = left;
    row.child(segment(session.id, session.text, session.bg, session.fg));
    row.child(arrow("right", session.bg, t.chrome));
    // Windows scroll sideways between the fixed session and right side; one child per tab,
    // so scroll_to_item(index) can bring the active tab into view when it changes.
    const active = tabs.find((tab) => tab.active)?.id ?? null;
    if (active !== this.revealed) {
      this.revealed = active;
      const at = tabs.findIndex((tab) => tab.id === active);
      if (at >= 0) this.scroll.scroll_to_item(at);
    }
    row.child(h_flex().id("tb-tabs").flex_basis(0).flex_grow(1).flex_shrink(1).min_w(0).h(H).overflow_x_scroll().track_scroll(this.scroll)
      .children(windows.map((s) => h_flex().flex_none()
        .child(arrow("right", t.chrome, s.bg))
        .child(this.tabSegment(s))
        .child(arrow("right", s.bg, t.chrome)))));
    // The right side keeps its width; the tab strip gives way to it.
    const right = h_flex().flex_none().items_center();
    for (const p of panels) {
      right.child(arrow("left", t.raised, t.chrome));
      right.child(segment(p.id, p.text, t.raised, t.muted, p.onClick));
      right.child(arrow("right", t.raised, t.chrome));
    }
    right.child(arrow("left", time.bg, t.chrome));
    right.child(segment(time.id, time.text, time.bg, time.fg));
    right.child(arrow("left", date.bg, time.bg));
    right.child(segment(date.id, date.text, date.bg, date.fg));
    return row.child(right);
  }
}
