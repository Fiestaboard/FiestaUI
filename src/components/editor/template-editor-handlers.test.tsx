import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CURSOR_ANCHOR } from "./constants";
import {
  type DrawHistoryEvent,
  TemplateEditor,
  type TemplateEditorHandle,
  type TemplateEditorProps,
} from "./template-editor";

/*
 * The editor's own ProseMirror handlers, driven on a real TipTap editor in
 * jsdom: keys that step over the caret anchors (U+200B) that wrap every row
 * and atom, the clipboard's template text, paste, a click on an atom, moving
 * an atom by its drag handle, and the alignment / wrap / draw-history wiring.
 * jsdom has no layout, so the two coordinate lookups (posAtCoords,
 * coordsAtPos) are stubbed where a handler reads them.
 */

const Z = CURSOR_ANCHOR;

async function mount(props: Partial<TemplateEditorProps> & { value: string }) {
  const onChange = vi.fn();
  const ref = createRef<TemplateEditorHandle>();
  vi.useFakeTimers();
  const element = <TemplateEditor ref={ref} onChange={onChange} showToolbar={false} {...props} />;
  const utils = render(element);
  await act(async () => {
    await vi.runAllTimersAsync();
  });
  vi.useRealTimers();
  const textbox = within(utils.container).getByRole("textbox", { name: "Template editor" });
  /** Re-render with the same props, as a parent would on its next state change. */
  const refresh = () => utils.rerender(<TemplateEditor ref={ref} onChange={onChange} showToolbar={false} {...props} />);
  const editor = (textbox as HTMLElement & { editor: Editor }).editor;
  const view = editor.view;
  return { ...utils, refresh, onChange, ref, textbox, editor, view };
}

/** jsdom has no DragEvent; the handlers read only coordinates and the target. */
const dragEvent = (type: string) => new MouseEvent(type, { cancelable: true }) as DragEvent;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The doc's rows as text, caret anchors dropped and atoms written as `•`. */
function rows(editor: Editor): string[] {
  const out: string[] = [""];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "hardBreak") out.push("");
    else if (node.isText) out[out.length - 1] += (node.text ?? "").replaceAll(Z, "");
    else if (node.isAtom) out[out.length - 1] += "•";
    return true;
  });
  return out;
}

/** The position of the first node of `type`. */
function posOf(editor: Editor, type: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.type.name === type) found = pos;
    return found === -1;
  });
  if (found === -1) throw new Error(`no ${type} in the doc`);
  return found;
}

function caret(view: EditorView, anchor: number, head = anchor) {
  act(() => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head))));
}

/** The editor's own handleKeyDown, as ProseMirror calls it first for a keydown. */
function press(view: EditorView, key: string, mods: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, cancelable: true, ...mods });
  let handled = false;
  act(() => {
    handled = !!view.props.handleKeyDown?.(view, event);
  });
  return { handled, prevented: event.defaultPrevented };
}

describe("Enter without a character set (the editor as shipped)", () => {
  it("breaks the line at the caret", async () => {
    const { editor, view } = await mount({ value: "AB" });
    caret(view, 3); // between A and B
    expect(press(view, "Enter").handled).toBe(true);
    expect(rows(editor).slice(0, 2)).toEqual(["A", "B"]);
  });

  it("ignores Shift+Enter", async () => {
    const { editor, view } = await mount({ value: "AB" });
    const before = editor.state.doc;
    caret(view, 3);
    expect(press(view, "Enter", { shiftKey: true })).toEqual({ handled: true, prevented: true });
    expect(editor.state.doc.eq(before)).toBe(true);
  });
});

describe("Backspace steps over caret anchors", () => {
  it("joins a row onto the one above from the row's start", async () => {
    const { editor, view } = await mount({ value: "A\nB" });
    caret(view, posOf(editor, "hardBreak") + 2); // after line 2's leading anchor
    expect(press(view, "Backspace").handled).toBe(true);
    expect(rows(editor)[0]).toBe("AB");
  });

  it("deletes the atom behind its anchors in one keystroke", async () => {
    const { editor, view } = await mount({ value: "A{{red}}" });
    const tile = posOf(editor, "colorTile");
    caret(view, tile + 3); // after the tile's two trailing anchors
    expect(press(view, "Backspace").handled).toBe(true);
    expect(rows(editor)[0]).toBe("A");
  });

  it("deletes the character behind an anchor", async () => {
    const { editor, view } = await mount({ value: "AB" });
    caret(view, 5); // after the trailing anchor
    expect(press(view, "Backspace").handled).toBe(true);
    expect(rows(editor)[0]).toBe("A");
  });

  it("does nothing at the very start of the template", async () => {
    const { editor, view } = await mount({ value: "A" });
    const before = editor.state.doc;
    caret(view, 2);
    expect(press(view, "Backspace").handled).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("leaves an ordinary character, a selection and the paragraph's start to the editor", async () => {
    const { view } = await mount({ value: "AB" });
    caret(view, 3); // after A: no anchor behind
    expect(press(view, "Backspace").handled).toBe(false);
    caret(view, 2, 4);
    expect(press(view, "Backspace").handled).toBe(false);
    caret(view, 1);
    expect(press(view, "Backspace").handled).toBe(false);
  });
});

describe("Delete steps over caret anchors", () => {
  it("joins the next row onto this one from the row's end", async () => {
    const { editor, view } = await mount({ value: "A\nB" });
    caret(view, posOf(editor, "hardBreak") - 1); // before line 1's trailing anchor
    expect(press(view, "Delete").handled).toBe(true);
    expect(rows(editor)[0]).toBe("AB");
  });

  it("deletes the atom ahead of its anchors in one keystroke", async () => {
    const { editor, view } = await mount({ value: "{{red}}A" });
    caret(view, 1);
    expect(press(view, "Delete").handled).toBe(true);
    expect(rows(editor)[0]).toBe("A");
  });

  it("deletes the character ahead of an anchor", async () => {
    const { editor, view } = await mount({ value: "AB" });
    caret(view, 1);
    expect(press(view, "Delete").handled).toBe(true);
    expect(rows(editor)[0]).toBe("B");
  });

  it("does nothing when only anchors are left before the end", async () => {
    const { editor, view } = await mount({ value: "A", boardLines: 1 });
    const before = editor.state.doc;
    caret(view, 3);
    expect(press(view, "Delete").handled).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("leaves an ordinary character, a selection and the paragraph's end to the editor", async () => {
    const { view } = await mount({ value: "AB", boardLines: 1 });
    caret(view, 2); // before A: no anchor ahead
    expect(press(view, "Delete").handled).toBe(false);
    caret(view, 2, 4);
    expect(press(view, "Delete").handled).toBe(false);
    caret(view, view.state.doc.content.size - 1);
    expect(press(view, "Delete").handled).toBe(false);
  });
});

describe("arrow keys skip caret anchors", () => {
  it("ArrowRight jumps the anchors to land past the atom, and Shift extends", async () => {
    const { editor, view } = await mount({ value: "{{red}}", boardLines: 1 });
    const tile = posOf(editor, "colorTile");
    caret(view, 1);
    expect(press(view, "ArrowRight")).toEqual({ handled: true, prevented: true });
    expect(view.state.selection.head).toBe(tile + 1);
    caret(view, 1);
    press(view, "ArrowRight", { shiftKey: true });
    expect([view.state.selection.anchor, view.state.selection.head]).toEqual([1, tile + 1]);
  });

  it("ArrowLeft jumps the anchors back to the atom, and Shift extends", async () => {
    const { editor, view } = await mount({ value: "{{red}}", boardLines: 1 });
    const tile = posOf(editor, "colorTile");
    const end = view.state.doc.content.size - 1;
    caret(view, end);
    expect(press(view, "ArrowLeft").handled).toBe(true);
    expect(view.state.selection.head).toBe(tile);
    caret(view, end);
    press(view, "ArrowLeft", { shiftKey: true });
    expect([view.state.selection.anchor, view.state.selection.head]).toEqual([end, tile]);
  });

  it("leaves a plain step, a line's edge, a node selection and word moves to the browser", async () => {
    const { editor, view } = await mount({ value: "AB{{red}}", boardLines: 1 });
    caret(view, 3); // after A, before B
    expect(press(view, "ArrowRight").handled).toBe(false);
    expect(press(view, "ArrowLeft").handled).toBe(false);
    caret(view, 1);
    expect(press(view, "ArrowLeft").handled).toBe(false);
    caret(view, view.state.doc.content.size - 1);
    expect(press(view, "ArrowRight").handled).toBe(false);
    act(() =>
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, posOf(editor, "colorTile")))),
    );
    expect(press(view, "ArrowRight").handled).toBe(false);
    caret(view, 1);
    expect(press(view, "ArrowRight", { altKey: true }).handled).toBe(false);
  });
});

describe("undo and redo keys", () => {
  it("Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo, and an empty history is the browser's", async () => {
    const { editor, view } = await mount({ value: "A", boardLines: 1 });
    expect(press(view, "z", { ctrlKey: true }).handled).toBe(false);
    expect(press(view, "y", { ctrlKey: true }).handled).toBe(false);
    act(() => void editor.commands.insertContentAt(2, "Q"));
    expect(rows(editor)[0]).toBe("QA");
    expect(press(view, "z", { ctrlKey: true }).handled).toBe(true);
    expect(rows(editor)[0]).toBe("A");
    expect(press(view, "y", { metaKey: true }).handled).toBe(true);
    expect(rows(editor)[0]).toBe("QA");
    press(view, "z", { ctrlKey: true });
    expect(press(view, "Z", { ctrlKey: true, shiftKey: true }).handled).toBe(true);
    expect(rows(editor)[0]).toBe("QA");
  });
});

describe("the clipboard carries template text", () => {
  it("Ctrl+X writes the selection as a template and leaves the delete to the editor", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const { editor, view } = await mount({ value: "A{{red}}", boardLines: 1 });
    caret(view, 1, posOf(editor, "colorTile") + 1);
    expect(press(view, "x", { ctrlKey: true }).handled).toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect((writeText.mock.calls[0] as unknown as [string])[0].replaceAll(Z, "")).toBe("A{{red}}");
    // An empty selection has nothing to cut.
    writeText.mockClear();
    caret(view, 2);
    expect(press(view, "x", { ctrlKey: true }).handled).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("serializes every atom as its template form", async () => {
    const { editor, view } = await mount({ value: "", charset: "led_5x7", boardLines: 2 });
    act(() =>
      editor.commands.setContent({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "A" },
              {
                type: "variable",
                attrs: { pluginId: "weather", field: "temp", filters: [{ name: "pad", arg: "3" }, { name: "upper" }] },
              },
              { type: "variable", attrs: { pluginId: null, field: null, filters: [] } },
              { type: "colorTile", attrs: { color: "red", code: 63 } },
              { type: "colorTile", attrs: { color: "", code: 63 } },
              { type: "fillSpace", attrs: { repeatChar: "-" } },
              { type: "fillSpace", attrs: { repeatChar: " " } },
              { type: "wrappedText", attrs: { text: "LONG" } },
              { type: "wrappedText", attrs: { text: null } },
              { type: "formula", attrs: { expression: "1+1" } },
              { type: "formula", attrs: { expression: "" } },
              { type: "icon", attrs: { name: "sun" } },
              { type: "hardBreak" },
              { type: "text", text: "B" },
            ],
          },
        ],
      }),
    );
    const doc = editor.state.doc;
    const text = view.props.clipboardTextSerializer!(doc.slice(0, doc.content.size), view);
    expect(text.replaceAll(Z, "")).toBe(
      "A{{weather.temp|pad:3|upper}}{{.}}{{red}}{{}}{{fill_space_repeat:-}}{{fill_space}}{{LONG|wrap}}{{|wrap}}{{= 1+1 }}{{=  }}{{icon:sun}}\nB",
    );
    expect(view.props.clipboardTextSerializer!(Slice.empty, view)).toBe("");
  });
});

describe("paste", () => {
  const pasteEvent = (text: string) =>
    ({
      clipboardData: { getData: (type: string) => (type === "text/plain" ? text : "") },
    }) as unknown as ClipboardEvent;

  it("puts each pasted line on its own row, parsing template forms", async () => {
    const { editor, view } = await mount({ value: "", boardLines: 3 });
    caret(view, 2);
    let handled = false;
    act(() => {
      handled = !!view.props.handlePaste!(view, pasteEvent("HI\r\n{{red}}\r\nBYE"), Slice.empty);
    });
    expect(handled).toBe(true);
    expect(rows(editor).slice(0, 3)).toEqual(["HI", "•", "BYE"]);
  });

  it("parses a one-line template into its atoms", async () => {
    const { editor, view } = await mount({ value: "", boardLines: 1 });
    caret(view, 2);
    let handled = false;
    act(() => {
      handled = !!view.props.handlePaste!(view, pasteEvent("X{{red}}"), Slice.empty);
    });
    expect(handled).toBe(true);
    expect(rows(editor)[0]).toBe("X•");
  });

  it("leaves plain text to the editor, upper-cased for a flap board and as typed for a mixed-case set", async () => {
    const { view } = await mount({ value: "", boardLines: 1 });
    expect(view.props.handlePaste!(view, pasteEvent("hello"), Slice.empty)).toBe(false);
    expect(view.props.transformPastedText!("hello", false, view)).toBe("HELLO");
    expect(view.props.transformPastedText!("a {{x}}", false, view)).toBe("a {{x}}");
    const led = await mount({ value: "", boardLines: 1, charset: "led_5x7" });
    expect(led.view.props.transformPastedText!("hello", false, led.view)).toBe("hello");
  });
});

describe("a click on an atom", () => {
  it("puts the caret after it and outlines it", async () => {
    const { editor, view } = await mount({ value: "A{{red}}B", boardLines: 1 });
    const tile = posOf(editor, "colorTile");
    view.posAtCoords = vi.fn(() => ({ pos: tile, inside: -1 }));
    const event = new MouseEvent("click", { cancelable: true }) as PointerEvent;
    Object.defineProperty(event, "target", { value: view.dom });
    let handled = false;
    act(() => {
      handled = !!view.props.handleDOMEvents!.click!(view, event);
    });
    expect(handled).toBe(true);
    expect(view.state.selection.from).toBe(tile + 1);
    expect((view.nodeDOM(tile) as HTMLElement).classList.contains("selected-inline")).toBe(true);
  });

  it("leaves text, a miss and a button inside a node view to the editor", async () => {
    const { view } = await mount({ value: "AB", boardLines: 1 });
    const click = (target: Element) => {
      const event = new MouseEvent("click") as PointerEvent;
      Object.defineProperty(event, "target", { value: target });
      return view.props.handleDOMEvents!.click!(view, event);
    };
    view.posAtCoords = vi.fn(() => ({ pos: 2, inside: -1 }));
    expect(click(view.dom)).toBe(false);
    view.posAtCoords = vi.fn(() => null);
    expect(click(view.dom)).toBe(false);
    const button = document.createElement("button");
    view.dom.appendChild(button);
    expect(click(button)).toBe(false);
  });
});

describe("moving an atom by its drag handle", () => {
  /** Press on the tile's drag handle: the editor records what is being dragged. */
  function grab(view: EditorView) {
    const handle = view.dom.querySelector("[data-drag-handle]")!;
    const event = new MouseEvent("mousedown", { button: 0 });
    Object.defineProperty(event, "target", { value: handle });
    return view.props.handleDOMEvents!.mousedown!(view, event);
  }
  const dropAt = (view: EditorView, pos: number) => {
    view.posAtCoords = vi.fn(() => ({ pos, inside: -1 }));
  };

  it("moves the tile to where it is dropped", async () => {
    const { editor, view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    expect(grab(view)).toBe(false); // the drag itself continues natively
    dropAt(view, view.state.doc.content.size - 1);
    let handled = false;
    act(() => {
      handled = !!view.props.handleDrop!(view, dragEvent("drop"), Slice.empty, true);
    });
    expect(handled).toBe(true);
    expect(rows(editor)[0]).toBe("AB•");
  });

  it("does nothing when dropped on itself", async () => {
    const { editor, view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    const before = editor.state.doc;
    grab(view);
    dropAt(view, posOf(editor, "colorTile"));
    expect(view.props.handleDrop!(view, dragEvent("drop"), Slice.empty, true)).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("leaves a drop that is not a handle drag, or lands nowhere, to the editor", async () => {
    const { view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    expect(view.props.handleDrop!(view, dragEvent("drop"), Slice.empty, false)).toBe(false);
    grab(view);
    view.posAtCoords = vi.fn(() => null);
    expect(view.props.handleDrop!(view, dragEvent("drop"), Slice.empty, true)).toBe(false);
  });

  it("ignores a press off the handle, on a button in it, or with another mouse button", async () => {
    const { view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    const press = (target: Element, button = 0) => {
      const event = new MouseEvent("mousedown", { button });
      Object.defineProperty(event, "target", { value: target });
      return view.props.handleDOMEvents!.mousedown!(view, event);
    };
    expect(press(view.dom)).toBe(false);
    const handle = view.dom.querySelector("[data-drag-handle]")!;
    expect(press(handle, 2)).toBe(false);
    const inner = document.createElement("button");
    handle.appendChild(inner);
    expect(press(inner)).toBe(false);
    expect(view.props.handleDOMEvents!.dragstart!(view, dragEvent("dragstart"))).toBe(false);
    // None of those started a drag, so a drop is the editor's.
    expect(view.props.handleDrop!(view, dragEvent("drop"), Slice.empty, false)).toBe(false);
  });

  it("moves the tile from the DOM drop listener when the editor's drop handler does not run", async () => {
    const { editor, view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    grab(view);
    // Over the editor, ProseMirror's drop cursor reads posAtCoords too and
    // draws an overlay jsdom cannot place, so it finds no position while dragging.
    view.posAtCoords = vi.fn(() => null);
    const dragover = () => {
      const event = new Event("dragover", { cancelable: true });
      const dataTransfer = { dropEffect: "none" };
      Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
      fireEvent(view.dom, event);
      return dataTransfer.dropEffect;
    };
    expect(dragover()).toBe("move");
    dropAt(view, view.state.doc.content.size - 1);
    // No dataTransfer: ProseMirror's own drop handling bows out.
    act(() => void fireEvent(view.dom, new Event("drop", { cancelable: true })));
    expect(rows(editor)[0]).toBe("AB•");
    // The drag is over: a further dragover is not offered as a move.
    view.posAtCoords = vi.fn(() => null);
    expect(dragover()).toBe("none");
  });

  it("the DOM drop listener ignores a drop onto the tile itself", async () => {
    const { editor, view } = await mount({ value: "{{red}}AB", boardLines: 1 });
    const before = editor.state.doc;
    grab(view);
    dropAt(view, posOf(editor, "colorTile"));
    act(() => void fireEvent(view.dom, new Event("drop", { cancelable: true })));
    expect(editor.state.doc.eq(before)).toBe(true);
  });
});

describe("alignment controls without the toolbar", () => {
  it("sets the alignment of every selected line", async () => {
    const onLineAlignmentChange = vi.fn();
    const { editor, view } = await mount({
      value: "A\nB\nC",
      boardLines: 3,
      showAlignmentControls: true,
      onLineAlignmentChange,
      lineAlignments: ["left", "center", "right"],
    });
    const br = posOf(editor, "hardBreak");
    caret(view, 2, br + 2); // line 1 into line 2
    fireEvent.click(screen.getByRole("button", { name: "Align center" }));
    expect(onLineAlignmentChange.mock.calls).toEqual([
      [0, "center"],
      [1, "center"],
    ]);
    onLineAlignmentChange.mockClear();
    caret(view, 2);
    fireEvent.click(screen.getByRole("button", { name: "Align right" }));
    fireEvent.click(screen.getByRole("button", { name: "Align left" }));
    expect(onLineAlignmentChange.mock.calls).toEqual([
      [0, "right"],
      [0, "left"],
    ]);
  });

  it("presses the current line's alignment", async () => {
    const { view, editor, refresh } = await mount({
      value: "A\nB",
      boardLines: 2,
      showAlignmentControls: true,
      lineAlignments: ["left", "right"],
    });
    caret(view, posOf(editor, "hardBreak") + 2);
    refresh();
    expect(screen.getByRole("button", { name: "Align right" }).className).toMatch(/bg-primary/);
    expect(screen.getByRole("button", { name: "Align left" }).className).not.toMatch(/bg-primary/);
  });
});

describe("wrap from the toolbar", () => {
  it("toggles wrap for the caret's line", async () => {
    const onLineWrapChange = vi.fn();
    const { editor, view } = await mount({
      value: "A\nB",
      boardLines: 2,
      showToolbar: true,
      onLineWrapChange,
      lineWrapEnabled: [false, true],
    });
    caret(view, posOf(editor, "hardBreak") + 2);
    fireEvent.click(screen.getByRole("button", { name: "Toggle wrap for current line" }));
    expect(onLineWrapChange).toHaveBeenCalledWith(1, false);
    caret(view, 2);
    fireEvent.click(screen.getByRole("button", { name: "Toggle wrap for current line" }));
    expect(onLineWrapChange).toHaveBeenLastCalledWith(0, true);
  });
});

describe("draw strokes are their own undo steps", () => {
  it("reports a stroke crossed by undo and redo, and a typing step as not one", async () => {
    const events: DrawHistoryEvent[] = [];
    const { editor, ref } = await mount({
      value: "",
      boardLines: 2,
      boardWidth: 4,
      onDrawHistoryEvent: (e) => events.push(e),
    });
    let painted: number[] = [];
    act(() => {
      painted = ref.current!.applyStroke(
        [
          { row: 1, col: 0 },
          { row: 9, col: 0 },
        ],
        { kind: "color", color: "red" },
      );
    });
    expect(painted).toEqual([1]);
    act(() => ref.current!.undo());
    act(() => ref.current!.redo());
    act(() => void editor.commands.insertContentAt(2, "Q"));
    act(() => ref.current!.undo());
    expect(events).toEqual([
      { action: "undo", stroke: true },
      { action: "redo", stroke: true },
      { action: "undo", stroke: false },
    ]);
  });

  it("paints nothing off the board", async () => {
    const { ref } = await mount({ value: "", boardLines: 2, boardWidth: 4 });
    expect(ref.current!.applyStroke([{ row: 0, col: 9 }], { kind: "color", color: "red" })).toEqual([]);
  });
});

describe("line count", () => {
  it("reports the template's lines on create and on every edit", async () => {
    const onLineCountChange = vi.fn();
    const { editor } = await mount({ value: "A", boardLines: 3, onLineCountChange });
    expect(onLineCountChange).toHaveBeenCalledWith(3);
    onLineCountChange.mockClear();
    act(() => void editor.commands.insertContentAt(2, "Q"));
    expect(onLineCountChange).toHaveBeenCalledWith(3);
  });
});
