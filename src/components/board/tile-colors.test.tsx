import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DEVICE_MODELS, type DeviceModel } from "../../lib/devices";
import { FIESTAPANEL_SPLIT_FLAP_MODEL } from "../../lib/plugin-model-fixtures";
import { BoardDisplay } from "./board-display";
import { BoardTeaser } from "./board-teaser";
import { BoardViewport } from "./board-viewport";
import { DisplayPreview } from "./display-preview";
import { ScaledBoardDisplay } from "./scaled-board-display";
import { StaticBoardDisplay } from "./static-board-display";

/*
 * Colour tiles are drawn from the palette a device model declares
 * (`appearance.tileColors`), chosen by the board's settings — not from a
 * "white board" rule the kit knows about. White (69) and black (70) are the
 * codes a white Vestaboard swaps.
 */

const WHITE = "rgb(255, 255, 255)";
const BLACK = "rgb(26, 26, 26)"; // BOARD_COLORS.black, #1a1a1a
const RED = "rgb(235, 64, 52)";

/** The concrete colours of the tiles' leaves, in document order (housing colours are CSS variables). */
const leafColors = (root: Element = screen.getByRole("img")) =>
  Array.from(root.querySelectorAll<HTMLElement>("[style]"))
    .map((el) => el.style.backgroundColor)
    .filter((c) => c.startsWith("rgb"));

/** A split-flap model that offers a white housing but declares no tile colours. */
const UNDECLARED: DeviceModel = {
  ...DEVICE_MODELS.vestaboard_note,
  id: "acme_flap",
  appearance: { boardColors: ["black", "white"], options: { board_color: ["black", "white"] } },
};

afterEach(cleanup);

describe("DisplayPreview draws colour tiles from the model's palette", () => {
  it("swaps white and black on a white Vestaboard, static and animated", () => {
    render(<DisplayPreview model="vestaboard_note" message="{69}{70}{63}" appearance={{ board_color: "white" }} />);
    expect(leafColors()).toEqual([BLACK, WHITE, RED]);
    cleanup();
    render(
      <DisplayPreview model="vestaboard_note" message="{69}{70}{63}" animated appearance={{ board_color: "white" }} />,
    );
    expect(leafColors()).toEqual([BLACK, WHITE, RED]);
  });

  it("draws codes as named on a black Vestaboard", () => {
    render(<DisplayPreview model="vestaboard_note" message="{69}{70}" />);
    expect(leafColors()).toEqual([WHITE, BLACK]);
  });

  it("keeps FiestaPanel's split-flap style swapping on a white board", () => {
    render(
      <DisplayPreview model={FIESTAPANEL_SPLIT_FLAP_MODEL} message="{69}{70}" appearance={{ board_color: "white" }} />,
    );
    expect(leafColors()).toEqual([BLACK, WHITE]);
  });

  it("does not swap for a model that declares no tile colours, even with a white housing", () => {
    render(<DisplayPreview model={UNDECLARED} message="{69}{70}" appearance={{ board_color: "white" }} />);
    expect(screen.getByRole("img").style.backgroundColor).toBe("var(--color-board-bezel-light)");
    expect(leafColors()).toEqual([WHITE, BLACK]);
  });

  it("follows a plugin's own palette, whatever its colours", () => {
    const tinted: DeviceModel = {
      ...UNDECLARED,
      appearance: { ...UNDECLARED.appearance, tileColors: { board_color: { white: { "63": "#000000" } } } },
    };
    render(<DisplayPreview model={tinted} message="{63}{64}" appearance={{ board_color: "white" }} />);
    expect(leafColors()[0]).toBe("rgb(0, 0, 0)");
    expect(leafColors()[1]).not.toBe("rgb(0, 0, 0)");
  });
});

describe("the board renderers take an explicit palette", () => {
  const palette = { "69": "#1a1a1a", "70": "#ffffff" } as const;

  it("StaticBoardDisplay", () => {
    render(<StaticBoardDisplay message="{69}{70}" deviceType="note" tileColors={palette} />);
    expect(leafColors()).toEqual([BLACK, WHITE]);
  });

  it("BoardDisplay, static and animated", () => {
    render(<BoardDisplay message="{69}{70}" deviceType="note" isStatic tileColors={palette} />);
    expect(leafColors()).toEqual([BLACK, WHITE]);
    cleanup();
    render(<BoardDisplay message="{69}{70}" deviceType="note" tileColors={palette} />);
    expect(leafColors()).toEqual([BLACK, WHITE]);
  });

  it("BoardTeaser", () => {
    const { container } = render(<BoardTeaser teaser="{69}{70}" tileColors={palette} />);
    expect(leafColors(container)).toEqual([BLACK, WHITE]);
  });

  it("ScaledBoardDisplay and BoardViewport pass it through", () => {
    const { container } = render(<ScaledBoardDisplay message="{69}{70}" deviceType="note" tileColors={palette} />);
    expect(leafColors(container)).toEqual([BLACK, WHITE]);
    cleanup();
    const viewport = render(<BoardViewport message="{69}{70}" deviceType="note" tileColors={palette} />);
    expect(leafColors(viewport.container)).toEqual([BLACK, WHITE]);
  });

  it("a mounted board redraws when its palette changes", () => {
    const { rerender } = render(<BoardDisplay message="{69}{70}" deviceType="note" tileColors={{}} />);
    expect(leafColors()).toEqual([WHITE, BLACK]);
    rerender(<BoardDisplay message="{69}{70}" deviceType="note" tileColors={palette} />);
    expect(leafColors()).toEqual([BLACK, WHITE]);
  });

  it("an explicit empty palette means no swap, even with a white housing", () => {
    render(<StaticBoardDisplay message="{69}{70}" deviceType="note" boardType="white" tileColors={{}} />);
    expect(leafColors()).toEqual([WHITE, BLACK]);
  });

  it("with no palette, boardType='white' keeps its old swap (deprecated fallback)", () => {
    render(<StaticBoardDisplay message="{69}{70}" deviceType="note" boardType="white" />);
    expect(leafColors()).toEqual([BLACK, WHITE]);
  });
});
