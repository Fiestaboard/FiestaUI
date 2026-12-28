import { describe, expect, it } from "vitest";

import { BOARD_COLORS, getBoardColor, isValidBoardColor, samePalette, shownColorName, tileColor } from "./board-colors";

describe("samePalette: two palettes draw every code the same", () => {
  it("is true for the same object and for equal contents", () => {
    const a = { "69": BOARD_COLORS.black };
    expect(samePalette(a, a)).toBe(true);
    expect(samePalette(a, { "69": BOARD_COLORS.black })).toBe(true);
    expect(samePalette(undefined, undefined)).toBe(true);
  });

  it("is false when only one side has a palette", () => {
    expect(samePalette({}, undefined)).toBe(false);
    expect(samePalette(undefined, {})).toBe(false);
  });

  it("is false when a code differs, is missing, or is extra", () => {
    expect(samePalette({ "69": "#000000" }, { "69": "#111111" })).toBe(false);
    expect(samePalette({ "69": "#000000" }, { "70": "#000000" })).toBe(false);
    expect(samePalette({ "69": "#000000" }, { "69": "#000000", "70": "#ffffff" })).toBe(false);
  });
});

describe("tileColor and shownColorName take names in any case", () => {
  it("resolves an uppercase name through the palette", () => {
    expect(tileColor("WHITE", { "69": BOARD_COLORS.black })).toBe(BOARD_COLORS.black);
    expect(tileColor("Purple")).toBe(BOARD_COLORS.violet);
  });

  it("names an unknown code by itself", () => {
    expect(shownColorName("99")).toBe("99");
    expect(shownColorName("99", { "69": BOARD_COLORS.black })).toBe("99");
  });
});

describe("getBoardColor and isValidBoardColor", () => {
  it("look up codes and names in any case, and fall back to black", () => {
    expect(getBoardColor("63")).toBe(BOARD_COLORS.red);
    expect(getBoardColor("Green")).toBe(BOARD_COLORS.green);
    expect(getBoardColor("toString")).toBe(BOARD_COLORS.black);
  });

  it("accepts known codes and names only", () => {
    expect(isValidBoardColor("70")).toBe(true);
    expect(isValidBoardColor("BLUE")).toBe(true);
    expect(isValidBoardColor("constructor")).toBe(false);
  });
});
