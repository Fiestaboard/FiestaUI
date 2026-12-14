import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TemplateEditor, type TemplateEditorProps } from "./template-editor";

/*
 * LED-WALK-1 (2026-12-12), the LED text editor as a new user meets it:
 * L1-1 spaces are spaces, L1-2 the board's rows are the template's rows, and
 * L1-9 a text colour picked with nothing selected colours what is typed next.
 * A real TipTap editor in jsdom; typing goes through the DOM, as ProseMirror
 * reads it in a browser.
 */

const TOOLBAR = { templateVariables: { variables: { weather: ["temperature"] }, colors: { red: 63 } } };

async function mount(props: Partial<TemplateEditorProps> & { value: string }) {
  const onChange = vi.fn();
  vi.useFakeTimers();
  const utils = render(
    <TemplateEditor onChange={onChange} toolbarProps={TOOLBAR} charset="led_5x7" boardLines={13} {...props} />,
  );
  await act(async () => {
    await vi.runAllTimersAsync();
  });
  vi.useRealTimers();
  const textbox = screen.getByRole("textbox", { name: "Template editor" });
  return { ...utils, onChange, textbox };
}

const lastValue = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls.at(-1)?.[0] as string | undefined;

/** The template's lines with the board's blank padding rows dropped. */
const usedText = (value: string | undefined) => (value ?? "").replace(/\n+$/, "");

/**
 * A caret in the surface after `text` on line `line` (1-based), or at the
 * start of that line when `text` is "". ProseMirror reads a DOM selection
 * on `selectionchange` while it has focus.
 */
async function caretAfter(textbox: HTMLElement, text: string, line = 1) {
  textbox.focus();
  const p = textbox.querySelector("p")!;
  // Lines are the runs of text nodes between <br>s.
  const lines: Text[][] = [[]];
  for (const child of Array.from(p.childNodes)) {
    if (child.nodeName === "BR") lines.push([]);
    else if (child.nodeType === Node.TEXT_NODE) lines[lines.length - 1].push(child as Text);
  }
  const nodes = lines[line - 1];
  let target: Text = nodes[0];
  let offset = 1; // after the leading caret anchor
  for (const node of nodes) {
    const i = text === "" ? -1 : node.data.indexOf(text);
    if (i !== -1) {
      target = node;
      offset = i + text.length;
      break;
    }
  }
  const range = document.createRange();
  range.setStart(target, offset);
  range.collapse(true);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  await act(async () => {
    document.dispatchEvent(new Event("selectionchange"));
    await new Promise((r) => setTimeout(r, 40));
  });
}

/** Let TipTap's deferred focus (a frame) and ProseMirror's selection read run. */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 60));
  });

describe("L1-1: a space is a space", () => {
  it("writes a space the browser typed as U+00A0 as an ordinary space", async () => {
    // Chromium writes U+00A0 for a space typed where the paragraph's
    // white-space collapses spaces; the board has no such character.
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    await userEvent.setup().keyboard("Good\u00a0morning!");
    expect(usedText(lastValue(onChange))).toBe("Good morning!");
  });

  it("marks no cell in an ordinary sentence typed with U+00A0 spaces", async () => {
    const { textbox } = await mount({ value: "" });
    await caretAfter(textbox, "");
    await userEvent.setup().keyboard("Good\u00a0morning!");
    expect(textbox.querySelectorAll(".charset-warning")).toHaveLength(0);
  });

  it("keeps typed spaces as spaces in the stylesheet: the row's white-space preserves them", () => {
    // `nowrap` collapses spaces, so a browser types U+00A0 to keep the one
    // the user pressed visible; `pre` keeps U+0020 and still never wraps.
    const css = readFileSync(resolve(process.cwd(), "src/styles/editor.css"), "utf8");
    const row = css.match(/\n\.ProseMirror > p \{([^}]*)\}/)?.[1] ?? "";
    expect(row).toMatch(/white-space:\s*pre;/);
  });
});

describe("L1-1: a page saved with U+00A0 spaces", () => {
  it("opens with no cell marked: a U+00A0 draws as the blank a space is", async () => {
    const { textbox } = await mount({ value: "Good\u00a0morning\u00a0all" });
    expect(textbox.querySelectorAll(".charset-warning")).toHaveLength(0);
  });
});

describe("L1-2: the board's rows are the template's rows", () => {
  it("counts an empty page as zero used lines", async () => {
    await mount({ value: "" });
    expect(screen.getByText("0 / 13 lines")).toBeInTheDocument();
  });

  it("counts the lines up to the last one with content", async () => {
    await mount({ value: "HI\n\nTHERE" });
    expect(screen.getByText("3 / 13 lines")).toBeInTheDocument();
  });

  it("moves Enter at the end of row 1 into the blank row below, keeping 13 rows", async () => {
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await user.keyboard("Hi{Enter}Yo");
    const value = lastValue(onChange) ?? "";
    expect(value.split("\n")).toHaveLength(13);
    expect(usedText(value)).toBe("Hi\nYo");
    expect(screen.getByText("2 / 13 lines")).toBeInTheDocument();
    expect(screen.queryByText(/exceeds/)).toBeNull();
  });

  it("moves Enter into the blank row below without pushing the rows under it down", async () => {
    const { textbox, onChange } = await mount({ value: "HI\n\nTHREE" });
    await caretAfter(textbox, "HI");
    await userEvent.setup().keyboard("{Enter}YO");
    expect(usedText(lastValue(onChange))).toBe("HI\nYO\nTHREE");
  });

  it("keeps the board's rows after everything is selected and deleted", async () => {
    const { textbox, onChange } = await mount({ value: "A\nB\nC", boardLines: 3 });
    textbox.focus();
    const user = userEvent.setup();
    await caretAfter(textbox, "A");
    await user.keyboard("{Control>}a{/Control}{Delete}");
    expect(textbox.querySelectorAll("p br")).toHaveLength(2);
    expect(lastValue(onChange)).toBe("\n\n");
  });

  it("clears the last-row message after four seconds", async () => {
    const { textbox } = await mount({ value: "A\nB\nC", boardLines: 3 });
    await caretAfter(textbox, "C", 3);
    await userEvent.setup().keyboard("{Enter}");
    expect(screen.getByText("Row 3 is the last row on the board")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 4100));
    });
    expect(screen.queryByText("Row 3 is the last row on the board")).toBeNull();
  }, 10000);

  it("adds nothing for Enter at the end of the board's last row, and says so", async () => {
    const { textbox, onChange } = await mount({ value: "A\nB\nC", boardLines: 3 });
    await caretAfter(textbox, "C", 3);
    await userEvent.setup().keyboard("{Enter}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("Row 3 is the last row on the board")).toBeInTheDocument();
  });
});

describe("L1-9: a text colour with nothing selected", () => {
  async function pickRedText() {
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Colors" }));
    await user.click(screen.getByRole("button", { name: "Red text" }));
    await settle();
    return { textbox, onChange, user };
  }

  it("gives focus back to the template after the pick", async () => {
    const { textbox } = await pickRedText();
    expect(document.activeElement).toBe(textbox);
  });

  it("colours the text typed next", async () => {
    const { onChange, user } = await pickRedText();
    await user.keyboard("RED");
    expect(usedText(lastValue(onChange))).toBe("{{red:RED}}");
  });

  it("shows the pending colour pressed when the picker opens again", async () => {
    const { user } = await pickRedText();
    await user.click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByRole("button", { name: "Red text" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Blue text" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("L1-9: ending and showing a waiting colour", () => {
  async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole("button", { name: "Colors" }));
    await user.click(screen.getByRole("button", { name }));
    await settle();
  }

  it("ends a colour started with nothing selected when it is picked again", async () => {
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await pick(user, "Red text");
    await user.keyboard("RED");
    await pick(user, "Red text");
    await user.keyboard(" plain");
    expect(usedText(lastValue(onChange))).toBe("{{red:RED}} plain");
  });

  it("shows a waiting block colour pressed", async () => {
    const { textbox } = await mount({ value: "" });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await pick(user, "Red block");
    await user.click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByRole("button", { name: "Red block" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Blue block" })).toHaveAttribute("aria-pressed", "false");
  });

  it("says a text colour applies to what is typed next when nothing is selected", async () => {
    const { textbox } = await mount({ value: "HOT" });
    await caretAfter(textbox, "");
    await userEvent.setup().click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByText("Colors what you type next")).toBeInTheDocument();
  });

  it("says a text colour applies to the selection when there is one", async () => {
    const { textbox } = await mount({ value: "HOT" });
    textbox.focus();
    const t = Array.from(textbox.querySelector("p")!.childNodes).find((n) => n.textContent?.includes("HOT")) as Text;
    const range = document.createRange();
    range.setStart(t, t.data.indexOf("HOT"));
    range.setEnd(t, t.data.indexOf("HOT") + 3);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => {
      document.dispatchEvent(new Event("selectionchange"));
      await new Promise((r) => setTimeout(r, 40));
    });
    await userEvent.setup().click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByText("Colors the selected text")).toBeInTheDocument();
  });
});

describe("L1-9 on the touch toolbar's Text color sheet (FABLE-UI-456)", () => {
  // Alpha's touch bar opens the same picker in a bottom sheet; it must show
  // the waiting colour pressed and the right hint, as the desktop popover does.
  const TOUCH = { ...TOOLBAR, size: "touch" as const };
  const sheet = () => within(document.querySelector<HTMLElement>('[data-slot="sheet-content"]')!);
  async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole("button", { name: "Text color" }));
    await user.click(sheet().getByRole("button", { name }));
    await settle();
  }

  it("shows a waiting text colour pressed when the sheet opens again", async () => {
    const { textbox } = await mount({ value: "", toolbarProps: TOUCH });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await pick(user, "Red text");
    await user.click(screen.getByRole("button", { name: "Text color" }));
    expect(sheet().getByRole("button", { name: "Red text" })).toHaveAttribute("aria-pressed", "true");
    expect(sheet().getByRole("button", { name: "Blue text" })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows a waiting block colour pressed when the sheet opens again", async () => {
    const { textbox } = await mount({ value: "", toolbarProps: TOUCH });
    await caretAfter(textbox, "");
    const user = userEvent.setup();
    await pick(user, "Red block");
    await user.click(screen.getByRole("button", { name: "Text color" }));
    expect(sheet().getByRole("button", { name: "Red block" })).toHaveAttribute("aria-pressed", "true");
    expect(sheet().getByRole("button", { name: "Blue block" })).toHaveAttribute("aria-pressed", "false");
  });

  it("says a text colour applies to what is typed next when nothing is selected", async () => {
    const { textbox } = await mount({ value: "HOT", toolbarProps: TOUCH });
    await caretAfter(textbox, "");
    await userEvent.setup().click(screen.getByRole("button", { name: "Text color" }));
    expect(sheet().getByText("Colors what you type next")).toBeInTheDocument();
  });

  it("says a text colour applies to the selection when there is one", async () => {
    const { textbox } = await mount({ value: "HOT", toolbarProps: TOUCH });
    textbox.focus();
    const t = Array.from(textbox.querySelector("p")!.childNodes).find((n) => n.textContent?.includes("HOT")) as Text;
    const range = document.createRange();
    range.setStart(t, t.data.indexOf("HOT"));
    range.setEnd(t, t.data.indexOf("HOT") + 3);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => {
      document.dispatchEvent(new Event("selectionchange"));
      await new Promise((r) => setTimeout(r, 40));
    });
    await userEvent.setup().click(screen.getByRole("button", { name: "Text color" }));
    expect(sheet().getByText("Colors the selected text")).toBeInTheDocument();
  });
});

describe("pasting several lines", () => {
  async function paste(textbox: HTMLElement, text: string) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (type: string) => (type === "text/plain" ? text : ""),
        types: ["text/plain"],
        items: [],
        files: [],
      },
    });
    await act(async () => {
      textbox.dispatchEvent(event);
      await new Promise((r) => setTimeout(r, 40));
    });
  }

  it("puts each pasted line on its own row, keeping the board's rows", async () => {
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    await paste(textbox, "ONE\r\nTWO\nTHREE");
    const value = lastValue(onChange) ?? "";
    expect(usedText(value)).toBe("ONE\nTWO\nTHREE");
    expect(value.split("\n")).toHaveLength(13);
  });

  it("parses the template forms on each pasted line", async () => {
    const { textbox, onChange } = await mount({ value: "" });
    await caretAfter(textbox, "");
    await paste(textbox, "{{weather.temperature}}\n{{red:HOT}}");
    expect(usedText(lastValue(onChange))).toBe("{{weather.temperature}}\n{{red:HOT}}");
    expect(textbox.querySelectorAll(".charset-warning")).toHaveLength(0);
  });
});
