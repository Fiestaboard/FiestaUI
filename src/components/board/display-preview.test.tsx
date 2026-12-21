import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type BoardToken, parseLine } from "../../lib/board-characters";
import { materializeCharacterSet } from "../../lib/character-sets";
import { ACME_SIGN_CHARSET, ACME_SIGN_MODEL } from "../../lib/charset-golden-cases";
import { DEVICE_MODELS, type DeviceModel, ledSpecForModel, validateDeviceModel } from "../../lib/devices";
import { displayLinesMarkup } from "../../lib/display-content";
import { SEQUENCE_PANEL_MODEL } from "../../lib/led-golden-cases";
import { ledGridLayout } from "../../lib/led-matrix";
import { FIESTAPANEL_LED_MATRIX_MODEL, FIESTAPANEL_SPLIT_FLAP_MODEL } from "../../lib/plugin-model-fixtures";
import { DisplayPreview, resolveAppearanceOverrides } from "./display-preview";

/*
 * DisplayPreview is a dispatcher: it picks the renderer a device model
 * calls for and maps the model onto that renderer's props. So the tests
 * read which renderer mounted (each has its own `data-slot`), what it was
 * told (its data attributes and tile count), and what it is named — the
 * renderers' own behaviour is tested in their own files.
 */

const EXT = { extendedMarkup: true };
const parsed = (message: string) => message.split("\n").map((line) => parseLine(line, Infinity, EXT));
const slot = () => screen.getByRole("img").getAttribute("data-slot");
const tiles = () => screen.getByRole("img").querySelectorAll("[data-note-tile]").length;
const housing = () => document.querySelector("[data-slot=display-preview]")!;

// As a plugin ships it: plain JSON, its set materialised before use.
const ACME: DeviceModel = {
  ...(JSON.parse(JSON.stringify(ACME_SIGN_MODEL)) as Omit<DeviceModel, "charset">),
  charset: materializeCharacterSet(ACME_SIGN_CHARSET),
};

describe("DisplayPreview", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("dispatch by technology", () => {
    it("sends a split-flap model to StaticBoardDisplay, with its legacy device type and size", () => {
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" />);
      expect(slot()).toBe("static-board-display");
      expect(tiles()).toBe(6 * 22);
      expect(screen.getByRole("img", { name: "Board preview: HELLO" })).toBeInTheDocument();
      expect(housing()).toHaveAttribute("data-model", "vestaboard_flagship");
      expect(housing()).toHaveAttribute("data-technology", "split_flap");
      cleanup();
      render(<DisplayPreview model="vestaboard_note" message="HELLO" />);
      expect(tiles()).toBe(3 * 15);
      cleanup();
      render(<DisplayPreview model="vestaboard_note_array" message="HELLO" notesWide={2} notesTall={2} />);
      expect(tiles()).toBe(6 * 30);
      expect(screen.getByRole("img").querySelectorAll("[data-note-col-seam]").length).toBeGreaterThan(0);
      cleanup();
      render(<DisplayPreview model="vestaboard_panel" message="HELLO" gridRows={4} gridCols={20} />);
      expect(tiles()).toBe(4 * 20);
    });

    it("passes a numeric size to an LED model as its pitch, and draws a split-flap model at its default size", () => {
      render(<DisplayPreview model="divoom_pixoo64" message="HELLO" size={3} />);
      expect(screen.getByRole("img").querySelector("canvas")).toHaveAttribute("width", String(64 * 3));
      cleanup();
      // A split-flap board has no pixel pitch: a number means nothing to it, so
      // it draws as it does with no size rather than with unsized tiles.
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" size={3} />);
      const sized = screen.getByRole("img").innerHTML;
      expect(sized).not.toContain("undefined");
      cleanup();
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" />);
      expect(screen.getByRole("img").innerHTML).toBe(sized);
    });

    it("sends a split-flap model to the animated BoardDisplay when a transition is asked for", () => {
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" transition="flip" />);
      expect(slot()).toBe("board-display");
      expect(screen.getByRole("img", { name: "Board display: HELLO" })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" animated />);
      expect(slot()).toBe("board-display");
      cleanup();
      // "none" is a request for no animation: the static renderer.
      render(<DisplayPreview model="vestaboard_flagship" message="HELLO" transition="none" />);
      expect(slot()).toBe("static-board-display");
    });

    it("sends an LED model to LedMatrixDisplay with its geometry, face and transition", () => {
      render(<DisplayPreview model="divoom_pixoo64" message="HELLO" transition="dissolve" />);
      const board = screen.getByRole("img", { name: "LED matrix preview: HELLO" });
      expect(board).toHaveAttribute("data-slot", "led-matrix-display");
      expect(board).toHaveAttribute("data-model", "divoom_pixoo64");
      expect(board).toHaveAttribute("data-matrix-width", "64");
      expect(board).toHaveAttribute("data-font", "3x5");
      // The Pixoo 64 streams at 5 fps (hardware labs, 2026-10-04/05): an
      // asked-for dissolve runs.
      expect(board).toHaveAttribute("data-transition", "dissolve");
      expect(board).toHaveAttribute("data-transition-source", "explicit");
      expect(housing()).toHaveAttribute("data-technology", "led_matrix");
      cleanup();
      // A device too slow for it (the AWTRIX, a nominal 2 fps) falls back to
      // its default, none, with the reason attached.
      render(<DisplayPreview model="ulanzi_tc001_awtrix" message="HELLO" transition="dissolve" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-transition", "none");
      expect(screen.getByRole("img")).toHaveAttribute("data-transition-source", "fallback");
      expect(screen.getByRole("img")).toHaveAttribute("data-transition-fallback", "dissolve");
      cleanup();
      // A sequence player carries its frame budget into the transition.
      render(
        <DisplayPreview model={SEQUENCE_PANEL_MODEL as unknown as DeviceModel} message="HELLO" transition="dissolve" />,
      );
      expect(screen.getByRole("img")).toHaveAttribute("data-transition", "dissolve");
      expect(screen.getByRole("img")).toHaveAttribute("data-transition-frames", "32");
      cleanup();
      render(<DisplayPreview model={DEVICE_MODELS.max7219_4in1} message="HI" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-monochrome", "");
      expect(screen.getByRole("img")).toHaveAttribute("data-matrix-width", "32");
    });

    it("passes letterCase to an LED renderer, and a split-flap board ignores it", () => {
      // The accessible name follows the case drawn: upper by default, the
      // message's own with `letterCase="mixed"` on a face that has lowercase.
      render(<DisplayPreview model="hub75_64x32" message="Hello" />);
      expect(screen.getByRole("img", { name: "LED matrix preview: HELLO" })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="hub75_64x32" message="Hello" letterCase="mixed" />);
      expect(screen.getByRole("img", { name: "LED matrix preview: Hello" })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="vestaboard_note" message="Hello" letterCase="mixed" />);
      expect(screen.getByRole("img", { name: "Board preview: HELLO" })).toBeInTheDocument();
    });

    it("passes tileGap and blockPadding to an LED renderer (explicit over the model's default), and a split-flap board ignores them", () => {
      render(<DisplayPreview model="divoom_pixoo64" message="{63}{63}" />);
      expect(screen.getByRole("img")).not.toHaveAttribute("data-tile-gap");
      expect(screen.getByRole("img")).not.toHaveAttribute("data-block-padding");
      cleanup();
      render(<DisplayPreview model="divoom_pixoo64" message="{63}{63}" tileGap="fill" blockPadding={1} />);
      expect(screen.getByRole("img")).toHaveAttribute("data-tile-gap", "fill");
      expect(screen.getByRole("img")).toHaveAttribute("data-block-padding", "1");
      cleanup();
      // The model's own default, when the board chooses nothing.
      const padded: DeviceModel = {
        ...DEVICE_MODELS.hub75_64x32,
        id: "hub75_padded",
        layoutOptions: { blockPadding: { allowed: [0, 1], default: 1 } },
      };
      render(<DisplayPreview model={padded} message="{black/white:HI}" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-block-padding", "1");
      cleanup();
      render(<DisplayPreview model="vestaboard_note" message="{63}{63}" tileGap="fill" blockPadding={1} />);
      expect(screen.getByRole("img")).not.toHaveAttribute("data-tile-gap");
      expect(screen.getByRole("img")).not.toHaveAttribute("data-block-padding");
    });

    it("passes font to an LED renderer when the model offers it, changing the grid; a face it does not offer is ignored for model.font", () => {
      const twelve = "ABCDEFGHIJKL"; // 12 columns: whole in 3×5 (16 across), cut to 10 in 5×7
      render(<DisplayPreview model="divoom_pixoo64" message={twelve} />);
      expect(screen.getByRole("img")).toHaveAttribute("data-font", "3x5");
      expect(screen.getByRole("img", { name: `LED matrix preview: ${twelve}` })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="divoom_pixoo64" message={twelve} font="5x7" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-font", "5x7");
      expect(screen.getByRole("img", { name: "LED matrix preview: ABCDEFGHIJ" })).toBeInTheDocument();
      cleanup();
      // HUB75 64×32 offers only 5×7: a 3×5 request is dropped, with a dev warning.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<DisplayPreview model="hub75_64x32" message="HI" font="3x5" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-font", "5x7");
      expect(warn).toHaveBeenCalledWith(
        'LedMatrixDisplay: font="3x5" is not a value hub75_64x32 allows (font: "5x7"); using "5x7".',
      );
      cleanup();
      render(<DisplayPreview model="vestaboard_note" message="HI" font="3x5" />);
      expect(screen.getByRole("img")).toHaveAttribute("data-slot", "static-board-display");
    });

    it("takes a model object the same as an id", () => {
      render(<DisplayPreview model={DEVICE_MODELS.vestaboard_note} message="HELLO" />);
      expect(tiles()).toBe(3 * 15);
      cleanup();
      render(<DisplayPreview model={ACME} message="€12" />);
      const board = screen.getByRole("img", { name: "LED matrix preview: €12" });
      expect(board).toHaveAttribute("data-model", "acme_sign_48x12");
      expect(board).toHaveAttribute("data-matrix-width", "48");
      expect(board).toHaveAttribute("data-pixel-shape", "round");
    });

    it("throws for an unknown model id — never a Vestaboard", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(() => render(<DisplayPreview model="no_such_device" message="HI" />)).toThrow(
        /Unknown device model "no_such_device"/,
      );
      expect(document.querySelector("[data-slot=static-board-display]")).toBeNull();
    });

    it("refuses a split-flap model measured in pixels", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const bad = {
        ...DEVICE_MODELS.vestaboard_note,
        id: "odd",
        legacy: undefined,
        geometry: { kind: "pixels", width: 8, height: 8 },
      };
      expect(() => render(<DisplayPreview model={bad as DeviceModel} message="HI" />)).toThrow(/measured in pixels/);
    });
  });

  describe("cells in", () => {
    it("renders a cell grid on either technology, named by the underlying renderer", () => {
      const cells = parsed("{red:HOT} {black/white:UV 6}\n{icon:sun} 72° ♥");
      render(<DisplayPreview model="vestaboard_note" cells={cells} />);
      expect(screen.getByRole("img", { name: "Board preview: HOT UV 6 72♥ ♥" })).toBeInTheDocument();
      expect(tiles()).toBe(45);
      cleanup();
      render(<DisplayPreview model="vestaboard_flagship" cells={cells} code62Glyph="degree" />);
      expect(screen.getByRole("img", { name: "Board preview: HOT UV 6 72° °" })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="hub75_128x64" cells={cells} />);
      // 128×64 in 5×7: 8 rows × 21 cols; the grid above is 2×15 or so, so the
      // LED renderer reports the mismatch as it would for any caller.
      expect(screen.getByRole("img", { name: "LED matrix preview: HOT UV 6 sun 72° ♥" })).toBeInTheDocument();
      expect(screen.getByRole("img")).toHaveAttribute("data-cells-mismatch");
    });

    it("prefers cells to a message", () => {
      render(<DisplayPreview model="vestaboard_note" cells={parsed("CELLS")} message="MESSAGE" />);
      expect(screen.getByRole("img", { name: "Board preview: CELLS" })).toBeInTheDocument();
    });
  });

  describe("appearance options", () => {
    it("honours board_color on a model that lists it, and defaults to the model's first board colour", () => {
      render(<DisplayPreview model="vestaboard_flagship" message="HI" />);
      expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-dark)");
      cleanup();
      render(<DisplayPreview model="vestaboard_flagship" message="HI" appearance={{ board_color: "white" }} />);
      expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-light)");
      cleanup();
      render(
        <DisplayPreview model="vestaboard_flagship" message="HI" animated appearance={{ board_color: "white" }} />,
      );
      expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-light)");
    });

    it("ignores an override the model does not list — the key, or the value — with a dev warning", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<DisplayPreview model="vestaboard_flagship" message="HI" appearance={{ board_color: "red" }} />);
      expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-dark)");
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/board_color="red".*vestaboard_flagship.*black, white/);
      warn.mockClear();
      cleanup();
      // An LED model lists no options at all: board_color means nothing to it.
      render(
        <DisplayPreview
          model="divoom_pixoo64"
          message="HI"
          appearance={{ board_color: "white", pixel_shape: "round" }}
        />,
      );
      expect(screen.getByRole("img")).toHaveAttribute("data-pixel-shape", "square");
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[0][0]).toMatch(/board_color="white".*offers no board-level options/);
      warn.mockClear();
      cleanup();
      // A plugin model that does list pixel_shape gets it.
      const sign: DeviceModel = {
        ...ACME,
        appearance: { ...ACME.appearance, options: { pixel_shape: ["round", "square"] } },
      };
      expect(
        validateDeviceModel(JSON.parse(JSON.stringify({ ...ACME_SIGN_MODEL, appearance: sign.appearance }))).ok,
      ).toBe(true);
      render(<DisplayPreview model={sign} message="HI" appearance={{ pixel_shape: "square" }} />);
      expect(screen.getByRole("img")).toHaveAttribute("data-pixel-shape", "square");
      expect(warn).not.toHaveBeenCalled();
    });

    it("says nothing in a production build", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubEnv("NODE_ENV", "production");
      try {
        render(<DisplayPreview model="vestaboard_flagship" message="HI" appearance={{ board_color: "red" }} />);
        expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-dark)");
        expect(warn).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("resolveAppearanceOverrides is the gate, as pure data", () => {
      expect(resolveAppearanceOverrides(DEVICE_MODELS.vestaboard_flagship, { board_color: "white" })).toEqual({
        applied: { board_color: "white" },
        ignored: [],
      });
      expect(
        resolveAppearanceOverrides(DEVICE_MODELS.vestaboard_flagship, { board_color: "red", bezel: "#000" }),
      ).toEqual({
        applied: {},
        ignored: [
          'board_color="red" is not a value vestaboard_flagship offers (board_color: black, white)',
          'bezel="#000" is not an option vestaboard_flagship offers (options: board_color)',
        ],
      });
      expect(resolveAppearanceOverrides(DEVICE_MODELS.divoom_pixoo64, { board_color: "white" })).toEqual({
        applied: {},
        ignored: ['board_color="white": divoom_pixoo64 offers no board-level options'],
      });
      expect(resolveAppearanceOverrides(DEVICE_MODELS.divoom_pixoo64, undefined)).toEqual({ applied: {}, ignored: [] });
    });
  });

  describe("FiestaPanel, declared by its plugin", () => {
    it("validates both declarations as a plugin would ship them", () => {
      expect(validateDeviceModel(JSON.parse(JSON.stringify(FIESTAPANEL_SPLIT_FLAP_MODEL)))).toEqual({
        ok: true,
        errors: [],
      });
      expect(validateDeviceModel(JSON.parse(JSON.stringify(FIESTAPANEL_LED_MATRIX_MODEL)))).toEqual({
        ok: true,
        errors: [],
      });
    });

    it("renders the split-flap style as a panel at its declared size, which a board's own grid overrides", () => {
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="HELLO" />);
      expect(slot()).toBe("static-board-display");
      expect(tiles()).toBe(12 * 29);
      expect(screen.getByRole("img").querySelectorAll("[data-note-row-seam], [data-note-col-seam]")).toHaveLength(0);
      expect(housing()).toHaveAttribute("data-model", "fiestapanel_split_flap");
      // The panel always draws the heart on code 62 (a virtual board is a v2 set).
      cleanup();
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="72°" gridRows={4} gridCols={20} />);
      expect(tiles()).toBe(4 * 20);
      expect(screen.getByRole("img", { name: "Board preview: 72♥" })).toBeInTheDocument();
      cleanup();
      render(
        <DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="HI" appearance={{ board_color: "white" }} />,
      );
      expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-light)");
    });

    it("renders the LED-matrix style as a 192×96 matrix in the 5×7 face, every transition available", () => {
      render(<DisplayPreview model={FIESTAPANEL_LED_MATRIX_MODEL} message="HELLO" transition="cascade" />);
      const board = screen.getByRole("img", { name: "LED matrix preview: HELLO" });
      expect(board).toHaveAttribute("data-slot", "led-matrix-display");
      expect(board).toHaveAttribute("data-model", "fiestapanel_led_matrix");
      expect(board).toHaveAttribute("data-matrix-width", "192");
      expect(board).toHaveAttribute("data-matrix-height", "96");
      expect(board).toHaveAttribute("data-font", "5x7");
      expect(board).toHaveAttribute("data-pixel-shape", "square");
      expect(board).toHaveAttribute("data-transition", "cascade");
      expect(board).toHaveAttribute("data-transition-source", "explicit");
    });

    it("frame='tv' puts either renderer on a TvFrame's screen, with the set from `tv`", () => {
      render(
        <DisplayPreview
          model={FIESTAPANEL_SPLIT_FLAP_MODEL}
          message="HI"
          frame="tv"
          tv={{ diagonalInches: 65, aspect: { w: 16, h: 9 }, dimmed: 0.3, stand: false }}
        />,
      );
      expect(housing()).toHaveAttribute("data-frame", "tv");
      const tv = housing().querySelector("[data-slot=tv-frame]")!;
      expect(tv).toHaveAttribute("data-diagonal", "65");
      expect(tv).toHaveAttribute("data-aspect", (16 / 9).toFixed(4));
      expect(tv).toHaveAttribute("data-dimmed", "0.3");
      expect(tv).not.toHaveAttribute("data-stand");
      const board = screen.getByRole("img", { name: "Board preview: HI" });
      expect(board).toHaveAttribute("data-slot", "static-board-display");
      expect(tv.querySelector("[data-slot=tv-frame-screen]")!.contains(board)).toBe(true);
      // On the TV a split-flap board is bare flaps (bezel.test.tsx has the rest).
      expect(board).toHaveAttribute("data-bezel", "false");
      cleanup();
      render(<DisplayPreview model={FIESTAPANEL_LED_MATRIX_MODEL} message="HI" frame="tv" />);
      const led = screen.getByRole("img", { name: "LED matrix preview: HI" });
      expect(housing().querySelector("[data-slot=tv-frame-screen]")!.contains(led)).toBe(true);
      // An LED board keeps its housing on the TV until that is decided (spec §7.5).
      expect(led).not.toHaveAttribute("data-bezel");
      // Unset `tv` is the default set.
      expect(housing().querySelector("[data-slot=tv-frame]")).toHaveAttribute("data-diagonal", "55");
    });

    it("frame='tv' offline hides the board and announces the status; a non-FiestaPanel model may be framed too", () => {
      render(<DisplayPreview model="vestaboard_note" message="HI" frame="tv" tv={{ offline: true }} />);
      expect(screen.getByRole("status")).toHaveTextContent("No signal");
      expect(screen.queryByRole("img")).toBeNull();
      expect(housing().querySelector("[data-slot=static-board-display]")).toBeInTheDocument();
    });

    it("frame='none' (the default) draws the bare board and records it on the housing", () => {
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="HI" />);
      expect(housing()).toHaveAttribute("data-frame", "none");
      expect(document.querySelector("[data-slot=tv-frame]")).toBeNull();
      expect(document.querySelectorAll("[data-slot]")).toHaveLength(2); // the housing and the board
      cleanup();
      // `tv` without the frame is inert.
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="HI" tv={{ offline: true }} />);
      expect(document.querySelector("[data-slot=tv-frame]")).toBeNull();
      expect(screen.getByRole("img", { name: "Board preview: HI" })).toBeInTheDocument();
    });
  });

  describe("content (02 Display / LED & Panel, Content = Message | Sample)", () => {
    const ledLabel = () => screen.getByRole("img").getAttribute("aria-label");

    it("draws `lines` on an LED with line 2 green and line 3 orange", () => {
      render(<DisplayPreview model="divoom_pixoo64" lines={["72° SUNNY", "N JUDAH 4", "HI 78"]} />);
      expect(ledLabel()).toBe("LED matrix preview: 72° SUNNY N JUDAH 4 HI 78");
      cleanup();
      // Same bytes as the equivalent markup: the lines are only a message.
      render(
        <DisplayPreview
          model="divoom_pixoo64"
          message={displayLinesMarkup(["72° SUNNY", "N JUDAH 4", "HI 78"], "led_matrix")}
        />,
      );
      expect(ledLabel()).toBe("LED matrix preview: 72° SUNNY N JUDAH 4 HI 78");
    });

    it("draws `lines` plainly on split-flap", () => {
      render(<DisplayPreview model="vestaboard_flagship" lines={["GOOD MORNING", "N JUDAH 4"]} />);
      expect(screen.getByRole("img", { name: "Board preview: GOOD MORNING N JUDAH 4" })).toBeInTheDocument();
    });

    it("lets `message` and `cells` win over `lines`", () => {
      render(<DisplayPreview model="vestaboard_note" message="HELLO" lines={["IGNORED"]} />);
      expect(screen.getByRole("img", { name: "Board preview: HELLO" })).toBeInTheDocument();
      cleanup();
      render(<DisplayPreview model="vestaboard_note" cells={parsed("CELLS")} lines={["IGNORED"]} />);
      expect(screen.getByRole("img", { name: "Board preview: CELLS" })).toBeInTheDocument();
    });

    it('draws the model\'s sample for `content="sample"`, over any message, cells or lines', () => {
      render(<DisplayPreview model="ulanzi_tc001_awtrix" content="sample" message="NOPE" lines={["NOPE"]} />);
      expect(ledLabel()).toBe("LED matrix preview: 72° OK");
      expect(housing()).toHaveAttribute("data-content", "sample");
      cleanup();
      render(<DisplayPreview model="divoom_pixoo64" content="sample" cells={parsed("NOPE")} />);
      expect(ledLabel()).toMatch(/^LED matrix preview: MON OCT 3 09:30 STANDUP/);
      cleanup();
      render(<DisplayPreview model="vestaboard_note" content="sample" />);
      expect(screen.getByRole("img", { name: /^Board preview: GOOD MORNING N JUDAH 4 MIN/ })).toBeInTheDocument();
    });

    it("sizes the sample to the board actually drawn, rows as well as columns", () => {
      const name = () => screen.getByRole("img").getAttribute("aria-label");
      // A panel's own 3 × 15 grid: the Note sample.
      render(<DisplayPreview model="vestaboard_panel" content="sample" gridRows={3} gridCols={15} />);
      expect(name()).toBe("Board preview: GOOD MORNING N JUDAH 4 MIN");
      cleanup();
      // Three rows but 29 wide: still the 3-line sample, never the 6-line greeting cut off.
      render(<DisplayPreview model="vestaboard_panel" content="sample" gridRows={3} gridCols={29} />);
      expect(name()).toBe("Board preview: GOOD MORNING N JUDAH 4 MIN");
      expect(tiles()).toBe(3 * 29);
      cleanup();
      // A note array with no notesWide / notesTall draws one Note, as the renderer does.
      render(<DisplayPreview model="vestaboard_note_array" content="sample" />);
      expect(name()).toBe("Board preview: GOOD MORNING N JUDAH 4 MIN");
      // Sized to that one Note (15 × 3): the greeting on the top row, no blank row above it.
      const flaps = [...screen.getByRole("img").querySelectorAll("[data-note-tile]")];
      expect(flaps).toHaveLength(3 * 15);
      expect(
        flaps
          .slice(0, 15)
          .map((t) => t.textContent || " ")
          .join("")
          .trimEnd(),
      ).toBe("GOOD MORNING");
      cleanup();
      // Only notesTall: one Note wide, two tall (15 × 6), the Note sample centred.
      render(<DisplayPreview model="vestaboard_note_array" content="sample" notesTall={2} />);
      expect(name()).toBe("Board preview: GOOD MORNING N JUDAH 4 MIN");
      expect(tiles()).toBe(6 * 15);
      cleanup();
      render(<DisplayPreview model="vestaboard_note_array" content="sample" notesWide={2} notesTall={1} />);
      expect(name()).toBe("Board preview: GOOD MORNING N JUDAH 4 MIN");
      cleanup();
      render(<DisplayPreview model="vestaboard_note_array" content="sample" notesWide={2} notesTall={2} />);
      expect(name()).toBe("Board preview: GOOD MORNING SUNNY HI 78 LO 61 N JUDAH 4 MIN");
      cleanup();
      // A fixed-size model ignores a stray gridCols: the Flagship is 22 × 6.
      render(<DisplayPreview model="vestaboard_flagship" content="sample" gridCols={15} />);
      expect(name()).toBe("Board preview: GOOD MORNING SUNNY HI 78 LO 61 N JUDAH 4 MIN");
      cleanup();
      render(<DisplayPreview model="divoom_pixoo64" content="sample" font="5x7" />);
      expect(ledLabel()).toBe("LED matrix preview: 72° SUNNY N JUDAH 4 HI 78");
      cleanup();
      render(<DisplayPreview model="p10_hub12_32x16" content="sample" />);
      expect(ledLabel()).toBe("LED matrix preview: 72°");
      cleanup();
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} content="sample" frame="tv" />);
      expect(name()).toBe("Board preview: GOOD MORNING SUNNY HI 78 LO 61 N JUDAH 4 MIN");
    });

    it("marks Message content on the housing by default, and leaves the default render unchanged", () => {
      render(<DisplayPreview model="vestaboard_note" message="HELLO" />);
      expect(housing()).toHaveAttribute("data-content", "message");
      expect(screen.getByRole("img", { name: "Board preview: HELLO" })).toBeInTheDocument();
    });
  });

  it("passes labels and className through to whichever renderer it picks", () => {
    render(<DisplayPreview model="vestaboard_note" message="HI" previewLabel="Lobby" className="shadow-none" />);
    expect(screen.getByRole("img", { name: "Lobby" })).toHaveClass("shadow-none");
    cleanup();
    render(
      <DisplayPreview
        model="ulanzi_tc001_awtrix"
        message="HI"
        messageLabel={(t) => `Clock: ${t}`}
        className="shadow-none"
      />,
    );
    expect(screen.getByRole("img", { name: "Clock: HI" })).toHaveClass("shadow-none");
    cleanup();
    render(<DisplayPreview model="vestaboard_note" message={null} emptyLabel="Nothing yet" />);
    expect(screen.getByRole("img", { name: "Nothing yet" })).toBeInTheDocument();
    cleanup();
    // A blank grid of the device's own size: no mismatch, so nothing for the
    // LED renderer to shout about, and the empty label stands.
    const grid = ledGridLayout(ledSpecForModel(DEVICE_MODELS.hub75_64x32)!);
    const blank: BoardToken = { type: "char", value: " " };
    const cells: BoardToken[][] = Array.from({ length: grid.rows }, () =>
      Array.from({ length: grid.cols }, () => blank),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<DisplayPreview model="hub75_64x32" cells={cells} emptyLabel="Nothing yet" />);
    expect(screen.getByRole("img", { name: "Nothing yet" })).toBeInTheDocument();
    expect(screen.getByRole("img")).not.toHaveAttribute("data-cells-mismatch");
    expect(error).not.toHaveBeenCalled();
  });

  describe("a cells geometry outside the panel bounds", () => {
    const tiny: DeviceModel = {
      ...FIESTAPANEL_SPLIT_FLAP_MODEL,
      id: "tiny_flap",
      geometry: { kind: "cells", rows: 2, cols: 10 },
    };
    const huge: DeviceModel = {
      ...FIESTAPANEL_SPLIT_FLAP_MODEL,
      id: "huge_flap",
      geometry: { kind: "cells", rows: 100, cols: 130 },
    };

    it("is drawn at the clamped size, marked on the housing, and warned about in dev", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<DisplayPreview model={tiny} message="HI" />);
      // A split-flap model is never smaller than a Note (the 1 × 5 floor is LED-only): 3 × 15.
      expect(tiles()).toBe(3 * 15);
      expect(housing()).toHaveAttribute("data-geometry-clamped", "2×10 → 3×15");
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/tiny_flap.*2×10.*3×15/);
      warn.mockClear();
      cleanup();
      render(<DisplayPreview model={huge} message="HI" />);
      expect(housing()).toHaveAttribute("data-geometry-clamped", "100×130 → 96×128");
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockClear();
      cleanup();
      // A grid inside the bounds is not marked.
      render(<DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="HI" />);
      expect(housing()).not.toHaveAttribute("data-geometry-clamped");
      expect(warn).not.toHaveBeenCalled();
    });

    it("says nothing in a production build, but still marks the housing", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubEnv("NODE_ENV", "production");
      try {
        render(<DisplayPreview model={tiny} message="HI" />);
        expect(housing()).toHaveAttribute("data-geometry-clamped");
        expect(warn).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });
});

describe("DisplayPreview bitmap layers", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const layer = { x: 0, y: 0, width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(255) };

  it("hands layers to an LED matrix", () => {
    render(<DisplayPreview model="divoom_pixoo64" message="HI" layers={[layer, layer]} />);
    expect(slot()).toBe("led-matrix-display");
    expect(screen.getByRole("img")).toHaveAttribute("data-layers", "2");
  });

  it("a split-flap board ignores them: the same board, with or without layers", () => {
    const { container } = render(<DisplayPreview model="vestaboard_flagship" message="HELLO" />);
    const without = container.innerHTML;
    cleanup();
    const { container: withLayers } = render(
      <DisplayPreview model="vestaboard_flagship" message="HELLO" layers={[layer]} transition="flip" />,
    );
    expect(slot()).toBe("board-display");
    expect(screen.getByRole("img")).not.toHaveAttribute("data-layers");
    cleanup();
    const { container: staticWithLayers } = render(
      <DisplayPreview model="vestaboard_flagship" message="HELLO" layers={[layer]} />,
    );
    expect(staticWithLayers.innerHTML).toBe(without);
    expect(withLayers).toBeDefined();
  });
});
