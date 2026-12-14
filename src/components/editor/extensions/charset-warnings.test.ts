import { Schema } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";

import { materializeCharacterSet, resolveCharacterSet } from "../../../lib/character-sets";
import { TICKER_MONO_CHARSET } from "../../../lib/charset-golden-cases";
import { COLOR_SPAN_MARK } from "../utils/serialization";
import { collectCharsetWarnings } from "./charset-warnings";

/*
 * The warning walk reads node types, attrs and marks; a minimal schema with
 * the same names stands in for the editor's, so the tokens it hands the set
 * can be asserted exactly.
 */
const schema = new Schema({
  nodes: {
    doc: { content: "paragraph" },
    paragraph: { content: "inline*" },
    text: { group: "inline" },
    colorTile: { group: "inline", inline: true, atom: true, attrs: { color: {}, code: {} } },
    icon: { group: "inline", inline: true, atom: true, attrs: { name: {} } },
  },
  marks: { [COLOR_SPAN_MARK]: { attrs: { color: {}, background: { default: null } } } },
});

describe("collectCharsetWarnings", () => {
  it("hands the set a tile token by its numeric code, as the board receives it", () => {
    // The ticker set has no tiles, so the tile is an issue; its token must
    // carry the code the editor serializes to, not the colour's name.
    const ticker = materializeCharacterSet(TICKER_MONO_CHARSET);
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.node("colorTile", { color: "red", code: 63 }),
        schema.text("A"),
        schema.node("colorTile", { color: "purple", code: 68 }, undefined, [
          schema.mark(COLOR_SPAN_MARK, { color: "red", background: "white" }),
        ]),
      ]),
    ]);
    const warnings = collectCharsetWarnings(doc, ticker);
    expect(warnings.map((w) => w.reason)).toEqual(["tile", "tile"]);
    expect(warnings[0].token).toEqual({ type: "color", code: "63" });
    expect(warnings[1].token).toEqual({ type: "color", code: "68", color: "red", background: "white" });
  });
});

describe("template syntax is not board cells (LED-WALK-1 L1-1)", () => {
  const led = resolveCharacterSet("led_5x7");
  const docOf = (text: string) => schema.node("doc", null, [schema.node("paragraph", null, [schema.text(text)])]);

  it("does not flag the braces, dot or underscore of a typed {{variable}}", () => {
    expect(collectCharsetWarnings(docOf("It is {{date_time.time}}"), led)).toEqual([]);
  });

  it("still flags a lone brace outside a token", () => {
    const warnings = collectCharsetWarnings(docOf("A { B"), led);
    expect(warnings.map((w) => w.token)).toEqual([{ type: "char", value: "{" }]);
  });
});

describe("block spans on a set with blocks but no colour spans", () => {
  // A sign that lights a cell behind a letter but cannot colour the letter.
  const blocksOnly = materializeCharacterSet({
    id: "blocks_only_v1",
    label: "Blocks, no colour spans",
    extends: "led_5x7",
    colorSpans: false,
    blockSpans: true,
  });
  const spanDoc = (color: string, background: string | null) =>
    schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("A", [schema.mark(COLOR_SPAN_MARK, { color, background })])]),
    ]);

  it("does not warn about an unlit (black) letter on a block: nothing visible is lost", () => {
    expect(collectCharsetWarnings(spanDoc("black", "red"), blocksOnly)).toEqual([]);
  });

  it("does not warn about black given as its code, 70", () => {
    expect(collectCharsetWarnings(spanDoc("70", "red"), blocksOnly)).toEqual([]);
  });

  it("warns that a coloured letter on a block loses its colour", () => {
    const warnings = collectCharsetWarnings(spanDoc("green", "red"), blocksOnly);
    expect(warnings.map((w) => w.reason)).toEqual(["colorSpan"]);
    expect(warnings[0].fallback).toEqual({ type: "char", value: "A", background: "red" });
  });
});

describe("characters as the board receives them", () => {
  const docOf = (text: string) => schema.node("doc", null, [schema.node("paragraph", null, [schema.text(text)])]);

  it("an unterminated {{ is not template syntax, so its braces are still cells", () => {
    const ticker = materializeCharacterSet(TICKER_MONO_CHARSET);
    const warnings = collectCharsetWarnings(docOf("A {{B"), ticker);
    expect(warnings.map((w) => w.token)).toEqual([
      { type: "char", value: "{" },
      { type: "char", value: "{" },
    ]);
  });

  it("checks an upper-case set against the upper-cased letter the serializer sends", () => {
    const ticker = materializeCharacterSet(TICKER_MONO_CHARSET);
    expect(collectCharsetWarnings(docOf("abc"), ticker)).toEqual([]);
  });

  it("reads ❤ as the ♥ the board draws", () => {
    const ticker = materializeCharacterSet(TICKER_MONO_CHARSET);
    expect(collectCharsetWarnings(docOf("❤"), ticker)).toEqual([]);
  });

  it("reads a U+00A0 from a page saved before #455 as a space", () => {
    const led = resolveCharacterSet("led_5x7");
    expect(collectCharsetWarnings(docOf("A B"), led)).toEqual([]);
  });

  it("returns nothing without a set", () => {
    expect(collectCharsetWarnings(docOf("{"), null)).toEqual([]);
  });
});
