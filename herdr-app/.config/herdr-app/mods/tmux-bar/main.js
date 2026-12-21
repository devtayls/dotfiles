// A tmux-style status line: space as the session, its tabs as windows, a clock on the right.
import { View, div, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, layout, run, theme, settings, home, readTextFile, shared, setShared, checking } from "herdr";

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

// Where a tab dropped above the bar joins the shown tab: "left", "right", "up" or "down" of the
// focused pane. Herdr doesn't tell mods where panes are, so the drop is given as a fraction of
// the work area above the bar: fx 0 = its left edge, 1 = its right; fy 0 = the window top, 1 = the bar.
// A drop within 20% of an edge splits toward that edge (just above the bar means "down");
// anywhere in the middle means "right", the usual split, so a loose drop doesn't flip sides.
function splitZone(fx, fy) {
  const edges = { left: fx, right: 1 - fx, up: fy, down: 1 - fy };
  const [side, distance] = Object.entries(edges).sort((a, b) => a[1] - b[1])[0];
  return distance < 0.2 ? side : "right";
}

const ARROWS = { left: "←", right: "→", up: "↑", down: "↓" };

// Polls a live condition until it holds (a parked terminal gone, a kept one shown), up to ~2s.
async function waitFor(cx, cond) {
  for (let i = 0; i < 40; i++) {
    const v = cond();
    if (v) return v;
    await cx.sleep(50);
  }
  return null;
}

// Moves a running terminal to a new place: Herdr has no "move pane", so take its pane away
// (it keeps running) and give it a new one. `place` is "tab", "right" or "down"; right and down
// are beside the focused pane, which `beforeKeep` can change once the terminal is parked.
async function moveTerminal(cx, terminal, place, beforeKeep) {
  run("terminal.park", { terminal });
  if (!(await waitFor(cx, () => !panes().some((p) => p.terminal === terminal)))) return null;
  beforeKeep?.();
  run("terminal.keep", { terminal, place });
  return waitFor(cx, () => panes().find((p) => p.terminal === terminal));
}

export default class TmuxBar extends View {
  init(_props, cx) {
    this.tmux = { key: null, colors: null }; // the current theme's tmux colours, null when it has none
    this.scroll = ScrollHandle.new();
    this.revealed = null; // the active tab last scrolled into view
    cx.timer.every(20000, (cx) => cx.notify());
  }

  // Herdr's colours, overridden by the tmux theme of the same name once it has loaded.
  // Keyed on Herdr's palette too: a generated theme (spotify) is rewritten under the same name.
  colors(cx) {
    const name = themeName();
    const base = theme();
    // Palette only: theme() also carries status colours that may change on their own.
    const key = name && [name, base.background, base.foreground, base.ansi1, base.ansi4].join(" ");
    if (key && key !== this.tmux.key) {
      this.tmux = { key, colors: null };
      cx.spawn(async (cx) => {
        const text = await readTextFile(`${home()}/.config/tmux/themes/${name}.conf`).catch(() => null);
        if (this.tmux.key === key) this.tmux.colors = text ? parseTmuxTheme(text) : null;
        cx.notify();
      });
    }
    return { ...base, ...(key ? this.tmux.colors : null) };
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

  // Every terminal of another tab joins the shown one beside its focused pane. Keep can only
  // place right or down, so left and up place there and then swap.
  mergeTab(tabId, zone, cx) {
    const terminals = panes().filter((p) => p.tab === tabId && p.terminal).map((p) => p.terminal);
    const place = zone === "left" || zone === "right" ? "right" : "down";
    cx.spawn(async (cx) => {
      for (const terminal of terminals) {
        const pane = await moveTerminal(cx, terminal, place);
        if (pane && (zone === "left" || zone === "up")) run("pane.swap", { pane: pane.pane, direction: zone });
      }
    });
  }

  // A pane dragged by its split-handle onto the bar becomes a tab of its own.
  splitOut(drag, cx) {
    cx.spawn(async (cx) => {
      const pane = await moveTerminal(cx, drag.terminal, "tab");
      // Keep names the tab after the terminal ("t38"); go back to Herdr's own naming.
      if (pane) run("tab.rename", { id: pane.tab, name: "" });
    });
  }

  // A pane dragged by its split-handle onto another pane's footer: swap the two, or move it
  // beside that pane. Keep only places right, so "left" places right and then swaps.
  rearrange(drag, cx) {
    if (drag.zone === "swap") {
      run("pane.swap", { pane: drag.pane, target: drag.target });
      return;
    }
    cx.spawn(async (cx) => {
      const pane = await moveTerminal(cx, drag.terminal, "right", () => run("pane.focus", { pane: drag.target }));
      if (pane && drag.zone === "left") run("pane.swap", { pane: pane.pane, direction: "left" });
    });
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
    // Share the bar's palette so split-handle matches it. Only on change, and after this render:
    // setting shared state re-renders every mod, so setting it mid-render would loop.
    const palette = { chrome: t.chrome, accent: t.accent, accent_foreground: t.accent_foreground, raised: t.raised, muted: t.muted };
    const key = JSON.stringify(palette);
    if (key !== this.published && !checking()) {
      this.published = key;
      cx.timer.after(0, () => setShared("tmux-bar.palette", palette));
    }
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
        // A pane's split-handle is being dragged: light up the bar while it's over it.
        if (shared("split-drag")) {
          // The bar is always shown, unlike the footer that started the drag: it ends stray drags.
          if (e.pressed_button !== "left") { setShared("split-drag", null); this.splitOver = false; cx.notify(); }
          const over = e.pressed_button === "left" && inside(e.position, e.bounds);
          if (over !== Boolean(this.splitOver)) { this.splitOver = over; cx.notify(); }
        }
        const d = this.drag;
        if (!d) return;
        if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
        if (!d.moved && Math.abs(e.position.x - d.x) > 4) { d.moved = true; cx.notify(); }
        if (d.over && !inside(e.position, d.overBounds)) { d.over = null; cx.notify(); }
        // Above the bar, a tab other than the shown one would join it as a split.
        const zone = d.moved && d.id !== active && e.local_position.y < 0
          ? splitZone(e.local_position.x / e.bounds.width, e.position.y / e.bounds.y) : null;
        if (zone !== d.zone) { d.zone = zone; cx.notify(); }
      })
      .on_window_mouse_up("left", (e, cx) => {
        const split = shared("split-drag");
        if (split) {
          setShared("split-drag", null);
          this.splitOver = false;
          if (e.bounds && inside(e.position, e.bounds)) this.splitOut(split, cx);
          // The footer it was over may have hidden since, so check the release against its last rect.
          else if (split.target && inside(e.position, split.rect)) this.rearrange(split, cx);
        }
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        const target = tabs.findIndex((tab) => tab.id === d.over);
        if (!d.moved) run("tab.select", { id: d.id });
        else if (d.zone) this.mergeTab(d.id, d.zone, cx);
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
    // What letting go will do, while a tab or a pane is being dragged between the two.
    const split = shared("split-drag");
    const paneHint = { swap: "swap ⇄", left: "beside ←", right: "beside →" }[split?.target ? split.zone : ""];
    const hint = drag?.zone ? `split ${ARROWS[drag.zone]}`
      : split ? (this.splitOver ? "new tab ⤓" : paneHint ?? "drop on bar → tab · on a pane → move") : null;
    if (hint) {
      const lit = Boolean(drag?.zone || this.splitOver || paneHint);
      right.child(arrow("left", lit ? t.accent : t.raised, t.chrome));
      right.child(segment("tb-hint", hint, lit ? t.accent : t.raised, lit ? t.accent_foreground : t.muted));
      right.child(arrow("right", lit ? t.accent : t.raised, t.chrome));
    }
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
