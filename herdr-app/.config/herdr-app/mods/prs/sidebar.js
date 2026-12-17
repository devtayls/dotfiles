import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props } from "herdr";
import { toggleFold, isFolded } from "./fold.js";
import { draggableSection, consumeDrag, withDropEdge } from "./section-drag.js";
import { comparePriority } from "./github.js";
import { step, queueFor, stackGroups, layerWaitingOn, visualAsks, fixable } from "./steps.js";
import { CLAUDE_ICON, agentOnPr, showTab } from "./claude.js";
import { store } from "./store.js";
import { ago, tone, actionButton, badge, gateStrip, titleText, TEXT } from "./ui.js";
import { readiness } from "./sheet.js";
import { mergesThroughQueue } from "./actions.js";

const ICON = (name) => `mods/prs/icons/${name}.svg`;

export function icon(t, name, toneName, size = 13, spin = false) {
  const el = svg(ICON(name)).size(size).flex_none().text_color(tone(t, toneName));
  return spin ? el.spin(900) : el;
}

export const SIDEBAR_TABS = [
  { id: "mine", label: "Mine", icon: "pr" },
  { id: "reviews", label: "Review", icon: "eye" },
];

const VISUAL_ICONS = { storybook: "book", playwright: "drama" };
const VISUAL_COLORS = { storybook: "#FF4785" };

export function stat(t, iconName, text, toneName = "dim") {
  return h_flex().gap(3).flex_none().items_center().child(icon(t, iconName, toneName, 11)).child(div().text_size(TEXT.meta).text_color(tone(t, toneName)).child(text));
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function tipStat(t, iconName, count, toneName, tip) {
  return h_flex().gap(3).flex_none().items_center().tooltip(tip).child(icon(t, iconName, toneName, 11)).child(div().text_size(TEXT.meta).text_color(tone(t, toneName)).child(String(count)));
}

function botApprovalStat(t, count) {
  return tipStat(t, "bot-approved", count, "ok", `Approved by ${plural(count, "bot")}`);
}

function reviewerStats(t, reviewers) {
  if (!reviewers) return [];
  return [
    reviewers.humanApproved > 0 && tipStat(t, "approved", reviewers.humanApproved, "ok", `Approved by ${plural(reviewers.humanApproved, "person", "people")}`),
    reviewers.botApproved > 0 && botApprovalStat(t, reviewers.botApproved),
    reviewers.humanReviewed > 0 && tipStat(t, "comment", reviewers.humanReviewed, "warn", `Reviewed without approving by ${plural(reviewers.humanReviewed, "person", "people")}`),
    reviewers.botReviewed > 0 && tipStat(t, "bot", reviewers.botReviewed, "dim", `Reviewed by ${plural(reviewers.botReviewed, "bot")}`),
  ].filter(Boolean);
}

export function progressBar(t, run) {
  if (!run?.checks?.total) return null;
  const done = run.checks.passed + run.checks.failed;
  return h_flex()
    .w_full()
    .h(3)
    .rounded(2)
    .overflow_hidden()
    .bg(t.border)
    .child(div().h_full().w(`${Math.round((done / run.checks.total) * 100)}%`).bg(run.checks.failed ? tone(t, "bad") : tone(t, "run")));
}

export function foldHeader(view, t, id, label, count, right) {
  const folded = view.isFolded(id);
  return h_flex()
    .id(`prs-fold-${id}`)
    .px(6)
    .pt(9)
    .pb(3)
    .gap(4)
    .items_center()
    .cursor_pointer()
    .on_click((_e, cx) => view.toggleFold(id, cx))
    .child(icon(t, folded ? "chevron-right" : "chevron-down", "dim", 11))
    .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(label.toUpperCase()))
    .when(count !== null && count !== undefined, (el) => el.child(div().text_size(10.5).text_color(t.dim).child(String(count))))
    .child(div().flex_1())
    .when(Boolean(right), (el) => el.child(right));
}

export function nextFor(view, pr, group) {
  const trunk = view.trunk;
  const entry = queueFor(pr, group, trunk);
  let next = step(pr, entry, trunk);
  const waitingOn = next.ready && group && group.members.length > 1 ? layerWaitingOn(group, pr, trunk) : null;
  if (waitingOn) next = { icon: "hourglass", tone: "warn", label: `Waiting on #${waitingOn} below` };
  return { next, entry };
}

export function gatesFor(view, pr, group, scope = "mine") {
  const { gates } = readiness(pr, null, { queueBased: mergesThroughQueue(pr) });
  if (scope !== "mine") return gates;
  const { next, entry } = nextFor(view, pr, group);
  if (!entry) return gates;
  return gates.map((gate) => (gate.id === "queue" ? { ...gate, state: next.tone === "dim" ? "warn" : next.tone, sub: next.label } : gate));
}

export function needsYou(view, pr, group) {
  if (!pr.mine) return false;
  const { next, entry } = nextFor(view, pr, group);
  return pr.isDraft || visualAsks(pr).length > 0 || Boolean(next.requeue) || fixable(pr) || Boolean(next.behind) || Boolean(next.ready && !entry);
}

export function workRank(view, pr, group) {
  if (!pr.mine) return 0;
  const { next, entry } = nextFor(view, pr, group);
  if (next.requeue) return 7;
  if (pr.mergeable === "CONFLICTING" || pr.mergeState === "DIRTY" || pr.checks.failed > 0 || pr.reviewDecision === "CHANGES_REQUESTED") return 6;
  if (pr.threads.total > 0) return 5;
  if (visualAsks(pr).length > 0) return 4;
  if (next.behind) return 3;
  if (next.ready && !entry) return 2;
  return pr.isDraft ? 1 : 0;
}

const QUEUE_DONE = ["Merged", "Failed", "Cancelled"];

export function inQueue(view, pr, group) {
  const { entry } = nextFor(view, pr, group);
  return entry ? !QUEUE_DONE.includes(entry.state) : Boolean(pr.queue?.active);
}

export function splitByNeed(view, groups) {
  const needs = groups.filter((group) => group.members.some((member) => needsYou(view, member.pr, group)));
  const queued = groups.filter((group) => !needs.includes(group) && group.members.some((member) => inQueue(view, member.pr, group)));
  return [
    { id: "needs", label: "Needs you", groups: needs },
    { id: "queue", label: "Enqueued", groups: queued },
    { id: "waiting", label: "Waiting on others", groups: groups.filter((group) => !needs.includes(group) && !queued.includes(group)) },
  ].filter((part) => part.groups.length);
}

export const isQuiet = (view, part, pr, group) => part.id === "waiting" || (part.id === "needs" && !needsYou(view, pr, group));

export function priorityBadge(t, pr) {
  const chip = pr.priority?.chip;
  return chip ? badge(t, chip.label, chip.points > 0 ? "ok" : "dim") : null;
}

const AGENT_STATUS = {
  working: { label: "working", tone: "run" },
  blocked: { label: "needs you", tone: "warn" },
  done: { label: "done", tone: "ok" },
  idle: { label: "idle", tone: "dim" },
};

function agentGlyph(t, agent, size) {
  const path = agent.program?.icon;
  if (!path) return image(CLAUDE_ICON).size(size);
  return agent.program.tint ? svg(path).size(size).text_color(agent.program.color ?? t.foreground) : image(path).size(size);
}

const reviewRunning = (pr) => Object.values(store().runs).some((run) => run.kind === "review" && run.status === "running" && run.repo === pr.repo && run.number === pr.number);

function workChips(t, pr) {
  const chips = [];
  const agent = agentOnPr(pr);
  if (agent) {
    const look = AGENT_STATUS[agent.status] ?? AGENT_STATUS.idle;
    chips.push(div()
      .id(`prs-agent-${pr.repo}-${pr.number}`)
      .relative()
      .size(16)
      .flex_none()
      .cursor_pointer()
      .tooltip(`${agent.program?.name ?? "Agent"} ${look.label} in ${agent.tab_name}. Click to open it.`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        showTab({ space: agent.space, tab: agent.tab });
      })
      .child(h_flex().absolute().top(0).left(0).size(16).items_center().justify_center().child(agentGlyph(t, agent, 10)))
      .when(agent.status === "working", (el) => el.child(div().absolute().top(0).left(0).child(icon(t, "spinner", look.tone, 16, true))))
      .when(agent.status === "blocked" || agent.status === "done", (el) => el.child(div().absolute().right(-1).bottom(-1).size(6).rounded(3).border_1().border_color(t.chrome).bg(tone(t, look.tone)))));
  }
  if (reviewRunning(pr)) {
    chips.push(h_flex()
      .id(`prs-reviewing-${pr.repo}-${pr.number}`)
      .gap(3)
      .flex_none()
      .items_center()
      .tooltip("A headless agent review is running on this PR.")
      .child(icon(t, "spinner", "info", 10, true))
      .child(div().text_size(TEXT.meta).text_color(tone(t, "info")).child("Reviewing")));
  }
  return chips;
}

export function rowButtons(view, t, pr, { scope, next, entry, group, plain = false }) {
  const buttons = [];
  if (scope !== "mine" || !next) return buttons;
  for (const ask of visualAsks(pr)) buttons.push(actionButton(t, `prs-b-vis-${pr.number}-${ask.type}`, VISUAL_ICONS[ask.type] ?? "eye", `Approve ${ask.type} changes: ${ask.summary}`, () => view.act("openUrl", { ...pr, url: ask.url }), "warn", { plain, color: VISUAL_COLORS[ask.type] ?? null }));
  if (pr.isDraft && pr.mine) buttons.push(actionButton(t, `prs-b-ready-${pr.number}`, "pr", "Mark ready for review", () => view.act("markReady", pr), "ok", { plain }));
  if (next.ready && (!group || group.members.length === 1) && !entry) buttons.push(actionButton(t, `prs-b-merge-${pr.number}`, "merged", mergesThroughQueue(pr) ? "Send to queue…" : "Merge…", () => view.act("merge", pr), "ok", { plain }));
  if (next.requeue) buttons.push(actionButton(t, `prs-b-again-${pr.number}`, "merged", mergesThroughQueue(pr) ? "Send to queue again…" : "Merge again…", () => view.act("merge", pr), "ok", { plain }));
  if (next.behind && pr.mine) buttons.push(actionButton(t, `prs-b-update-${pr.number}`, "refresh", "Update branch", () => view.act("updateBranch", pr), "info", { plain }));
  if (fixable(pr) && !agentOnPr(pr)) buttons.push(actionButton(t, `prs-b-fix-${pr.number}`, "wrench", "Fix with Claude", () => view.act("fix", pr), "merged", { plain }));
  return buttons;
}

export function statusLine(view, t, pr, { scope = "mine", group = null, buttons = true, number = null, priorityChip = true } = {}) {
  const { next, entry } = scope === "mine" ? nextFor(view, pr, group) : { next: null, entry: null };
  const reviewing = scope !== "mine";
  const ci = !reviewing && pr.checks.failed ? stat(t, "fail", `${pr.checks.passed}/${pr.checks.total}`, "bad") : null;
  const priority = scope !== "mine" && priorityChip ? priorityBadge(t, pr) : null;
  return h_flex()
    .gap(7)
    .items_center()
    .when(scope === "mine", (el) => el.flex_wrap())
    .when(Boolean(number), (el) => el.child(div().flex_none().text_size(TEXT.meta).text_color(t.dim).child(number)))
    .when(Boolean(next), (el) => el.child(div().flex_none().text_size(TEXT.chip).text_color(tone(t, next.tone)).child(next.label)))
    .when(Boolean(priority), (el) => el.child(priority))
    .when(scope !== "mine", (el) => el.child(div().min_w(0).flex_shrink_1().truncate().text_size(TEXT.meta).text_color(t.dim).child(`@${pr.author} · ${ago(pr.createdAt)}`)))
    .when(Boolean(ci), (el) => el.child(ci))
    .when(reviewing, (el) => el.children(reviewerStats(t, pr.reviewers)))
    .when(!reviewing && pr.approvals - (pr.botApprovals ?? 0) > 0, (el) => el.child(stat(t, "approved", String(pr.approvals - (pr.botApprovals ?? 0)), "ok")))
    .when(!reviewing && pr.botApprovals > 0, (el) => el.child(botApprovalStat(t, pr.botApprovals)))
    .when(!reviewing && pr.threads.human > 0, (el) => el.child(stat(t, "comment", String(pr.threads.human), "warn")))
    .when(!reviewing && pr.threads.bot > 0, (el) => el.child(stat(t, "bot", String(pr.threads.bot), "dim")))
    .when(Boolean(pr.watching && !pr.mine), (el) => el.child(stat(t, "eye", "watching", "info")))
    .children(workChips(t, pr))
    .when(buttons, (el) => el.child(div().flex_1()).children(rowButtons(view, t, pr, { scope, next, entry, group, plain: true })));
}

export function prIcon(view, t, pr, { scope = "mine", group = null } = {}) {
  const next = scope === "mine" ? nextFor(view, pr, group).next : null;
  return icon(t, next?.icon ?? (pr.isDraft ? "pr-draft" : "pr"), next?.tone ?? (pr.isDraft ? "dim" : "ok"), 13, Boolean(next?.spin));
}

export function progressLine(view, t, pr, group) {
  const { next } = nextFor(view, pr, group);
  if (!(next?.progress?.checks?.total > 0)) return null;
  const run = next.progress;
  return v_flex()
    .gap(2)
    .child(progressBar(t, run))
    .child(div().text_size(TEXT.section).text_color(t.dim).child(`${run.checks.passed + run.checks.failed}/${run.checks.total} checks · started ${ago(new Date(next.since ?? run.started).toISOString())}`));
}

function hoverIcon(t, id, glyph, tip, onClick) {
  return div().id(id).p(2).rounded(4).flex_none().cursor_pointer().text_color(t.dim)
    .hover((el) => el.bg(t.raised).text_color(t.foreground))
    .tooltip(tip)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick();
    })
    .child(glyph);
}

function linkIcons(view, t, id, pr) {
  return h_flex()
    .flex_none()
    .gap(2)
    .items_center()
    .child(hoverIcon(t, `${id}-claude`, image(CLAUDE_ICON).size(13), "Claude Code on this PR", () => view.act("claude", pr)))
    .child(hoverIcon(t, `${id}-copy`, svg(ICON("copy")).size(13), "Copy as Markdown link", () => view.act("copyLink", pr)))
    .child(hoverIcon(t, `${id}-open`, svg(ICON("external")).size(13), "Open on GitHub", () => view.act("open", pr)));
}

function prRow(view, t, pr, { depth = 0, group = null, scope = "mine", quiet = false, showRepo = false } = {}) {
  const progress = scope === "mine" ? progressLine(view, t, pr, group) : null;
  const id = `prs-sb-${scope}-${pr.repo}-${pr.number}`;
  return v_flex()
    .id(id)
    .pl(8 + depth * 12)
    .pr(8)
    .py(5)
    .gap(3)
    .rounded(7)
    .cursor_pointer()
    .hover((el) => el.bg(t.hover))
    .on_hover((on, cx) => view.hover(id, on, cx))
    .on_click(() => view.act("details", pr))
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      view.menu(pr, scope);
    })
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .child(prIcon(view, t, pr, { scope, group }))
        .child(titleText(t, pr.title, { quiet }))
        .when(view.isBusy(pr), (el) => el.child(icon(t, "spinner", "dim", 11, true)))
        .when(view.hovered === id, (el) => el.child(linkIcons(view, t, id, pr))),
    )
    .when(scope === "mine", (el) => el.child(div().pl(19).child(gateStrip(t, id, gatesFor(view, pr, group, scope)))))
    .child(div().pl(19).child(statusLine(view, t, pr, { scope, group, number: `${showRepo ? pr.repo.split("/")[1] : ""}#${pr.number}`, priorityChip: false })))
    .when(Boolean(progress), (el) => el.child(div().pl(19).child(progress)));
}

export const stackFoldId = (group) => `stack:${group.id}`;

const QUEUE_DOT = { Failed: "bad", "Pending Failure": "bad", Testing: "queued", Pending: "queued", "Not Ready": "queued", "Tests Passed": "queued", Queued: "queued", Merged: "ok" };
const DOT_COLOR = { queued: "ansi4" };

function layerDot(view, pr, group) {
  const { next, entry } = nextFor(view, pr, group);
  const queued = entry ? QUEUE_DOT[entry.state] : pr.queue?.active ? "queued" : null;
  const state = queued === "queued" && next.tone === "bad" ? "bad"
    : queued ? queued
    : pr.mergeable === "CONFLICTING" || pr.mergeState === "DIRTY" || pr.checks.failed > 0 || pr.stackDepth ? "bad"
    : pr.checks.inProgress > 0 ? "warn"
    : pr.checks.total > 0 ? "ok"
    : "idle";
  return { state, tip: `#${pr.number}: ${next.label}` };
}

function layerDots(view, t, group) {
  return h_flex()
    .flex_none()
    .gap(3)
    .items_center()
    .children(group.members.map(({ pr }) => {
      const dot = layerDot(view, pr, group);
      return div().id(`prs-stack-dot-${pr.repo}-${pr.number}`).size(7).rounded_full().bg(dot.state === "idle" ? t.border : tone(t, DOT_COLOR[dot.state] ?? dot.state)).tooltip(dot.tip);
    }));
}

export function stackHeader(view, t, group, { plain = true, foldable = false } = {}) {
  const trunk = view.trunk;
  const folded = foldable && view.folded.has(stackFoldId(group));
  const top = group.members.at(-1).pr;
  const steps = group.members.map((member) => step(member.pr, queueFor(member.pr, group, trunk), trunk));
  const ready = steps.filter((item) => item.ready).length;
  const queued = trunk?.items?.[top.number] ?? (top.queue?.active ? { state: "In merge queue" } : null);
  const all = ready === group.members.length;
  return h_flex()
    .id(`prs-stack-${group.id}`)
    .px(8)
    .pt(7)
    .pb(2)
    .gap(6)
    .items_center()
    .when(foldable, (el) =>
      el
        .pl(4)
        .rounded(7)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(folded ? "Show the stack's PRs" : "Collapse the stack")
        .on_click((_e, cx) => view.toggleFold(stackFoldId(group), cx))
        .child(icon(t, folded ? "chevron-right" : "chevron-down", "dim", 11)),
    )
    .child(icon(t, "stack", "merged", 12))
    .child(div().min_w(0).truncate().text_size(TEXT.meta).text_color(t.muted).child(`Stack of ${group.members.length} · ${top.headRef}`))
    .child(div().flex_none().text_size(TEXT.meta).text_color(queued ? t.accent : all ? tone(t, "ok") : t.dim).child(queued ? queued.state : `${ready}/${group.members.length} ready`))
    .when(folded, (el) => el.child(layerDots(view, t, group)))
    .child(div().flex_1())
    .when(all && !queued && top.mine, (el) => el.child(actionButton(t, `prs-stack-merge-${group.id}`, "merged", "Merge stack…", () => view.act("merge", top), "ok", { plain })));
}

export function sidebarMine(view, t) {
  if (!view.mine) return [view.placeholder(t, view.mineError, "Loading your PRs…")];
  const prs = view.applyCommon(view.withDraftsApplied(view.mine.prs));
  if (!prs.length) {
    const drafts = view.hiddenDrafts();
    return [view.placeholder(t, null, drafts ? `No open PRs besides ${drafts} hidden draft${drafts === 1 ? "" : "s"}.` : "No open PRs in your repos.")];
  }
  const groups = stackGroups(prs).sort((a, b) => view.repoIndex(a.repo) - view.repoIndex(b.repo));
  const primaryRepo = groups[0].repo;
  const rows = [];
  for (const part of splitByNeed(view, groups)) {
    const foldId = `mine:${part.id}`;
    rows.push(foldHeader(view, t, foldId, part.label, part.groups.reduce((sum, group) => sum + group.members.length, 0)));
    if (view.folded.has(foldId)) continue;
    for (const group of part.groups) {
      const showRepo = group.repo !== primaryRepo;
      if (group.members.length > 1) {
        rows.push(stackHeader(view, t, group, { foldable: true }));
        if (view.folded.has(stackFoldId(group))) continue;
        for (const member of [...group.members].reverse()) rows.push(prRow(view, t, member.pr, { depth: 1, group, quiet: isQuiet(view, part, member.pr, group), showRepo }));
      } else rows.push(prRow(view, t, group.members[0].pr, { group, quiet: isQuiet(view, part, group.members[0].pr, group), showRepo }));
    }
  }
  return rows;
}

export const AUTHOR_SECTIONS = [
  { scope: "team", label: "My team" },
  { scope: "member", label: "Org members" },
  { scope: "outside", label: "External" },
];

export function sidebarReviews(view, t) {
  if (!view.reviews) return [view.placeholder(t, view.reviewsError, "Loading review requests…")];
  const { visible, hidden } = view.reviewsVisible();
  const ready = visible.filter((pr) => !pr.isDraft);
  const drafts = visible.filter((pr) => pr.isDraft).sort(comparePriority);
  const rows = ready.length ? [] : [view.placeholder(t, null, "No PRs waiting on your review.")];
  for (const { scope, label } of AUTHOR_SECTIONS) {
    const prs = ready.filter((pr) => (pr.authorScope ?? "member") === scope);
    if (!prs.length) continue;
    rows.push(foldHeader(view, t, `review:${scope}`, label, prs.length));
    if (!view.folded.has(`review:${scope}`)) rows.push(...prs.map((pr) => prRow(view, t, pr, { scope: "reviews" })));
  }
  if (drafts.length) {
    rows.push(foldHeader(view, t, "review:drafts", "Drafts", drafts.length));
    if (!view.isFolded("review:drafts")) rows.push(...drafts.map((pr) => prRow(view, t, pr, { scope: "reviews" })));
  }
  if (hidden.length) {
    rows.push(foldHeader(view, t, "review:hidden", "Hidden", hidden.length));
    if (!view.folded.has("review:hidden")) rows.push(...hidden.map((pr) => prRow(view, t, pr, { scope: "reviews" })));
  }
  return rows;
}

export function sidebarHeader(view, t, counts) {
  const failing = view.failures > 0;
  // The fold id is also the section's block id: dragging this row reorders the sidebar sections.
  const section = props()?.fold;
  const row = h_flex()
    .id("prs-heading")
    .when(Boolean(section), (el) => draggableSection(el, section, view))
    .px(6)
    .pt(8)
    .pb(6)
    .gap(4)
    .items_center()
    .when(Boolean(props()?.fold), (el) =>
      el.child(
        div()
          .id("prs-fold-chevron")
          .pl(4)
          .h(28)
          .flex()
          .items_center()
          .cursor_pointer()
          .on_click(() => { if (!consumeDrag(view)) toggleFold(props().fold, 42); })
          .child(icon(t, isFolded(props().fold, 42) ? "chevron-right" : "chevron-down", "dim", 12)),
      ),
    )
    .children(
      SIDEBAR_TABS.map((tab) => {
        const on = view.sidebarTab === tab.id;
        return h_flex()
          .id(`prs-sbtab-${tab.id}`)
          .h(28)
          .px(10)
          .gap(6)
          .items_center()
          .rounded(7)
          .cursor_pointer()
          .when(on, (el) => el.bg(t.raised))
          .hover((el) => el.bg(t.hover))
          .on_click((_e, cx) => view.setSidebarTab(tab.id, cx))
          .child(icon(t, tab.icon, on ? "foreground" : "muted", 13))
          .child(div().text_size(12).text_color(on ? t.foreground : t.muted).child(tab.label))
          .when(Boolean(counts[tab.id]), (el) => el.child(div().text_size(12).text_color(t.dim).child(String(counts[tab.id]))));
      }),
    )
    .child(
      div()
        .id("prs-fold")
        .flex_1()
        .h(28)
        .when(Boolean(props()?.fold), (el) => el.cursor_pointer().on_click(() => { if (!consumeDrag(view)) toggleFold(props().fold, 42); })),
    )
    .when(Boolean(view.statusAlert()), (el) => {
      const alert = view.statusAlert();
      return el.child(
        h_flex()
          .id("prs-sb-status")
          .h(20)
          .px(5)
          .gap(4)
          .items_center()
          .rounded(5)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(alert.title)
          .on_click(() => view.openPage("status"))
          .child(icon(t, "alert", alert.level, 12))
          .child(div().text_size(10.5).text_color(tone(t, alert.level)).child(String(alert.troubled.length))),
      );
    })
    .when(view.sidebarTab === "mine", (el) => el.child(draftsButton(view, t)))
    .child(h_flex().id("prs-sb-refresh").p(4).rounded(5).cursor_pointer().hover((el) => el.bg(t.hover)).on_click((_e, cx) => view.refreshAll(cx)).child(icon(t, "refresh", failing ? "warn" : "dim", 12, view.loading())))
    .child(h_flex().id("prs-sb-page").px(5).h(20).items_center().rounded(5).cursor_pointer().hover((el) => el.bg(t.hover)).on_click(() => view.openPage()).child(div().text_size(11).text_color(t.dim).child("⤢")));
  return section ? withDropEdge(row, section, t.accent) : row;
}

function draftsButton(view, t) {
  const hidden = view.hiddenDrafts();
  const tip = view.hideDrafts
    ? `${hidden} draft${hidden === 1 ? "" : "s"} hidden. Drafts in a stack with a ready-for-review layer stay. Click to show all.`
    : "Click to hide drafts. Drafts in a stack with a ready-for-review layer stay.";
  return h_flex().id("prs-sb-drafts").p(4).rounded(5).cursor_pointer().hover((el) => el.bg(t.hover)).tooltip(tip)
    .on_click((_e, cx) => view.toggleDrafts(cx))
    .child(icon(t, "pr-draft", view.hideDrafts ? "accent" : "dim", 12));
}

export function sidebarRail(view, t, counts) {
  return v_flex()
    .size_full()
    .py(6)
    .gap(8)
    .items_center()
    .children(SIDEBAR_TABS.map((tab) => v_flex().id(`prs-rail-${tab.id}`).items_center().gap(1).cursor_pointer().on_click((_e, cx) => {
      view.setSidebarTab(tab.id, cx);
      view.openPage();
    }).child(icon(t, tab.icon, "muted", 14)).child(div().text_size(9.5).text_color(t.dim).child(String(counts[tab.id] ?? 0)))));
}
