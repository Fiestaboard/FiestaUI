/**
 * PlainSpaces — a space in the template is U+0020, never U+00A0.
 *
 * A browser types U+00A0 for a space wherever the element's `white-space`
 * would collapse an ordinary one (Chromium does it under `nowrap`), and
 * ProseMirror stores what the DOM holds. No board has that character: the
 * charset warnings flagged every space as one it could not draw, and the
 * hub drew a blank that was not a space (LED-WALK-1 L1-1). The stylesheet
 * keeps rows at `white-space: pre` so a browser has no reason to; this is
 * the guarantee behind it for every other way one arrives — a paste, a
 * drop, an IME, a stylesheet a host overrides.
 *
 * Only edits are normalised. A template loaded with U+00A0 keeps it until
 * the next edit writes the line again, so opening a page never reports a
 * change the user did not make.
 */
import { Extension } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";

const NBSP = "\u00a0";

export const plainSpacesKey = new PluginKey("plainSpaces");

export const PlainSpaces = Extension.create({
  name: "plainSpaces",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: plainSpacesKey,
        appendTransaction: (transactions, _old, state) => {
          // A content sync from the host (`emitUpdate: false`) is not an edit.
          if (!transactions.some((tr) => tr.docChanged && !tr.getMeta("preventUpdate"))) return null;
          const found: { pos: number; marks: readonly Mark[] }[] = [];
          state.doc.descendants((node, pos) => {
            if (!node.isText) return true;
            const text = node.text ?? "";
            for (let i = text.indexOf(NBSP); i !== -1; i = text.indexOf(NBSP, i + 1)) {
              found.push({ pos: pos + i, marks: node.marks });
            }
            return false;
          });
          if (found.length === 0) return null;
          const tr = state.tr;
          // Same length in and out, so positions never shift.
          for (const { pos, marks } of found) tr.replaceWith(pos, pos + 1, state.schema.text(" ", marks));
          return tr;
        },
      }),
    ];
  },
});
