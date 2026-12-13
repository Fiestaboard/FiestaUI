/**
 * The template's rows are the board's rows (LED-WALK-1 L1-2), the rule
 * FiestaBoard's flap editor took in wave 6 (FABLE-WALK-6 F6-3, 07c
 * 471:78182) and ported here so the LED editor reads the same:
 *
 * - the count is the rows used: up to the last line with content, so an
 *   empty page is `0 / 13 lines`, not `13 / 13`;
 * - Enter at the end of a line with a blank row under it moves the caret
 *   into that row and adds none, so typing down a page never pushes a row
 *   past the board;
 * - Enter at the end of the board's last row adds nothing, and the editor
 *   says so.
 *
 * The template is one paragraph of hardBreak-separated rows, each wrapped in
 * caret anchors (U+200B); a row holding only anchors is blank.
 */
import type { Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";

import { CURSOR_ANCHOR } from "../constants";

const OBJECT = "\uFFFC";

/** Rows the board draws something on: up to the last with content. */
export function usedLineCount(lines: readonly string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].replaceAll(CURSOR_ANCHOR, "").trim() !== "") return i + 1;
  }
  return 0;
}

/** Each row of the one paragraph: where its content starts and ends (absolute positions). */
export function templateLineSpans(doc: PMNode): { from: number; to: number }[] {
  const paragraph = doc.firstChild;
  if (!paragraph) return [{ from: 1, to: 1 }];
  const spans: { from: number; to: number }[] = [];
  let from = 1;
  paragraph.forEach((child, offset) => {
    if (child.type.name !== "hardBreak") return;
    spans.push({ from, to: 1 + offset });
    from = 1 + offset + child.nodeSize;
  });
  spans.push({ from, to: 1 + paragraph.content.size });
  return spans;
}

/** The text between two positions, without caret anchors (an atom is one character). */
function visible(doc: PMNode, from: number, to: number): string {
  return doc.textBetween(from, to, undefined, OBJECT).replaceAll(CURSOR_ANCHOR, "");
}

/** Where the caret goes in a row: after its leading caret anchors. */
function lineStart(doc: PMNode, span: { from: number; to: number }): number {
  let pos = span.from;
  while (pos < span.to && doc.textBetween(pos, pos + 1, undefined, OBJECT) === CURSOR_ANCHOR) pos++;
  return pos;
}

/**
 * What Enter does, before it changes anything: `move` into the blank row
 * under a line the caret ends, `lastRow` (nothing) at the end of the board's
 * last row, or an ordinary `break`.
 */
export function enterIntent(
  state: EditorState,
  boardLines: number,
): { kind: "move"; to: number } | { kind: "lastRow"; row: number } | { kind: "break" } {
  if (!state.selection.empty) return { kind: "break" };
  const spans = templateLineSpans(state.doc);
  const head = state.selection.head;
  const index = Math.max(
    0,
    spans.findIndex((span) => head >= span.from && head <= span.to),
  );
  if (visible(state.doc, head, spans[index].to) !== "") return { kind: "break" };
  const next = spans[index + 1];
  if (next && visible(state.doc, next.from, next.to) === "") return { kind: "move", to: lineStart(state.doc, next) };
  if (!next && index + 1 >= boardLines) return { kind: "lastRow", row: boardLines };
  return { kind: "break" };
}

/**
 * Enter as a fixed grid: a hardBreak at the selection, and when that makes
 * more rows than the board has while the last row is a blank one below the
 * caret, that blank row comes off the end.
 */
export function enterTransaction(state: EditorState, boardLines: number): Transaction | null {
  const hardBreak = state.schema.nodes.hardBreak;
  if (!hardBreak) return null;
  const tr = state.tr.replaceSelectionWith(hardBreak.create());
  const paragraph = tr.doc.firstChild;
  if (!paragraph) return tr.scrollIntoView();
  const breaks: number[] = [];
  paragraph.forEach((child, offset) => {
    if (child.type === hardBreak) breaks.push(offset + 1);
  });
  const last = breaks[breaks.length - 1];
  if (breaks.length + 1 > boardLines && last !== undefined && last >= tr.selection.from) {
    const end = paragraph.content.size + 1;
    if (visible(tr.doc, last + 1, end) === "") tr.delete(last, end);
  }
  return tr.scrollIntoView();
}

/**
 * A board template always holds the board's rows, and no blank rows past
 * them: after an edit, fewer lines than the board get blank rows back at the
 * bottom (a select-all delete, Backspace joining two), and blank rows after
 * `max(board rows, last line with content)` come off. The caret stays where
 * the edit left it. Null when the template already is its rows. Ported from
 * FiestaBoard's flap editor (FABLE-2689 Must-fix 4); FABLE-UI-455 should-fix 4.
 */
export function padToBoardRows(state: EditorState, boardLines: number): Transaction | null {
  const hardBreak = state.schema.nodes.hardBreak;
  const paragraph = state.doc.firstChild;
  if (!hardBreak || !paragraph) return null;
  const spans = templateLineSpans(state.doc);
  let lastContent = -1;
  for (let i = spans.length - 1; i >= 0; i--) {
    if (visible(state.doc, spans[i].from, spans[i].to) !== "") {
      lastContent = i;
      break;
    }
  }
  const keep = Math.max(boardLines, lastContent + 1);
  if (spans.length > keep) return state.tr.delete(spans[keep - 1].to, 1 + paragraph.content.size);
  if (spans.length >= boardLines) return null;
  const { anchor, head } = state.selection;
  const tr = state.tr;
  let at = 1 + paragraph.content.size;
  for (let i = spans.length; i < boardLines; i++) {
    tr.insert(at, [hardBreak.create(), state.schema.text(CURSOR_ANCHOR + CURSOR_ANCHOR)]);
    at += 3;
  }
  // The rows go in after the caret, never in front of it.
  return state.selection instanceof TextSelection ? tr.setSelection(TextSelection.create(tr.doc, anchor, head)) : tr;
}
