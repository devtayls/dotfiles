// Drag a sidebar section (Spaces, Agents, Pull requests) by its heading to reorder the sections.
// Shared by my-side and prs (each keeps a copy: mods can't import each other). The drag lives in
// shared state so a heading in one mod can drop onto a heading in the other; the drop rewrites
// the order of `sidebar-lists` in the personal layout, so it sticks.
import { div } from "gpui-kit";
import { layout, run, shared, setShared } from "herdr";

const KEY = "section-drag";
const LIST = "sidebar-lists";

function sections() {
  const find = (n) => n?.id === LIST ? n : (n?.children ?? []).map(find).find(Boolean);
  return (find(layout())?.children ?? []).map((c) => c.id);
}

// Moves section `from` to where `to` is: after it when moving down, before it when moving up.
function moveSection(from, to) {
  const tree = JSON.parse(JSON.stringify(layout()));
  const find = (n) => n?.id === LIST ? n : (n?.children ?? []).map(find).find(Boolean);
  const kids = find(tree)?.children;
  const fi = kids?.findIndex((c) => c.id === from) ?? -1;
  const ti = kids?.findIndex((c) => c.id === to) ?? -1;
  if (fi < 0 || ti < 0) return;
  kids.splice(ti, 0, kids.splice(fi, 1)[0]);
  run("layout.set", { layout: tree });
}

// Adds the drag to a heading element (it needs an id). `view` holds the press between events.
export function draggableSection(el, id, view) {
  return el
    .on_mouse_down("left", (e) => { view.sectionPress = { y: e.position.y }; })
    .on_mouse_move(() => {
      const d = shared(KEY);
      if (d && d.over !== id) setShared(KEY, { ...d, over: id });
    })
    .on_window_mouse_move((e) => {
      if (e.pressed_button !== "left") {
        view.sectionPress = null;
        if (shared(KEY)?.from === id) setShared(KEY, null);
        return;
      }
      const p = view.sectionPress;
      if (p && !shared(KEY) && Math.abs(e.position.y - p.y) > 4) {
        view.sectionDragged = true;
        setShared(KEY, { from: id, over: id });
      }
    })
    .on_window_mouse_up("left", (_e, cx) => {
      view.sectionPress = null;
      // The click (fold) that may follow this release reads the flag first; then forget it.
      if (view.sectionDragged) cx.timer.after(100, () => { view.sectionDragged = false; });
      const d = shared(KEY);
      if (d?.from !== id) return;
      setShared(KEY, null);
      if (d.over && d.over !== id) moveSection(id, d.over);
    });
}

// True once if a drag just ended on this heading, so its click (fold) can be skipped.
export function consumeDrag(view) {
  const dragged = Boolean(view.sectionDragged);
  view.sectionDragged = false;
  return dragged;
}

// While another section is dragged over this heading: "top" or "bottom", the side it lands on.
export function dropEdge(id) {
  const d = shared(KEY);
  if (!d || d.over !== id || d.from === id) return null;
  const order = sections();
  return order.indexOf(d.from) < order.indexOf(id) ? "bottom" : "top";
}

export function isDraggedSection(id) {
  return shared(KEY)?.from === id;
}

// The drop line on a heading: a 2px accent rule over the edge the section will land on
// (overlaid, so the heading doesn't change height while dragging).
export function withDropEdge(el, id, color) {
  const edge = dropEdge(id);
  if (!edge) return el;
  const line = div().absolute().left(0).right(0).h(2).rounded(1).bg(color);
  return el.relative().child(edge === "top" ? line.top(0) : line.bottom(0));
}
