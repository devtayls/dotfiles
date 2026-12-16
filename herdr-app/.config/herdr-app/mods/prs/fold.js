// Shared by my-agents, flat-spaces and prs (each keeps a copy: mods can't import each other).
import { layout, run } from "herdr";

export function findNode(id, node = layout()) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(id, child);
    if (found) return found;
  }
  return null;
}

// Fold the sidebar block `id` down to its header (`headerPx` tall), or unfold it.
// findNode(id).size is the block's current size including your clicks/drags:
// { weight: n } while it shares the column, { px: n } once something pinned it.
// Resize with run("layout.resize", { id, px }) or run("layout.resize", { id, weight }).
export function isFolded(id, headerPx) {
  const px = findNode(id)?.size?.px;
  return px != null && px <= headerPx + 1;
}

export function toggleFold(id, headerPx) {
  const node = findNode(id);
  if (!node) return;
  const key = `fold-weight:${id}`;
  if (isFolded(id, headerPx)) {
    run("layout.resize", { id, weight: Number(localStorage.getItem(key)) || 1 });
  } else {
    if (node.size?.weight) localStorage.setItem(key, String(node.size.weight));
    run("layout.resize", { id, px: headerPx });
  }
}
