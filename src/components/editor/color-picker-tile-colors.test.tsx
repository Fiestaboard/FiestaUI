import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "../overlays/tooltip";
import { ColorPickerContent } from "./color-picker-content";

/*
 * The tile swatches are drawn and named as the target board shows them — from
 * the device model's palette — while each still inserts its own token. On a
 * white Vestaboard, `{{white}}` (69) shows black, so the swatch that inserts it
 * reads "black".
 */

const WHITE_BOARD = { "69": "#1a1a1a", "70": "#ffffff" } as const;

const renderPicker = (props: Partial<React.ComponentProps<typeof ColorPickerContent>> = {}) => {
  const onInsert = vi.fn();
  render(
    <TooltipProvider>
      <ColorPickerContent onInsert={onInsert} {...props} />
    </TooltipProvider>,
  );
  return onInsert;
};

describe("ColorPickerContent · tile swatches follow the device's palette", () => {
  it("names and draws each swatch as the board shows it, and inserts its own token", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker({ tileColors: WHITE_BOARD });
    const shownBlack = screen.getByRole("option", { name: "Black color" });
    expect(shownBlack).toHaveClass("bg-board-black");
    await user.click(shownBlack);
    expect(onInsert).toHaveBeenLastCalledWith("{{white}}");
    await user.click(screen.getByRole("option", { name: "White color" }));
    expect(onInsert).toHaveBeenLastCalledWith("{{black}}");
    await user.click(screen.getByRole("option", { name: "Red color" }));
    expect(onInsert).toHaveBeenLastCalledWith("{{red}}");
  });

  it("without a palette, every swatch is its own colour", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    const white = screen.getByRole("option", { name: "White color" });
    expect(white).toHaveClass("bg-board-white");
    await user.click(white);
    expect(onInsert).toHaveBeenLastCalledWith("{{white}}");
  });
});
