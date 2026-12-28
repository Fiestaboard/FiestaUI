import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FILL_SPACE_REPEAT_VAR } from "./constants";
import { FormattingPickerContent } from "./formatting-picker-content";

const FORMATTING = {
  center: { syntax: "{{center}}", description: "Center the line" },
  fill_space_repeat: { syntax: `{{${FILL_SPACE_REPEAT_VAR}:-}}` },
};

const WHITE_BOARD = { "69": "#1a1a1a", "70": "#ffffff" } as const;

const renderPicker = (props: Partial<React.ComponentProps<typeof FormattingPickerContent>> = {}) => {
  const onInsert = vi.fn();
  render(<FormattingPickerContent formatting={FORMATTING} onInsert={onInsert} {...props} />);
  return onInsert;
};

describe("FormattingPickerContent", () => {
  it("says so when there is no formatting to offer", () => {
    render(<FormattingPickerContent onInsert={vi.fn()} />);
    expect(screen.getByText("No formatting options available")).toBeInTheDocument();
  });

  it("inserts a plain option's syntax", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    await user.click(screen.getByRole("button", { name: /center/i }));
    expect(onInsert).toHaveBeenCalledWith("{{center}}");
  });

  it("opens the colour picker for the repeat option, and goes back", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    await user.click(screen.getByRole("button", { name: /fill space repeat/i }));
    expect(onInsert).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "← Back" }));
    expect(screen.getByRole("button", { name: /center/i })).toBeInTheDocument();
  });

  it("inserts a repeat of the chosen colour, then closes the colour picker", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    await user.click(screen.getByRole("button", { name: /fill space repeat/i }));
    await user.click(screen.getByRole("button", { name: "Red color" }));
    expect(onInsert).toHaveBeenCalledWith(`{{${FILL_SPACE_REPEAT_VAR}:red}}`);
    expect(screen.queryByRole("button", { name: "Red color" })).not.toBeInTheDocument();
  });

  it("inserts a custom pattern, and only once one is typed", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    await user.click(screen.getByRole("button", { name: /fill space repeat/i }));
    const use = screen.getByRole("button", { name: "Use" });
    expect(use).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Or custom pattern:" }), "=-");
    await user.click(use);
    expect(onInsert).toHaveBeenCalledWith(`{{${FILL_SPACE_REPEAT_VAR}:=-}}`);
  });

  it("ignores an empty custom-pattern submit", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker();
    await user.click(screen.getByRole("button", { name: /fill space repeat/i }));
    await user.type(screen.getByRole("textbox", { name: "Or custom pattern:" }), "{Enter}");
    expect(onInsert).not.toHaveBeenCalled();
  });

  it("draws and names each colour swatch as the board shows it, and inserts its own colour", async () => {
    const user = userEvent.setup();
    const onInsert = renderPicker({ tileColors: WHITE_BOARD });
    await user.click(screen.getByRole("button", { name: /fill space repeat/i }));
    const shownBlack = screen.getByRole("button", { name: "Black color" });
    expect(shownBlack).toHaveClass("bg-board-black");
    await user.click(shownBlack);
    expect(onInsert).toHaveBeenLastCalledWith(`{{${FILL_SPACE_REPEAT_VAR}:white}}`);
  });
});
