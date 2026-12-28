import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TemplateEditor } from "./template-editor";

/*
 * The kit's own editor draws its colour tiles from the device's palette
 * (`tileColors`, from `resolveTilePalette`), as its toolbar swatches do: on a
 * white Vestaboard `{{white}}` shows black and is named so.
 */
const WHITE_BOARD = { "69": "#1a1a1a", "70": "#ffffff" };
const tileColour = (label: Element) => (label.closest("[data-drag-handle]") as HTMLElement).style.backgroundColor;

describe("TemplateEditor · colour tiles follow the device's palette", () => {
  it("names and draws each tile as the board shows it", async () => {
    // Only {{white}} is written: the black tile can come only from the palette.
    render(<TemplateEditor value="{{white}}" onChange={vi.fn()} showToolbar={false} tileColors={WHITE_BOARD} />);
    const shownBlack = await screen.findByLabelText("black color tile");
    expect(tileColour(shownBlack)).toBe("rgb(26, 26, 26)");
    expect(screen.queryByLabelText("white color tile")).toBeNull();
  });

  it("without a palette, each tile is its own colour", async () => {
    render(<TemplateEditor value="{{white}}" onChange={vi.fn()} showToolbar={false} />);
    expect(tileColour(await screen.findByLabelText("white color tile"))).toBe("rgb(255, 255, 255)");
  });
});
