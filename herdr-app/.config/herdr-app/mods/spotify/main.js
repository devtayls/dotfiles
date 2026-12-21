// Now playing in the Spotify desktop app, as a record sleeve: the cover fills the card,
// the track sits on a shade at its foot, a hairline along the bottom edge is the progress.
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { v_flex } from "gpui-base";
import { exec, theme, home, layout, window, run, readTextFile } from "herdr";

const POLL_MS = 3000;
const HIDDEN_EVERY = 3; // polls while the window is hidden: every 3rd tick
const BLOCK = 200; // fallback until the layout reports the block's px
const MARGIN = 6;
const SIDEBAR_BORDER = 1;
const COLUMN = "sidebar-lists";
const DRAG_SLOP = 5;
const INK = "#ffffff";
const INK_SOFT = "#ffffffb3";

// Fields are tab-separated; "" means Spotify isn't running (asking would launch it).
const NOW_PLAYING = `
if application "Spotify" is not running then return ""
tell application "Spotify"
  try
    set t to current track
    return (player state as text) & tab & (id of t) & tab & (name of t) & tab & (artist of t) & tab & (player position) & tab & ((duration of t) / 1000) & tab & (artwork url of t)
  on error
    return "stopped"
  end try
end tell`;

// Album art is cached under data/spotify/ (image() only reads below ~/.config/herdr-app),
// named by track id so a new track never shows the last one's cover.
// Then it regenerates the `spotify` theme from the cover, which re-applies itself only while
// `spotify` is the current theme (dots/.local/bin/spotify-theme); its errors go to its log.
const CACHE_ARTWORK = `dir="$1"; id="$2"; url="$3"; f="$dir/$id.jpg"
mkdir -p "$dir"
[ -s "$f" ] || { curl -fsSL --max-time 5 -o "$f.tmp" "$url" && mv "$f.tmp" "$f"; } || exit
find "$dir" -name '*.jpg' ! -name "$id.jpg" -delete
retheme="$HOME/.local/bin/spotify-theme"; log="$HOME/.local/state/theme/spotify-theme.log"
[ -x "$retheme" ] || exit 0
mkdir -p "\${log%/*}"; echo "$(date '+%F %T') mod: $id" >> "$log"
"$retheme" "$f" >/dev/null 2>>"$log" || true`;

const HINTS = {
  closed: "Spotify closed · click to open",
  stopped: "Nothing playing",
  denied: "Allow Herdr → Spotify in System Settings › Privacy › Automation",
  error: "Couldn't reach Spotify",
};

const tell = (command) => exec("osascript", ["-e", `tell application "Spotify" to ${command}`]);
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();

async function nowPlaying() {
  const r = await exec("osascript", ["-e", NOW_PLAYING], { timeout: 4000 });
  // -1743: macOS Automation permission for Herdr → Spotify was denied.
  if (r.code !== 0) return { status: /-1743/.test(r.stderr) ? "denied" : "error" };
  const out = r.stdout.trim();
  if (!out) return { status: "closed" };
  if (out === "stopped") return { status: "stopped" };
  const [state, id, name, artist, position, duration, artUrl] = out.split("\t");
  return { status: state, id, name, artist, position: Number(position), duration: Number(duration), artUrl, at: Date.now() };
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

// image() has no "cover" fit, so the art is drawn as a square as wide as the card and
// centre-cropped by the card's overflow; that needs the sidebar's width up front.
const cardWidth = () => (findNode(layout(), "sidebar")?.size?.px ?? 268) - 2 * SIDEBAR_BORDER - 2 * MARGIN;
// Dragging the divider above the block resizes it to px, so the crop follows.
const cardHeight = () => (findNode(layout(), "spotify")?.size?.px ?? BLOCK) - 2 * MARGIN;

const LABELS = { spaces: "Spaces", agents: "Agents", "pull-requests": "PRs" };
const label = (id) => LABELS[id] ?? id;

// Where each visible block of the sidebar column sits, top to bottom, in window px.
// Herdr doesn't expose block bounds, so they're rebuilt from the layout: px blocks are
// fixed, weight blocks share what's left. The weight unit is solved from this card's
// measured box (`own`) against the column's top, or its bottom (from window.json's
// height) when nothing above is weighted.
function columnSlots(own, windowHeight) {
  const tree = layout();
  const kids = (findNode(tree, COLUMN)?.children ?? []).filter((k) => !k.hidden);
  const pad = tree.padding ?? 0;
  const top = pad + SIDEBAR_BORDER + (findNode(tree, "sidebar-top")?.size?.px ?? 0);
  const bottom = windowHeight && windowHeight - pad - SIDEBAR_BORDER - (findNode(tree, "sidebar-footer")?.size?.px ?? 0);
  const at = kids.findIndex((k) => k.id === "spotify");
  const px = (k) => k.size?.px ?? 0;
  const weight = (k) => (k.size?.px != null ? 0 : k.size?.weight ?? 1);
  const sum = (list, f) => list.reduce((n, k) => n + f(k), 0);
  const above = kids.slice(0, at);
  const below = kids.slice(at + 1);
  let unit = 0;
  if (sum(above, weight) > 0) unit = (own.y - top - sum(above, px)) / sum(above, weight);
  else if (bottom && sum(below, weight) > 0) unit = (bottom - own.y - own.height - sum(below, px)) / sum(below, weight);
  let y = own.y - sum(above, px) - unit * sum(above, weight);
  return kids.map((k) => {
    const h = k.id === "spotify" ? own.height : px(k) + unit * weight(k);
    const slot = { id: k.id, top: y, bottom: y + h };
    y += h;
    return slot;
  });
}

// Where a drop at `pointerY` would put the card: the index among the other visible
// blocks it would sit before, and a label for it. Null when it would stay put.
function dropTarget(slots, pointerY) {
  const others = slots.filter((s) => s.id !== "spotify");
  const index = others.filter((s) => (s.top + s.bottom) / 2 < pointerY).length;
  const current = slots.findIndex((s) => s.id === "spotify");
  if (index === current) return null;
  return {
    before: others[index]?.id ?? null,
    text: index === 0 ? `↑ Above ${label(others[0].id)}` : `${index < current ? "↑" : "↓"} Below ${label(others[index - 1].id)}`,
  };
}

// layout.set saves the new order to the layout file, so it survives restarts.
function moveBefore(beforeId) {
  const tree = JSON.parse(JSON.stringify(layout()));
  const kids = findNode(tree, COLUMN)?.children;
  const at = kids?.findIndex((k) => k.id === "spotify") ?? -1;
  if (at < 0) return;
  const [me] = kids.splice(at, 1);
  const to = beforeId ? kids.findIndex((k) => k.id === beforeId) : kids.length;
  kids.splice(to < 0 ? kids.length : to, 0, me);
  run("layout.set", { layout: tree });
}

export default class Spotify extends View {
  init(_props, cx) {
    this.track = null;
    this.last = null;
    this.art = null;
    this.seeks = 0;
    this.barKey = null;
    this.drag = null; // { y, moved, target }: a press on the card, until release
    this.windowHeight = null;
    this.ticks = 0;
    this.poll(cx);
    // Hidden, the card isn't seen but the `spotify` theme still follows the cover, so
    // keep asking, just less often.
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible !== false || ++this.ticks % HIDDEN_EVERY === 0) this.poll(cx);
    });
  }

  poll(cx) {
    cx.spawn(async (cx) => {
      const track = await nowPlaying();
      const prev = this.track;
      // A jump from where playback should be is a seek: restart the progress animation.
      if (track.id && prev?.id === track.id && prev.status === "playing") {
        const expected = prev.position + (track.at - prev.at) / 1000;
        if (Math.abs(expected - track.position) > 2.5) this.seeks++;
      }
      if (track.id) {
        this.last = track;
        if (track.id !== this.art?.id) this.cacheArt(track, cx);
      }
      this.track = track;
      cx.notify();
    });
  }

  cacheArt(track, cx) {
    const key = track.id.replace(/\W/g, "_");
    this.art = { id: track.id, path: null };
    cx.spawn(async (cx) => {
      const r = await exec("bash", ["-c", CACHE_ARTWORK, "spotify", `${home()}/.config/herdr-app/data/spotify`, key, track.artUrl], { timeout: 30000 });
      if (r.code === 0 && this.art?.id === track.id) this.art.path = `data/spotify/${key}.jpg`;
      cx.notify();
    });
  }

  // The hairline runs natively: while playing its target is the full width, reached over
  // the rest of the track. A new element (track, seek, resize) first draws at the current
  // position, then a moment later aims at the end, since only later changes animate.
  progress(track, w, cx) {
    const playing = track.status === "playing";
    const elapsed = Math.min(track.duration, track.position + (playing ? (Date.now() - track.at) / 1000 : 0));
    const done = track.duration ? elapsed / track.duration : 0;
    const key = `${track.id}-${this.seeks}-${w}`;
    const fresh = key !== this.barKey;
    if (fresh) {
      this.barKey = key;
      cx.timer.after(80, (cx) => cx.notify());
    }
    const running = playing && !fresh;
    return div().id(`spotify-bar-${key}`).absolute().left(0).bottom(0).h(2).bg(INK)
      .w(running ? w : w * done)
      .transition("width", { duration: running ? Math.max(1, (track.duration - elapsed) * 1000) : 300, easing: "linear" });
  }

  // A press that moves more than DRAG_SLOP is a drag; otherwise its release is a click.
  // While dragging, the card names where it would land; the release moves it there.
  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
    if (!d.moved) {
      if (Math.abs(e.position.y - d.y) < DRAG_SLOP) return;
      d.moved = true;
      this.loadWindowHeight(cx);
    }
    const sidebarRight = (layout().padding ?? 0) + (findNode(layout(), "sidebar")?.size?.px ?? 268);
    const target = e.position.x > sidebarRight ? null : dropTarget(columnSlots(e.bounds, this.windowHeight), e.position.y);
    if (target?.text !== d.target?.text) { d.target = target; cx.notify(); }
  }

  dragEnd(onClick, cx) {
    const d = this.drag;
    this.drag = null;
    if (d && !d.moved) onClick();
    else if (d?.target) moveBefore(d.target.before);
    cx.notify();
  }

  // window.json is where Herdr saves the window frame; [x, y, width, height].
  loadWindowHeight(cx) {
    cx.spawn(async () => {
      const text = await readTextFile(`${home()}/.config/herdr-app/window.json`).catch(() => null);
      const height = text && JSON.parse(text)?.bounds?.[3];
      if (height) this.windowHeight = height;
    });
  }

  render(cx) {
    const t = theme();
    const track = this.track;
    const w = cardWidth();
    const h = cardHeight();
    const side = Math.max(w, h);
    const live = Boolean(track?.id);
    const shown = live ? track : this.last;
    const paused = !live || track.status !== "playing";
    const onClick = live ? () => tell("playpause").then(() => this.poll(cx)) : () => exec("open", ["-a", "Spotify"]);

    const art = this.art?.path;
    const dragging = Boolean(this.drag?.moved);
    const card = div().id("spotify").relative().overflow_hidden().rounded(12).bg(t.raised).cursor_pointer()
      .border_1().border_color(dragging ? t.accent : "#00000000")
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.drag = { y: e.position.y, moved: false, target: null };
      });
    const root = div().id("spotify-block").size_full().p(MARGIN)
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.drag && this.dragEnd(onClick, cx));

    // Folded to the rail: just the cover.
    if (w < 120) {
      return root.child(card.size(w).when(Boolean(art), (el) => el.child(image(art).size(w).opacity(paused ? 0.5 : 1))));
    }

    return root.child(card.w(w).h(h)
      .when(Boolean(art), (el) => el.child(image(art).absolute().left(-(side - w) / 2).top(-(side - h) / 2).size(side)
        .opacity(paused ? 0.45 : 1).transition("opacity", 400)))
      // The shade: clear over the cover's upper part, dark at its foot.
      .child(div().absolute().left(0).bottom(0).w(w).h(h * 0.6)
        .child(globalThis.window.paint_path(RECT(), Background.linear_gradient(180, "#00000000", "#000000d9")).absolute().top(0).left(0).size_full()))
      .when(live && paused, (el) => el.child(div().absolute().size_full().flex().items_center().justify_center()
        .child(svg("mods/spotify/icons/play.svg").size(30).text_color(INK))))
      .child(v_flex().absolute().left(0).bottom(0).w(w).px(14).pb(14).gap(2)
        .child(div().truncate().text_size(15).font_semibold().text_color(INK).child(shown?.name ?? "Spotify"))
        .child(div().truncate().text_size(12).text_color(INK_SOFT).child(live ? track.artist : HINTS[track?.status] ?? "")))
      .when(live, (el) => el.child(this.progress(track, w, cx)))
      .when(dragging, (el) => el.child(div().absolute().size_full().flex().items_center().justify_center().bg("#00000066")
        .child(div().px(12).py(6).rounded(8).bg(t.accent).text_color(t.accent_foreground).text_size(13).font_semibold()
          .child(this.drag.target?.text ?? "Drag to move")))));
  }
}
