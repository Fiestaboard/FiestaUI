import { Schema } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";

import { CURSOR_ANCHOR } from "../constants";
import { enterIntent, enterTransaction, padToBoardRows, templateLineSpans, usedLineCount } from "./template-rows";

/*
 * The rows rule over the editor's shape: one paragraph of rows split by
 * hardBreaks, each row wrapped in caret anchors (Z below). A minimal schema
 * with the editor's node names stands in for TipTap's.
 */
const schema = new Schema({
  nodes: {
    doc: { content: "paragraph*" },
    paragraph: { content: "inline*" },
    text: { group: "inline" },
    hardBreak: { group: "inline", inline: true, selectable: false },
    colorTile: { group: "inline", inline: true, atom: true, attrs: { color: { default: "red" } } },
  },
});
const Z = CURSOR_ANCHOR;

/** A doc whose rows are `rows`, each wrapped in anchors as the editor writes them. */
function docOf(rows: string[]) {
  const content = rows.flatMap((row, i) => [
    ...(i > 0 ? [schema.node("hardBreak")] : []),
    schema.text(`${Z}${row}${Z}`),
  ]);
  return schema.node("doc", null, [schema.node("paragraph", null, content)]);
}

/** A state with the caret after `text` in row `row` (0-based), or at the row's end. */
function stateAt(rows: string[], row: number, text?: string) {
  const doc = docOf(rows);
  const span = templateLineSpans(doc)[row];
  const rowText = doc.textBetween(span.from, span.to);
  const pos = text === undefined ? span.to - 1 : span.from + rowText.indexOf(text) + text.length;
  return EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
}

/** The template's rows, anchors dropped. */
const rowsOf = (state: EditorState) =>
  templateLineSpans(state.doc).map((s) => state.doc.textBetween(s.from, s.to).replaceAll(Z, ""));

describe("usedLineCount", () => {
  it("counts up to the last row with content; anchors and spaces are not content", () => {
    expect(usedLineCount(["A", "", `${Z} ${Z}`, "B", "", Z])).toBe(4);
  });
  it("is 0 for an empty page", () => {
    expect(usedLineCount(["", Z, " "])).toBe(0);
  });
});

describe("templateLineSpans", () => {
  it("is one empty row for a doc with no paragraph", () => {
    expect(templateLineSpans(schema.node("doc", null, []))).toEqual([{ from: 1, to: 1 }]);
  });
  it("splits the paragraph at each hardBreak", () => {
    expect(templateLineSpans(docOf(["AB", "C"]))).toEqual([
      { from: 1, to: 5 },
      { from: 6, to: 9 },
    ]);
  });
});

describe("enterIntent", () => {
  it("is a break with a selection", () => {
    const doc = docOf(["AB", ""]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 3) });
    expect(enterIntent(state, 2)).toEqual({ kind: "break" });
  });
  it("is a break in the middle of a line", () => {
    expect(enterIntent(stateAt(["AB", ""], 0, "A"), 2)).toEqual({ kind: "break" });
  });
  it("moves into the blank row under a line the caret ends, past the row's anchors", () => {
    const state = stateAt(["AB", ""], 0);
    const next = templateLineSpans(state.doc)[1];
    expect(enterIntent(state, 2)).toEqual({ kind: "move", to: next.to });
  });
  it("is the last row at the end of the board's last row", () => {
    expect(enterIntent(stateAt(["A", "B"], 1), 2)).toEqual({ kind: "lastRow", row: 2 });
  });
  it("is a break at the end of a line whose next row has content", () => {
    expect(enterIntent(stateAt(["A", "B"], 0), 2)).toEqual({ kind: "break" });
  });
  it("is a break at the end of the last row while the board has rows to spare", () => {
    expect(enterIntent(stateAt(["A", "B"], 1), 3)).toEqual({ kind: "break" });
  });
});

describe("enterTransaction", () => {
  it("breaks the line at the caret", () => {
    const tr = enterTransaction(stateAt(["AB", "C"], 0, "A"), 5)!;
    expect(rowsOf(EditorState.create({ doc: tr.doc }))).toEqual(["A", "B", "C"]);
  });
  it("takes the blank last row off when the break would push a row past the board", () => {
    const tr = enterTransaction(stateAt(["AB", "C", ""], 0, "A"), 3)!;
    expect(rowsOf(EditorState.create({ doc: tr.doc }))).toEqual(["A", "B", "C"]);
  });
  it("keeps a last row with content, even past the board", () => {
    const tr = enterTransaction(stateAt(["AB", "C", "D"], 0, "A"), 3)!;
    expect(rowsOf(EditorState.create({ doc: tr.doc }))).toEqual(["A", "B", "C", "D"]);
  });
  it("is null for a schema without hardBreak", () => {
    const flat = new Schema({ nodes: { doc: { content: "text*" }, text: {} } });
    expect(enterTransaction(EditorState.create({ schema: flat }), 3)).toBeNull();
  });
});

describe("padToBoardRows", () => {
  it("is null when the template already is the board's rows", () => {
    expect(padToBoardRows(stateAt(["A", "B"], 0), 2)).toBeNull();
  });
  it("adds blank rows after the caret up to the board's rows, leaving the caret", () => {
    const state = stateAt(["AB"], 0, "A");
    const tr = padToBoardRows(state, 3)!;
    const next = state.apply(tr);
    expect(rowsOf(next)).toEqual(["AB", "", ""]);
    expect(next.selection.head).toBe(state.selection.head);
  });
  it("takes blank rows past the board off the end", () => {
    const state = stateAt(["A", "", "", ""], 0);
    expect(rowsOf(state.apply(padToBoardRows(state, 2)!))).toEqual(["A", ""]);
  });
  it("keeps rows past the board up to the last with content", () => {
    const state = stateAt(["A", "", "C", ""], 0);
    expect(rowsOf(state.apply(padToBoardRows(state, 2)!))).toEqual(["A", "", "C"]);
  });
  it("pads around a node selection without moving it", () => {
    const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.node("colorTile")])]);
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, 1) });
    const next = state.apply(padToBoardRows(state, 2)!);
    expect(templateLineSpans(next.doc)).toHaveLength(2);
    expect(next.selection).toBeInstanceOf(NodeSelection);
  });
  it("is null without a paragraph", () => {
    expect(padToBoardRows(EditorState.create({ doc: schema.node("doc", null, []) }), 3)).toBeNull();
  });
});
