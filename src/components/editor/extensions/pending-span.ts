/**
 * PendingSpan — a text or block colour picked with nothing selected waits
 * for what the user types next (LED-WALK-1 L1-9).
 *
 * ProseMirror's own answer, a stored mark, does not survive the trip through
 * a toolbar popover: any transaction that sets the selection drops stored
 * marks, and giving focus back to the surface (or a click on the caret's own
 * spot) sets it. The user picked `Red text`, typed `RED`, and got white
 * letters with nothing said. Here the colour is plugin state tied to the
 * caret's position instead: it waits while the caret stays put, focus round
 * trips included, wraps the next typed text in the span, and is dropped when
 * the caret moves elsewhere. Once typed, the span's mark is inclusive, so
 * the rest of the word keeps the colour as it would after a selection.
 *
 * Ending a colour needs the same care: inside a span, picking its colour
 * again leaves a pending `"plain"`, so the next typed text is written
 * without the span rather than extending it (FABLE-UI-455 must-fix 1).
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";

import type { ColorSpanAttrs } from "../utils/serialization";
import { COLOR_SPAN_MARK } from "../utils/serialization";

/** A span to start, `"plain"` to end the one the caret is in, or nothing waiting. */
export type PendingSpanAttrs = ColorSpanAttrs | "plain";

interface PendingSpanState {
  attrs: PendingSpanAttrs | null;
  /** The caret position the colour waits at. */
  at: number;
}

export const pendingSpanKey = new PluginKey<PendingSpanState>("pendingSpan");

const NONE: PendingSpanState = { attrs: null, at: -1 };

export const PendingSpan = Extension.create({
  name: "pendingSpan",

  addProseMirrorPlugins() {
    return [
      new Plugin<PendingSpanState>({
        key: pendingSpanKey,
        state: {
          init: () => NONE,
          apply: (tr, prev) => {
            const meta = tr.getMeta(pendingSpanKey) as { attrs: PendingSpanAttrs | null } | undefined;
            if (meta) return meta.attrs ? { attrs: meta.attrs, at: tr.selection.head } : NONE;
            if (!prev.attrs) return prev;
            const at = tr.docChanged ? tr.mapping.map(prev.at) : prev.at;
            return tr.selection.empty && tr.selection.head === at ? (at === prev.at ? prev : { ...prev, at }) : NONE;
          },
        },
        props: {
          handleTextInput: (view, from, to, text) => {
            const pending = pendingSpanKey.getState(view.state);
            const markType = view.state.schema.marks[COLOR_SPAN_MARK];
            if (!pending?.attrs || !markType || from !== to || from !== pending.at) return false;
            const tr = view.state.tr.insertText(text, from, to);
            tr.removeMark(from, from + text.length, markType);
            if (pending.attrs !== "plain") tr.addMark(from, from + text.length, markType.create(pending.attrs));
            view.dispatch(tr.setMeta(pendingSpanKey, { attrs: null }));
            return true;
          },
        },
      }),
    ];
  },
});

/** Make `attrs` wait at the caret for the next typed text, or drop it (`null`). */
export function setPendingSpan(tr: Transaction, attrs: PendingSpanAttrs | null): Transaction {
  return tr.setMeta(pendingSpanKey, { attrs });
}

/** The colour waiting at the caret, if any. */
export function readPendingSpan(state: { plugins: unknown }): PendingSpanAttrs | null {
  return pendingSpanKey.getState(state as never)?.attrs ?? null;
}
