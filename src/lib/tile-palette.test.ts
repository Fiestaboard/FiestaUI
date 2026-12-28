import { describe, expect, it } from "vitest";

import { BOARD_COLORS, resolveColorCode } from "./board-colors";
import { DEVICE_MODELS, type DeviceModel } from "./devices";
import { FIESTAPANEL_SPLIT_FLAP_MODEL } from "./plugin-model-fixtures";
import { resolveTilePalette, shownColorName, tileColor } from "./tile-palette";

/** What a white Vestaboard draws for the two reserved codes. */
const WHITE_BOARD = { "69": BOARD_COLORS.black, "70": BOARD_COLORS.white };

/** A split-flap model that offers a white housing but declares no tile colours. */
const UNDECLARED: DeviceModel = {
  ...DEVICE_MODELS.vestaboard_flagship,
  id: "acme_flap",
  appearance: { boardColors: ["black", "white"], options: { board_color: ["black", "white"] } },
};

describe("resolveTilePalette: what a model says its colour codes look like", () => {
  it("a white Vestaboard swaps white (69) and black (70), because its model says so", () => {
    for (const id of ["vestaboard_flagship", "vestaboard_note"] as const) {
      expect(resolveTilePalette(DEVICE_MODELS[id], { board_color: "white" }), id).toEqual(WHITE_BOARD);
    }
  });

  it("a black Vestaboard draws every code as named", () => {
    expect(resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, { board_color: "black" })).toEqual({});
    expect(resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, {})).toEqual({});
  });

  it("FiestaPanel's split-flap style keeps the white board's swap", () => {
    expect(resolveTilePalette(FIESTAPANEL_SPLIT_FLAP_MODEL, { board_color: "white" })).toEqual(WHITE_BOARD);
  });

  it("a model that declares no tile colours gets none, whatever the board setting", () => {
    expect(resolveTilePalette(UNDECLARED, { board_color: "white" })).toEqual({});
    expect(resolveTilePalette(DEVICE_MODELS.divoom_pixoo64, { board_color: "white" })).toEqual({});
  });

  it("applies only what the model offers: an unoffered value changes nothing", () => {
    expect(resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, { board_color: "red" })).toEqual({});
  });

  it("returns nothing for a model without appearance options, or no settings", () => {
    const noOptions: DeviceModel = {
      ...DEVICE_MODELS.vestaboard_flagship,
      appearance: { tileColors: { board_color: { white: { "69": "#1a1a1a" } } } },
    };
    expect(resolveTilePalette(noOptions, { board_color: "white" })).toEqual({});
    expect(resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, undefined)).toEqual({});
  });

  it("merges every applied option, in a stable order whatever order the settings come in", () => {
    const twoOptions: DeviceModel = {
      ...DEVICE_MODELS.vestaboard_flagship,
      id: "two_options",
      appearance: {
        options: { board_color: ["black", "white"], tint: ["warm"], zone: ["a"] },
        tileColors: {
          board_color: { white: { "69": "#1a1a1a", "70": "#ffffff" } },
          tint: { warm: { "63": "#ff0000" } },
          zone: { a: { "64": "#00ff00" } },
        },
      },
    };
    const forward = resolveTilePalette(twoOptions, { zone: "a", board_color: "white", tint: "warm" });
    const backward = resolveTilePalette(twoOptions, { tint: "warm", board_color: "white", zone: "a" });
    expect(forward).toEqual({ "69": "#1a1a1a", "70": "#ffffff", "63": "#ff0000", "64": "#00ff00" });
    expect(backward).toBe(forward);
  });

  it("returns one frozen palette per model and setting, so memoised boards do not re-render", () => {
    const a = resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, { board_color: "white" });
    const b = resolveTilePalette(DEVICE_MODELS.vestaboard_flagship, { board_color: "white" });
    expect(a).toBe(b);
    expect(Object.isFrozen(a)).toBe(true);
    expect(resolveTilePalette(UNDECLARED, {})).toBe(resolveTilePalette(DEVICE_MODELS.divoom_pixoo64, {}));
  });
});

describe("tileColor: a code or colour name, through a palette", () => {
  it("resolves codes and names through the palette", () => {
    expect(tileColor("69", WHITE_BOARD)).toBe(BOARD_COLORS.black);
    expect(tileColor("white", WHITE_BOARD)).toBe(BOARD_COLORS.black);
    expect(tileColor("70", WHITE_BOARD)).toBe(BOARD_COLORS.white);
    expect(tileColor("black", WHITE_BOARD)).toBe(BOARD_COLORS.white);
    expect(tileColor("63", WHITE_BOARD)).toBe(BOARD_COLORS.red);
  });

  it("without a palette, every code keeps its own colour", () => {
    expect(tileColor("69")).toBe(BOARD_COLORS.white);
    expect(tileColor("black")).toBe(BOARD_COLORS.black);
  });

  it("draws an unknown code as black, as resolveColorCode always has", () => {
    expect(tileColor("99")).toBe(BOARD_COLORS.black);
  });

  it("resolveColorCode keeps its old answers for the boards that rely on it", () => {
    expect(resolveColorCode("69", true)).toBe(BOARD_COLORS.black);
    expect(resolveColorCode("black", true)).toBe(BOARD_COLORS.white);
    expect(resolveColorCode("69", false)).toBe(BOARD_COLORS.white);
  });
});

describe("shownColorName: the colour a person sees, for labels", () => {
  it("names the colour the board shows, not the token", () => {
    expect(shownColorName("white", WHITE_BOARD)).toBe("black");
    expect(shownColorName("69", WHITE_BOARD)).toBe("black");
    expect(shownColorName("black", WHITE_BOARD)).toBe("white");
    expect(shownColorName("red", WHITE_BOARD)).toBe("red");
  });

  it("is the token's own name without a palette", () => {
    expect(shownColorName("white")).toBe("white");
    expect(shownColorName("70")).toBe("black");
  });

  it("keeps the token's name when a palette's colour is not a board colour", () => {
    expect(shownColorName("white", { "69": "#123456" })).toBe("white");
  });
});
