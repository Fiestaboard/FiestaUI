/**
 * Template Editor Toolbar - Toolbar for TipTap template editor
 * Provides quick access to variables, colors, formatting, and alignment
 */
"use client";

import type { Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  Eraser,
  House,
  Palette,
  Pencil,
  Redo2,
  Scissors,
  SquareFunction,
  Type,
  Undo2,
  WrapText,
} from "lucide-react";
import {
  type ComponentProps,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import type { Code62Glyph } from "../../lib/board-characters";
import {
  AVAILABLE_COLORS,
  type BoardColorName,
  shownColorName,
  tileColor,
  type TilePalette,
} from "../../lib/board-colors";
import type { BoardIconName } from "../../lib/board-icons";
import { type CharacterSet, type CharacterSetId, iconsInSet, resolveCharacterSet } from "../../lib/character-sets";
import { useDepsChanged } from "../../lib/use-deps-changed";
import { cn } from "../../lib/utils";
import { CharacterGlyph } from "../board/character-glyph";
import { Skeleton } from "../feedback/skeleton";
import { Button } from "../forms/button";
import { Box } from "../layout/box";
import { Flex } from "../layout/flex";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../overlays/tooltip";
import { Text } from "../typography/text";
import { type BlockColorChoice, ColorPickerContent, type ColorPickerLabels } from "./color-picker-content";
import { CURSOR_ANCHOR, type DeviceType } from "./constants";
import { DrawCharPickerContent, type DrawCharPickerLabels } from "./draw-char-picker-content";
import { type PendingSpanAttrs, readPendingSpan, setPendingSpan } from "./extensions/pending-span";
import { FormattingPickerContent, type FormattingPickerLabels } from "./formatting-picker-content";
import type { LineAlignment } from "./template-editor";
import {
  type EditorToolbarCapabilities,
  type EditorToolbarLayout,
  TouchToolbar,
} from "./template-editor-toolbar-touch";

export type { EditorToolbarCapabilities, EditorToolbarLayout };
import { ToolbarDropdown, type ToolbarDropdownPresentation } from "./toolbar-dropdown";
import type { DrawBrush } from "./utils/draw-mode";
import { insertTemplateContent } from "./utils/insertion";
import { COLOR_SPAN_MARK, type ColorSpanAttrs } from "./utils/serialization";
import type {
  PluginDisplayData,
  PluginManifest,
  TemplateVariables,
  VariablePickerLabels,
} from "./variable-picker-content";

/**
 * The selection as clipboard text (BB-E-28): the same text the field's own
 * Ctrl/Cmd+C writes, read through the editor's `clipboardTextSerializer`
 * prop, so chips go out as their markup. The plain-text fallback is for an
 * editor without one. Either way the cursor anchors (U+200B) never leave the
 * editor: they exist only to give the caret a text node to sit in.
 */
function selectionClipboardText(editor: Editor): string {
  const { view, state } = editor;
  const { from, to } = state.selection;
  const slice = typeof state.selection.content === "function" ? state.selection.content() : null;
  const serialized =
    slice && typeof view.someProp === "function"
      ? view.someProp("clipboardTextSerializer", (serialize) => serialize(slice, view))
      : undefined;
  return (serialized ?? state.doc.textBetween(from, to, "\n")).replaceAll(CURSOR_ANCHOR, "");
}

// Lazy-loaded — pulls in lucide-react's full `icons` barrel (every icon in
// the library, ~1.2 MB) to resolve plugin-provided icon names dynamically.
// Deferring it until the "Variables" dropdown is actually opened keeps that
// cost out of the base TipTap editor chunk (#1575).
const VariablePickerContent = lazy(() =>
  import("./variable-picker-content").then((m) => ({ default: m.VariablePickerContent })),
);

// ── Data shapes ───────────────────────────────────────────────────────────────

/** One entry of the backend's `formatting` map: a snippet plus its help text. */
export interface FormattingVariable {
  syntax: string;
  description?: string;
}

/**
 * What the toolbar reads from the app's already-fetched `/templates/variables`
 * payload: the variable picker's slice (forwarded to it verbatim) plus the two
 * maps that decide whether the Colors and Formatting dropdowns exist at all.
 *
 * Narrowed and structural, like the picker's own types, so the app's full
 * `getTemplateVariables` response satisfies it without a cast. Named for the
 * toolbar rather than re-declaring `TemplateVariables`, which
 * `variable-picker-content` already owns.
 */
export interface ToolbarTemplateVariables extends TemplateVariables {
  /** Color name → board code. Presence is what enables the Colors dropdown. */
  colors?: Record<string, number>;
  formatting?: Record<string, FormattingVariable>;
}

/**
 * What the toolbar hands an injected entity picker.
 *
 * The picker itself (Home Assistant's, or any other plugin's) lives in the
 * host app — it is an API-backed dialog and this package neither fetches nor
 * knows about plugins. The toolbar still owns the trigger button, the open
 * state, and the caret-timing dance around insertion, so the slot is a render
 * prop rather than a bare node: those three things cannot be handed over
 * without reimplementing them in every host.
 */
export interface EntityPickerSlotContext {
  /** True while the toolbar's entity button has asked for the picker. */
  open: boolean;
  /** Call when the picker dismisses itself. */
  onClose: () => void;
  /** Call with the template string to insert, e.g. `{{home_assistant.porch_temp}}`. */
  onSelect: (variable: string) => void;
}

// ── Labels ────────────────────────────────────────────────────────────────────

/**
 * Every user-visible string in the toolbar. This package has no i18n runtime:
 * hosts that localize pass a translated object, everyone else gets English.
 *
 * Keys mirror the FiestaBoard app's `templateEditor` message-catalog keys 1:1
 * so the app can map its catalog across mechanically. This interface covers the
 * toolbar's slice of that namespace; the editor and color picker own theirs.
 */
export interface TemplateEditorToolbarLabels {
  /** Draw-mode toggle, accessible name and tooltip, while drawing is OFF. */
  drawMode: string;
  /** …and while it is ON (the button then exits draw mode). */
  drawModeActive: string;
  /**
   * Accessible name for the ON toggle when it should differ from
   * `drawModeActive`, e.g. a tooltip "Exit drawing mode (Esc)" named "Exit
   * drawing mode", as `undo` / `undoAriaLabel`. Defaults to `drawModeActive`.
   */
  drawModeActiveAriaLabel?: string;
  undo: string;
  /** Accessible name for the undo button — the tooltip adds the shortcut. */
  undoAriaLabel: string;
  redo: string;
  redoAriaLabel: string;
  /**
   * Why Undo is unavailable, e.g. "Nothing to undo". Optional: when set, an
   * unavailable Undo is `aria-disabled` instead of `disabled`, so it stays
   * hoverable and focusable and its tooltip says this instead of `undo`.
   * Activating it does nothing. Unset keeps the native disabled button.
   */
  undoDisabledReason?: string;
  /** Why Redo is unavailable, e.g. "Nothing to redo". As `undoDisabledReason`. */
  redoDisabledReason?: string;
  /**
   * Accessible names for the draw-mode color swatches, keyed by palette color.
   * Supply all eight; omitted colors fall back to the English default.
   */
  drawColors: Record<BoardColorName, string>;
  drawEraser: string;
  /** Label for the stamp-character dropdown. */
  drawCharacter: string;
  cut: string;
  cutAriaLabel: string;
  copy: string;
  copyAriaLabel: string;
  paste: string;
  pasteAriaLabel: string;
  variables: string;
  /** Accessible name for the Variables button when there are none to insert. */
  variablesNoVarsAvailable: string;
  /** Tooltip explaining why the Variables button is disabled. */
  noVariablesAvailable: string;
  /** Label for the injected entity picker's trigger button. */
  homeAssistantEntities: string;
  colors: string;
  formatting: string;
  insertFormula: string;
  /**
   * Accessible name for Insert formula when it should differ from the
   * tooltip, `insertFormula` (e.g. one that adds the shortcut), as `undo` /
   * `undoAriaLabel`. Defaults to `insertFormula`.
   */
  insertFormulaAriaLabel?: string;
  /** Accessible name for the wrap toggle (constant); the tooltip states the effect. */
  toggleWrap: string;
  enableWrap: string;
  disableWrap: string;
  alignLeft: string;
  alignCenter: string;
  alignRight: string;
  /** Accessible name for the sync-from-board button. */
  syncFromBoard: string;
  syncFromBoardTooltip: string;
  // ── size="touch" (slice 1.6b). Visible tool labels: on a touch bar the
  // label is the name, so these are short words, not tooltips.
  /** The touch bar's accessible name. */
  tools: string;
  formula: string;
  more: string;
  /** LED tool: colour spans (CANON "Text color"). */
  textColor: string;
  /** LED tool: icons. */
  icon: string;
  /** LED tool: the text face, a host sheet. */
  size: string;
  /** Draw mode: the brush sheet (colours, eraser, stamps). */
  brush: string;
  /** Draw mode: leave draw mode. */
  drawDone: string;
  /** The line-alignment control in the Formatting sheet. */
  align: string;
  alignLeftShort: string;
  alignCenterShort: string;
  alignRightShort: string;
  /** The More sheet's wrap switch. */
  wrapLine: string;
  /** The More sheet's cut / copy / paste group. */
  clipboard: string;
  /** Under the Colors sheet (07 `57:65460`). */
  colorsHint: string;
  /** Under the Colors popover; optional for compatibility with existing label dictionaries. */
  colorsPopoverHint?: string;
  /** Under the Formatting sheet (07c `306:36342`). */
  formattingHint: string;
}

export const DEFAULT_TEMPLATE_EDITOR_TOOLBAR_LABELS: TemplateEditorToolbarLabels = {
  drawMode: "Draw on board",
  drawModeActive: "Exit drawing mode",
  undo: "Undo (Ctrl+Z)",
  undoAriaLabel: "Undo",
  redo: "Redo (Ctrl+Shift+Z)",
  redoAriaLabel: "Redo",
  drawColors: {
    red: "Red",
    orange: "Orange",
    yellow: "Yellow",
    green: "Green",
    blue: "Blue",
    violet: "Violet",
    white: "White",
    black: "Black",
  },
  drawEraser: "Eraser",
  drawCharacter: "Stamp character",
  cut: "Cut (Ctrl+X)",
  cutAriaLabel: "Cut",
  copy: "Copy (Ctrl+C)",
  copyAriaLabel: "Copy",
  paste: "Paste (Ctrl+V)",
  pasteAriaLabel: "Paste",
  variables: "Variables",
  variablesNoVarsAvailable: "Variables (no variables available)",
  noVariablesAvailable: "No template variables available. Configure plugins in Settings.",
  homeAssistantEntities: "Home Assistant entities",
  colors: "Colors",
  formatting: "Formatting",
  insertFormula: "Insert formula",
  toggleWrap: "Toggle wrap for current line",
  enableWrap: "Enable wrap. Long text flows into empty or wrap-enabled lines below.",
  disableWrap: "Disable wrap for this line",
  alignLeft: "Align left",
  alignCenter: "Align center",
  alignRight: "Align right",
  syncFromBoard: "Sync from current board display",
  syncFromBoardTooltip: "Populate template from what's currently displayed on the board",
  tools: "Editor tools",
  formula: "Formula",
  more: "More",
  textColor: "Text color",
  icon: "Icon",
  size: "Size",
  brush: "Brush",
  drawDone: "Done",
  align: "Align",
  alignLeftShort: "Left",
  alignCenterShort: "Center",
  alignRightShort: "Right",
  wrapLine: "Wrap this line",
  clipboard: "Clipboard",
  colorsHint:
    "Tap a color to insert a tile at the cursor. The sheet stays open so you can add several; swipe down, tap ✕ or press Esc to close.",
  colorsPopoverHint:
    "Pick a color to insert a tile at the cursor. Keep picking to add more; press Esc or tap outside to close.",
  formattingHint:
    "Fill space pushes the rest of the line to the right edge; Wrap lets a long value continue on the next line. Applies at the cursor.",
};

// ── Component ─────────────────────────────────────────────────────────────────

export interface TemplateEditorToolbarProps {
  editor: Editor | null;
  currentAlignment?: LineAlignment;
  currentWrapEnabled?: boolean;
  onAlignmentChange?: (alignment: LineAlignment) => void;
  onWrapToggle?: () => void;
  className?: string;
  deviceType?: DeviceType;
  /**
   * Which glyph the target board's code-62 flap draws. Forwarded to the
   * colour picker and the draw-character picker; see
   * {@link ColorPickerContent} for why it cannot be derived from
   * `deviceType`.
   */
  code62Glyph?: Code62Glyph;
  /**
   * The character set the target board draws (lib/character-sets) — a
   * built-in id or a set object (an output plugin's). Threaded to the colour
   * and draw-character pickers, and what decides which of the extended forms
   * the toolbar offers: a set with colour spans gets text colours (the
   * selection becomes `{{red:…}}`), one with block spans gets block colours
   * (`{{black/white:…}}`), one with icons gets icons (`{{icon:sun}}`) and
   * icon stamps in draw mode. Draw-mode colour swatches are offered only
   * when the set has tiles. Unset: today's toolbar, byte for byte. An
   * unknown id throws; it never quietly becomes a Vestaboard.
   */
  charset?: CharacterSetId | CharacterSet;
  onSyncFromBoard?: () => void;
  syncFromBoardPending?: boolean;
  drawMode?: boolean;
  onDrawModeToggle?: () => void;
  drawBrush?: DrawBrush;
  onDrawBrushChange?: (brush: DrawBrush) => void;
  /**
   * How the target device draws its colour codes, from its model
   * (`resolveTilePalette(model, { board_color })`). Draw-mode swatches are
   * drawn and named as the board shows them; each still paints its own token.
   */
  tileColors?: TilePalette;
  /**
   * Resolved template variables. Absent means "nothing available yet": the
   * Variables button renders disabled and the colors/formatting dropdowns are
   * omitted entirely, exactly as when the backend reports an empty catalog.
   */
  templateVariables?: ToolbarTemplateVariables;
  /** True while the host is still fetching `templateVariables`. */
  isLoadingVariables?: boolean;
  /**
   * Renders the Variables dropdown body. Omitted, the toolbar renders its own
   * lazily-imported `VariablePickerContent` from the data props below — which
   * stays the right default for a host that has the data anyway.
   *
   * The toolbar keeps the trigger, the dropdown, the disabled/empty state (still
   * decided by `templateVariables`, not by this prop) and the insertion plumbing:
   * `onInsert` inserts at the caret and closes the dropdown, so a host body never
   * reimplements either. Same slot shape as `FormulaEditorPanel`'s
   * `renderVariablePicker`, deliberately — a host can hand the *same* lazy chunk
   * to both.
   *
   * Supplying it lets a host keep the picker's data fetching AND its icon set
   * inside that chunk instead of resolving both at editor-mount time: the default
   * path needs `resolveIcon`, which pulls lucide's full `icons` barrel (~1.2 MB,
   * a barrel object so nothing tree-shakes), plus a manifest request per plugin
   * and a polled display feed — computed at mount for a dropdown that may never
   * open (#244, FiestaBoard #1575). Wrapped in the dropdown's `<Suspense>`, so a
   * bare `lazy()` component can be passed straight in.
   */
  renderVariablePicker?: (ctx: { onInsert: (variable: string) => void }) => ReactNode;
  /**
   * Forwarded verbatim to the *default* variable picker, which owns these
   * contracts; unread by the toolbar, and unused when `renderVariablePicker`
   * supplies the body instead. See `variable-picker-content` for what each does.
   */
  pluginManifests?: Record<string, PluginManifest | undefined>;
  isLoadingManifests?: boolean;
  pluginDisplayData?: PluginDisplayData;
  resolveIcon?: ComponentProps<typeof VariablePickerContent>["resolveIcon"];
  /**
   * Renders the host's entity picker dialog. Omit it (or leave the
   * `home_assistant` plugin uninstalled) and neither the button nor the dialog
   * appears — never a placeholder.
   */
  entityPickerSlot?: (ctx: EntityPickerSlotContext) => ReactNode;
  labels?: Partial<TemplateEditorToolbarLabels>;
  /** Labels for the nested pickers, each passed straight through to its owner. */
  variablePickerLabels?: Partial<VariablePickerLabels>;
  colorPickerLabels?: Partial<ColorPickerLabels>;
  formattingPickerLabels?: Partial<FormattingPickerLabels>;
  /**
   * Strings for the draw-character picker. Without this the toolbar rendered
   * DrawCharPickerContent's three labels in English only, which is why
   * FiestaBoard still renders that picker itself instead of adopting the
   * toolbar's (#265).
   */
  drawCharPickerLabels?: Partial<DrawCharPickerLabels>;
  /**
   * `touch` (slice 1.6b, Figma 07 `315:99828`, WEB-04): a 60 px bar of
   * labelled 52 px tools whose pickers default to bottom sheets. Split-flap:
   * Variables · Colors · Formatting · Formula │ Undo · Redo · More. LED:
   * Variables · Text color · Icon · Size · Formula · More. The bar keeps its
   * tools when nothing is available (they disable), so the owner's "visible
   * toolbar" never reflows. Default: `"default"`, today's desktop row.
   */
  size?: "default" | "touch";
  /**
   * The tool set (08 C5). Unset: derived from `charset` — a set with an LED
   * face or colour spans is `"led-text"`, anything else `"split-flap"`.
   */
  capabilities?: EditorToolbarCapabilities;
  /**
   * Picker presentation for either toolbar size. Omitted: `"popover"` for
   * default size, `"sheet"` for touch. Explicit `"popover"` escapes the touch
   * row's scroll clipping and prefers above the trigger.
   * `"auto"` retains the legacy below 48rem OR coarse-pointer sheet rule.
   * Hosts with a 640px sheet breakpoint should choose sheet/popover explicitly,
   * independently of their touch-tool and docking breakpoints.
   */
  pickerPresentation?: ToolbarDropdownPresentation;
  /**
   * Touch only: rows the host appends to the More sheet — 2.5's "Mirror to
   * board while editing" switch, an LED board's Effects.
   */
  moreContent?: ReactNode;
  /**
   * Host content at the trailing edge of either toolbar size, including draw
   * mode (for example, a shortcuts button). Keep touch content compact or hide
   * it responsively; use `moreContent` for additional rows in the touch sheet.
   */
  trailing?: ReactNode;
  /**
   * Touch, LED only: the Size sheet's body. The LED face is a display setting
   * the host owns; without this the Size tool is disabled.
   */
  renderSizePicker?: (ctx: { close: () => void }) => ReactNode;
  /**
   * Touch only (08 C5 `layout`). `"row"` (default): the bar sits where it is
   * rendered. `"docked"`: fixed to the bottom of the viewport, above the soft
   * keyboard (visualViewport) and on top of an open picker sheet, as on the
   * 07c phone editor. A docked bar is out of flow: give the page 60 px of
   * bottom room.
   */
  layout?: EditorToolbarLayout;
  /**
   * Touch only: render the bar into this element (a portal), for a host that
   * places it in its own chrome while the editor keeps feeding it state.
   * Touch popovers use this same portal host; sheets keep their existing portal.
   */
  container?: Element | null;
}

/** LED when the set draws with an LED face or paints colour spans. */
function deriveCapabilities(set: CharacterSet | null): EditorToolbarCapabilities {
  return set && (set.font !== undefined || set.colorSpans) ? "led-text" : "split-flap";
}

function TemplateEditorToolbarImpl({
  editor,
  currentAlignment = "left",
  currentWrapEnabled = false,
  onAlignmentChange,
  onWrapToggle,
  className,
  deviceType,
  code62Glyph,
  charset,
  onSyncFromBoard,
  syncFromBoardPending = false,
  drawMode = false,
  onDrawModeToggle,
  drawBrush,
  onDrawBrushChange,
  tileColors,
  templateVariables,
  isLoadingVariables,
  renderVariablePicker,
  pluginManifests,
  isLoadingManifests,
  pluginDisplayData,
  resolveIcon,
  entityPickerSlot,
  labels,
  variablePickerLabels,
  colorPickerLabels,
  formattingPickerLabels,
  drawCharPickerLabels,
  size = "default",
  capabilities,
  pickerPresentation,
  moreContent,
  trailing,
  renderSizePicker,
  layout = "row",
  container,
}: TemplateEditorToolbarProps) {
  const l = { ...DEFAULT_TEMPLATE_EDITOR_TOOLBAR_LABELS, ...labels };
  const drawColorLabel = (name: BoardColorName) =>
    l.drawColors?.[name] ?? DEFAULT_TEMPLATE_EDITOR_TOOLBAR_LABELS.drawColors[name];
  const effectiveBrush: DrawBrush = drawBrush ?? { kind: "color", color: "red" };

  const set = charset ? resolveCharacterSet(charset) : null;
  const setIcons = set ? iconsInSet(set) : [];
  // What the set adds beyond tiles. Any of these opens the Colors dropdown
  // even when the host's `templateVariables.colors` is absent.
  const hasSetMarkup = set !== null && (set.colorSpans || set.blockSpans || setIcons.length > 0);
  // In draw mode the colour swatches paint tiles, so a set without tiles
  // (a plain monochrome sign) offers none; brushes come from the set.
  const drawColors = !set || set.tiles ? AVAILABLE_COLORS : [];

  const handleInsert = (templateString: string) => {
    if (editor) {
      insertTemplateContent(editor, templateString);
    }
  };

  // The extended forms. A colour or block span is a MARK on the selection
  // (toggled, so picking the active colour again clears it; with no
  // selection it becomes the stored mark the next typed text takes), and an
  // icon is an atom inserted at the caret, parsed with the extended markup
  // so `{{icon:sun}}` lands as an icon node rather than a variable.
  //
  // With no selection, a stored mark would not survive the popover (focus
  // going back to the surface resets the selection, which drops it), so the
  // colour waits at the caret as a pending span instead and wraps what is
  // typed next (LED-WALK-1 L1-9). Picking the waiting colour again drops it;
  // inside a span of that colour it still toggles the span off for what
  // follows, as before.
  const applySpan = (attrs: ColorSpanAttrs) => {
    if (!editor) return;
    const { state } = editor;
    if (state.selection.empty) {
      const pending = readPendingSpan(state);
      const same = (a: PendingSpanAttrs | null | undefined) =>
        !!a && a !== "plain" && a.color === attrs.color && (a.background ?? null) === attrs.background;
      const here = state.selection.$from.marks().find((m) => m.type.name === COLOR_SPAN_MARK);
      const inSame = same(here?.attrs as ColorSpanAttrs | undefined);
      // Picking the waiting colour drops it. Inside a span of the picked
      // colour, it ends the span for what is typed next (a pending
      // "plain"), and picking it again while that waits keeps the span.
      const next: PendingSpanAttrs | null = same(pending)
        ? null
        : inSame
          ? pending === "plain"
            ? null
            : "plain"
          : attrs;
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          setPendingSpan(tr, next);
          return true;
        })
        .run();
      return;
    }
    editor.chain().focus().toggleMark(COLOR_SPAN_MARK, attrs).run();
  };
  const handleTextColor = (color: BoardColorName) => applySpan({ color, background: null });
  const handleBlockColor = ({ color, background }: BlockColorChoice) => applySpan({ color, background });
  // The text colour the next typed text takes: one waiting at the caret, or
  // the span the caret or selection is in. Shown pressed in the picker; read
  // when the picker renders, since setting a pending colour re-renders nothing.
  const readActiveSpan = (): ColorSpanAttrs | null => {
    if (!editor || !set) return null;
    const pending = readPendingSpan(editor.state);
    if (pending === "plain") return null;
    if (pending) return pending;
    const attrs = editor.getAttributes(COLOR_SPAN_MARK) as Partial<ColorSpanAttrs>;
    return attrs.color ? { color: attrs.color, background: attrs.background ?? null } : null;
  };
  const readActiveTextColor = () => {
    const active = set?.colorSpans ? readActiveSpan() : null;
    return active && active.background === null ? active.color : null;
  };
  const readActiveBlockColor = (): BlockColorChoice | null => {
    const active = set?.blockSpans ? readActiveSpan() : null;
    return active && active.background !== null
      ? ({ color: active.color, background: active.background } as BlockColorChoice)
      : null;
  };
  const handleIcon = (icon: BoardIconName) => {
    if (editor) insertTemplateContent(editor, `{{icon:${icon}}}`, { extendedMarkup: true });
  };

  // Insertion stays the toolbar's: whichever body renders, a pick lands at
  // the caret and then dismisses the dropdown (or sheet).
  const renderVariableBody = (close: () => void) => {
    const onInsert = (variable: string) => {
      handleInsert(variable);
      close();
    };
    return (
      <Suspense
        fallback={
          <Box className="p-3 min-w-[300px]">
            <Skeleton className="h-4 w-full mb-2" />
            <Skeleton className="h-4 w-3/4 mb-2" />
            <Skeleton className="h-4 w-1/2" />
          </Box>
        }
      >
        {renderVariablePicker ? (
          renderVariablePicker({ onInsert })
        ) : (
          <VariablePickerContent
            templateVariables={templateVariables}
            isLoadingVariables={isLoadingVariables}
            pluginManifests={pluginManifests}
            isLoadingManifests={isLoadingManifests}
            pluginDisplayData={pluginDisplayData}
            resolveIcon={resolveIcon}
            labels={variablePickerLabels}
            onInsert={onInsert}
          />
        )}
      </Suspense>
    );
  };

  // Formulas: insert an empty formula node; the pill's panel auto-opens.
  const insertFormula = () => {
    editor
      ?.chain()
      .focus()
      .insertContent({
        type: "formula",
        attrs: { expression: "", autoOpen: true },
      })
      .run();
  };

  const handleAlignmentClick = (alignment: LineAlignment) => {
    if (onAlignmentChange) {
      onAlignmentChange(alignment);
    }
  };

  // Check if variables are available
  const hasVariables = templateVariables?.variables && Object.keys(templateVariables.variables).length > 0;
  const hasColors = templateVariables?.colors && Object.keys(templateVariables.colors).length > 0;
  const hasFormatting = templateVariables?.formatting && Object.keys(templateVariables.formatting).length > 0;
  // The Home Assistant entity picker hits `/home-assistant/entities`, which 503s
  // when the plugin isn't installed/enabled. Only offer it when the plugin has
  // actually contributed template variables.
  const hasEntityPicker = Boolean(entityPickerSlot) && Boolean(templateVariables?.variables?.home_assistant);

  // Track undo/redo availability and selection state
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // An unavailable Undo/Redo with a reason is described by it, so a screen
  // reader says why too; the tooltip is only for pointer and sighted users.
  const historyReasonId = useId();
  const undoReason = !canUndo ? l.undoDisabledReason : undefined;
  const redoReason = !canRedo ? l.redoDisabledReason : undefined;
  const [hasSelection, setHasSelection] = useState(false);
  // Optimistically enabled: we no longer call `navigator.clipboard.readText()`
  // on mount (it triggers Safari's "Smart Paste" floating affordance near
  // focused buttons). The actual read happens inside `handlePaste`, which
  // is a real user-gesture handler and is gesture-allowed in every browser.
  const [hasClipboardContent, setHasClipboardContent] = useState(true);
  const [entityPickerOpen, setEntityPickerOpen] = useState(false);
  const pendingEntityInsert = useRef<number | null>(null);

  // The entity picker emits its variable *before* the dialog tears itself down:
  // it calls `onSelect` and then, synchronously, `onClose`. Inserting here and
  // now would move the caret into the editor only for the dialog's closing focus
  // restore to yank it straight back to the toolbar button, so let that close
  // land first and do the insert on the next frame.
  const handleEntitySelect = (variable: string) => {
    if (pendingEntityInsert.current !== null) {
      cancelAnimationFrame(pendingEntityInsert.current);
    }
    pendingEntityInsert.current = requestAnimationFrame(() => {
      pendingEntityInsert.current = null;
      handleInsert(variable);
    });
  };

  useEffect(
    () => () => {
      if (pendingEntityInsert.current !== null) {
        cancelAnimationFrame(pendingEntityInsert.current);
        pendingEntityInsert.current = null;
      }
    },
    [],
  );

  // Clearing the toolbar when the editor goes away is a render-phase reset,
  // not a setState in the effect body (react-hooks/set-state-in-effect,
  // issue #1568) — so the buttons can never stay enabled for a frame after the
  // editor they act on has been torn down.
  if (useDepsChanged([editor]) && !editor) {
    setCanUndo(false);
    setCanRedo(false);
    setHasSelection(false);
  }

  useEffect(() => {
    if (!editor) {
      return;
    }

    const updateEditorState = () => {
      setCanUndo(editor.can().undo());
      setCanRedo(editor.can().redo());
      const { from, to } = editor.state.selection;
      setHasSelection(from !== to);
    };

    // Initial state
    updateEditorState();

    // Update on editor state changes
    editor.on("update", updateEditorState);
    editor.on("selectionUpdate", updateEditorState);

    return () => {
      editor.off("update", updateEditorState);
      editor.off("selectionUpdate", updateEditorState);
    };
  }, [editor]);

  // Track clipboard content availability for the Paste button.
  //
  // We deliberately do *not* call `navigator.clipboard.readText()` here:
  // doing so on mount or on `window.focus` is the trigger that makes
  // Safari attach its "Smart Paste" floating affordance to whichever
  // button receives focus next (Rich toggle, AI toggle, etc.). The Paste
  // button is optimistically enabled by default; the only place we
  // actually read the clipboard is inside `handlePaste`, which runs from
  // a real user gesture and so doesn't trip Safari's clipboard-aware-page
  // heuristic.
  useEffect(() => {
    const handleClipboardWrite = () => {
      setHasClipboardContent(true);
    };

    document.addEventListener("copy", handleClipboardWrite);
    document.addEventListener("cut", handleClipboardWrite);
    return () => {
      document.removeEventListener("copy", handleClipboardWrite);
      document.removeEventListener("cut", handleClipboardWrite);
    };
  }, []);

  const handleUndo = () => {
    if (editor && canUndo) {
      editor.chain().focus().undo().run();
    }
  };

  const handleRedo = () => {
    if (editor && canRedo) {
      editor.chain().focus().redo().run();
    }
  };

  const handleCut = useCallback(async () => {
    if (editor && hasSelection) {
      editor.view.focus();
      const selectedText = selectionClipboardText(editor);

      try {
        await navigator.clipboard.writeText(selectedText);
        editor.chain().focus().deleteSelection().run();
      } catch {
        // Fallback for environments where Clipboard API write is unavailable/denied
        document.execCommand("cut");
      }

      setHasClipboardContent(true);
    }
  }, [editor, hasSelection]);

  const handleCopy = useCallback(async () => {
    if (editor && hasSelection) {
      editor.view.focus();
      const selectedText = selectionClipboardText(editor);

      try {
        await navigator.clipboard.writeText(selectedText);
      } catch {
        // Fallback for environments where Clipboard API write is unavailable/denied
        document.execCommand("copy");
      }

      setHasClipboardContent(true);
    }
  }, [editor, hasSelection]);

  // BB-E-29: Escape from a picker puts the caret back in the editor, at the
  // selection it had (TipTap's focus() restores it), as a text field's own
  // menus do. Hosts used to add this glue themselves.
  const focusEditor = useCallback(() => {
    editor?.commands.focus();
  }, [editor]);

  const handlePaste = useCallback(async () => {
    if (!editor) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        editor.chain().focus().insertContent(text).run();
      }
    } catch {
      // Clipboard read failed — focus editor so user can Ctrl+V
      editor.commands.focus();
    }
  }, [editor]);

  // Called, not rendered as `<Slot />`: an inline arrow from the host would be
  // a new component type every render, remounting the dialog (and losing its
  // state) on each keystroke in the editor. Calling it keeps the returned
  // element tree stable. `handleEntitySelect` touches a ref, but only when the
  // host invokes it from its own event handler — never during this render,
  // which is what the rule is guarding against.
  const entityPicker = hasEntityPicker
    ? // eslint-disable-next-line react-hooks/refs -- the ref is read inside the callback, not during render
      entityPickerSlot?.({
        open: entityPickerOpen,
        onClose: () => setEntityPickerOpen(false),
        onSelect: handleEntitySelect,
      })
    : null;

  if (size === "touch") {
    return (
      <>
        <TouchToolbar
          l={l}
          capabilities={capabilities ?? deriveCapabilities(set)}
          layout={layout}
          className={className}
          container={container}
          pickerPresentation={pickerPresentation}
          canUndo={canUndo}
          canRedo={canRedo}
          hasSelection={hasSelection}
          hasClipboardContent={hasClipboardContent}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onCut={handleCut}
          onCopy={handleCopy}
          onPaste={handlePaste}
          onReturnFocus={focusEditor}
          onInsert={handleInsert}
          onInsertFormula={insertFormula}
          onTextColor={handleTextColor}
          onBlockColor={handleBlockColor}
          readActiveTextColor={readActiveTextColor}
          readActiveBlockColor={readActiveBlockColor}
          readHasTextSelection={() => (editor ? !editor.state.selection.empty : false)}
          onIcon={handleIcon}
          renderVariables={renderVariableBody}
          hasVariables={Boolean(hasVariables)}
          hasColors={Boolean(hasColors)}
          formatting={templateVariables?.formatting}
          set={set}
          setIcons={setIcons}
          drawColors={drawColors}
          tileColors={tileColors}
          deviceType={deviceType}
          code62Glyph={code62Glyph}
          currentAlignment={currentAlignment}
          onAlignmentChange={onAlignmentChange}
          currentWrapEnabled={currentWrapEnabled}
          onWrapToggle={onWrapToggle}
          onSyncFromBoard={onSyncFromBoard}
          syncFromBoardPending={syncFromBoardPending}
          drawMode={drawMode}
          onDrawModeToggle={onDrawModeToggle}
          brush={effectiveBrush}
          onDrawBrushChange={onDrawBrushChange}
          entityButton={
            hasEntityPicker ? (
              <Button
                variant="outline"
                size="touch"
                className="justify-start"
                data-testid="home-assistant-entity-button"
                onClick={() => setEntityPickerOpen(true)}
              >
                <House />
                {l.homeAssistantEntities}
              </Button>
            ) : undefined
          }
          moreContent={moreContent}
          trailing={trailing}
          renderSizePicker={renderSizePicker}
          colorPickerLabels={colorPickerLabels}
          formattingPickerLabels={formattingPickerLabels}
          drawCharPickerLabels={drawCharPickerLabels}
        />
        {entityPicker}
      </>
    );
  }

  return (
    // `skipDelayDuration={0}` prevents tooltip-flash when clicking
    // adjacent buttons (e.g. the editor card's AI toggle) shifts the
    // layout and the cursor briefly hovers a different button.
    <TooltipProvider skipDelayDuration={0}>
      <Flex align="center" gap="1" wrap className={cn("p-2 border rounded-t-md bg-background", className)}>
        {/* Draw Mode Toggle */}
        {onDrawModeToggle && (
          <>
            <Flex align="center" gap="0.5" className="rounded-md border border-border overflow-hidden bg-background">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={onDrawModeToggle}
                    data-testid="draw-mode-toggle"
                    aria-pressed={drawMode}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      drawMode ? "bg-primary text-primary-foreground" : "hover:bg-muted/50",
                    )}
                    aria-label={drawMode ? (l.drawModeActiveAriaLabel ?? l.drawModeActive) : l.drawMode}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{drawMode ? l.drawModeActive : l.drawMode}</Text>
                </TooltipContent>
              </Tooltip>
            </Flex>

            {/* Divider after draw toggle */}
            <Box className="h-6 w-px bg-border mx-1" />
          </>
        )}

        {/* Undo/Redo Controls */}
        <Flex align="center" gap="0.5" className="rounded-md border border-border overflow-hidden bg-background">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleUndo}
                // With a reason it stays hoverable and focusable (aria-disabled), so
                // the tooltip can say why; handleUndo already ignores it. Without one,
                // the native disabled button as before.
                disabled={!canUndo && !l.undoDisabledReason}
                aria-disabled={undoReason ? true : undefined}
                aria-describedby={undoReason ? `${historyReasonId}-undo` : undefined}
                className={cn(
                  "px-2 py-1.5 transition-colors",
                  canUndo ? "hover:bg-muted/50" : "opacity-60 cursor-not-allowed",
                  "border-r border-border",
                )}
                aria-label={l.undoAriaLabel}
              >
                <Undo2 className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <Text>{undoReason ?? l.undo}</Text>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleRedo}
                // With a reason it stays hoverable and focusable (aria-disabled), so
                // the tooltip can say why; handleRedo already ignores it. Without one,
                // the native disabled button as before.
                disabled={!canRedo && !l.redoDisabledReason}
                aria-disabled={redoReason ? true : undefined}
                aria-describedby={redoReason ? `${historyReasonId}-redo` : undefined}
                className={cn(
                  "px-2 py-1.5 transition-colors",
                  canRedo ? "hover:bg-muted/50" : "opacity-60 cursor-not-allowed",
                )}
                aria-label={l.redoAriaLabel}
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <Text>{redoReason ?? l.redo}</Text>
            </TooltipContent>
          </Tooltip>
          {undoReason && (
            <Text as="span" id={`${historyReasonId}-undo`} className="sr-only">
              {undoReason}
            </Text>
          )}
          {redoReason && (
            <Text as="span" id={`${historyReasonId}-redo`} className="sr-only">
              {redoReason}
            </Text>
          )}
        </Flex>

        {/* Divider after undo/redo */}
        <Box className="h-6 w-px bg-border mx-1" />

        {/* Drawing controls — in draw mode the toolbar transforms: all
            content-editing controls are hidden and replaced by inline color
            swatches, an eraser, and a stamp-character dropdown. */}
        {drawMode && (
          <>
            <Flex align="center" gap="0.5">
              {drawColors.map((name) => {
                const selected = effectiveBrush.kind === "color" && effectiveBrush.color === name;
                const shown = shownColorName(name, tileColors) as BoardColorName;
                return (
                  <Tooltip key={name}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        data-testid={`draw-color-${name}`}
                        aria-pressed={selected}
                        aria-label={drawColorLabel(shown)}
                        onClick={() => onDrawBrushChange?.({ kind: "color", color: name })}
                        className={cn(
                          "flex items-center justify-center p-1.5 rounded-md transition-colors",
                          "border border-transparent",
                          selected ? "ring-2 ring-primary" : "hover:bg-muted/50",
                        )}
                      >
                        <Text
                          as="span"
                          className="block h-4 w-4 rounded-sm border border-border/50"
                          style={{ backgroundColor: tileColor(name, tileColors) }}
                        />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <Text>{drawColorLabel(shown)}</Text>
                    </TooltipContent>
                  </Tooltip>
                );
              })}

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-testid="draw-color-eraser"
                    aria-pressed={effectiveBrush.kind === "eraser"}
                    aria-label={l.drawEraser}
                    onClick={() => onDrawBrushChange?.({ kind: "eraser" })}
                    className={cn(
                      "flex items-center justify-center p-1.5 rounded-md transition-colors",
                      "border border-transparent",
                      effectiveBrush.kind === "eraser" ? "ring-2 ring-primary bg-muted/70" : "hover:bg-muted/50",
                    )}
                  >
                    <Eraser className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.drawEraser}</Text>
                </TooltipContent>
              </Tooltip>
            </Flex>

            <ToolbarDropdown
              label={l.drawCharacter}
              data-testid="draw-char-dropdown"
              presentation={pickerPresentation}
              className={cn(
                (effectiveBrush.kind === "char" || effectiveBrush.kind === "icon") && "ring-2 ring-primary",
              )}
              icon={
                effectiveBrush.kind === "char" ? (
                  <Text
                    as="span"
                    size="xs"
                    className="flex h-4 w-4 items-center justify-center rounded-sm border border-border font-mono leading-none"
                  >
                    {effectiveBrush.char}
                  </Text>
                ) : effectiveBrush.kind === "icon" ? (
                  <CharacterGlyph
                    token={`{icon:${effectiveBrush.icon}}`}
                    charset={set ?? "led_5x7"}
                    size="sm"
                    height={16}
                    decorative
                  />
                ) : (
                  <Type className="w-4 h-4" />
                )
              }
            >
              {(close) => (
                <DrawCharPickerContent
                  current={effectiveBrush}
                  deviceType={deviceType}
                  code62Glyph={code62Glyph}
                  charset={set ?? undefined}
                  labels={drawCharPickerLabels}
                  onSelect={(brush) => {
                    onDrawBrushChange?.(brush);
                    close();
                  }}
                />
              )}
            </ToolbarDropdown>
          </>
        )}

        {!drawMode && (
          <>
            {/* Cut/Copy/Paste Controls */}
            <Flex align="center" gap="0.5" className="rounded-md border border-border overflow-hidden bg-background">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handleCut}
                    disabled={!hasSelection}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      hasSelection ? "hover:bg-muted/50" : "opacity-60 cursor-not-allowed",
                      "border-r border-border",
                    )}
                    aria-label={l.cutAriaLabel}
                  >
                    <Scissors className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.cut}</Text>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={!hasSelection}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      hasSelection ? "hover:bg-muted/50" : "opacity-60 cursor-not-allowed",
                      "border-r border-border",
                    )}
                    aria-label={l.copyAriaLabel}
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.copy}</Text>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handlePaste}
                    disabled={!hasClipboardContent}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      hasClipboardContent ? "hover:bg-muted/50" : "opacity-60 cursor-not-allowed",
                    )}
                    aria-label={l.pasteAriaLabel}
                  >
                    <ClipboardPaste className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.paste}</Text>
                </TooltipContent>
              </Tooltip>
            </Flex>

            {/* Divider after clipboard controls */}
            <Box className="h-6 w-px bg-border mx-1" />

            {/* Variables Dropdown */}
            {hasVariables ? (
              <ToolbarDropdown
                label={l.variables}
                returnFocus={focusEditor}
                icon={<Code2 className="w-4 h-4" />}
                presentation={pickerPresentation}
              >
                {renderVariableBody}
              </ToolbarDropdown>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled
                    className={cn(
                      "flex items-center justify-center p-1.5 rounded-md",
                      "text-muted-foreground cursor-not-allowed opacity-60",
                      "border border-transparent",
                    )}
                    aria-label={l.variablesNoVarsAvailable}
                  >
                    <Code2 className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.noVariablesAvailable}</Text>
                </TooltipContent>
              </Tooltip>
            )}

            {/* Injected entity picker.
                Deliberately NOT a `ToolbarDropdown`: the dropdown's
                outside-mousedown and capture-phase Escape handlers fight the
                picker's modal portal. A plain button plus a sibling dialog
                keeps both behaving. */}
            {hasEntityPicker && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      data-testid="home-assistant-entity-button"
                      onClick={() => setEntityPickerOpen(true)}
                      className={cn(
                        "flex items-center justify-center p-1.5 rounded-md transition-colors",
                        "border border-transparent hover:bg-muted/50",
                      )}
                      aria-label={l.homeAssistantEntities}
                    >
                      <House className="w-4 h-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <Text>{l.homeAssistantEntities}</Text>
                  </TooltipContent>
                </Tooltip>

                {entityPicker}
              </>
            )}

            {/* Colors Dropdown */}
            {(hasColors || hasSetMarkup) && (
              <ToolbarDropdown
                label={l.colors}
                returnFocus={focusEditor}
                icon={<Palette className="w-4 h-4" />}
                presentation={pickerPresentation}
              >
                {(close) => (
                  <ColorPickerContent
                    onInsert={(color: string) => {
                      handleInsert(color);
                      close();
                    }}
                    deviceType={deviceType}
                    code62Glyph={code62Glyph}
                    tileColors={tileColors}
                    charset={set ?? undefined}
                    activeTextColor={readActiveTextColor()}
                    activeBlockColor={readActiveBlockColor()}
                    hasSelection={editor ? !editor.state.selection.empty : false}
                    onInsertTextColor={
                      set?.colorSpans
                        ? (color) => {
                            handleTextColor(color);
                            close();
                          }
                        : undefined
                    }
                    onInsertBlockColor={
                      set?.blockSpans
                        ? (choice) => {
                            handleBlockColor(choice);
                            close();
                          }
                        : undefined
                    }
                    onInsertIcon={
                      setIcons.length > 0
                        ? (icon) => {
                            handleIcon(icon);
                            close();
                          }
                        : undefined
                    }
                    labels={colorPickerLabels}
                  />
                )}
              </ToolbarDropdown>
            )}

            {/* Formatting Dropdown */}
            {hasFormatting && (
              <ToolbarDropdown
                label={l.formatting}
                returnFocus={focusEditor}
                icon={<Type className="w-4 h-4" />}
                presentation={pickerPresentation}
              >
                {(close) => (
                  <FormattingPickerContent
                    formatting={templateVariables?.formatting}
                    labels={formattingPickerLabels}
                    tileColors={tileColors}
                    onInsert={(formatting: string) => {
                      handleInsert(formatting);
                      close();
                    }}
                  />
                )}
              </ToolbarDropdown>
            )}

            {/* Formulas — insert an empty formula node; the pill's panel auto-opens in the editor */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={insertFormula}
                  className={cn(
                    "flex items-center gap-1 px-2 py-1.5 rounded-md text-sm font-medium",
                    "hover:bg-muted/50 transition-colors",
                  )}
                  aria-label={l.insertFormulaAriaLabel ?? l.insertFormula}
                >
                  <SquareFunction className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <Text>{l.insertFormula}</Text>
              </TooltipContent>
            </Tooltip>

            {/* Wrap Toggle Button */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onWrapToggle}
                  className={cn(
                    "flex items-center justify-center p-1.5 rounded-md transition-colors",
                    "border border-transparent",
                    currentWrapEnabled ? "bg-primary text-primary-foreground" : "hover:bg-muted/50",
                  )}
                  aria-label={l.toggleWrap}
                >
                  <WrapText className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <Text>{currentWrapEnabled ? l.disableWrap : l.enableWrap}</Text>
              </TooltipContent>
            </Tooltip>

            {/* Divider */}
            {(hasVariables || hasColors || hasFormatting || hasSetMarkup) && (
              <Box className="h-6 w-px bg-border mx-1" />
            )}

            {/* Alignment Controls */}
            <Flex align="center" gap="0.5" className="rounded-md border border-border overflow-hidden bg-background">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => handleAlignmentClick("left")}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      currentAlignment === "left" ? "bg-primary text-primary-foreground" : "hover:bg-muted/50",
                    )}
                    aria-label={l.alignLeft}
                  >
                    <AlignLeft className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{l.alignLeft}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => handleAlignmentClick("center")}
                    className={cn(
                      "px-2 py-1.5 border-x border-border transition-colors",
                      currentAlignment === "center" ? "bg-primary text-primary-foreground" : "hover:bg-muted/50",
                    )}
                    aria-label={l.alignCenter}
                  >
                    <AlignCenter className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{l.alignCenter}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => handleAlignmentClick("right")}
                    className={cn(
                      "px-2 py-1.5 transition-colors",
                      currentAlignment === "right" ? "bg-primary text-primary-foreground" : "hover:bg-muted/50",
                    )}
                    aria-label={l.alignRight}
                  >
                    <AlignRight className="w-4 h-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{l.alignRight}</TooltipContent>
              </Tooltip>
            </Flex>

            {/* Sync from Board — icon-only button pushed to the far right */}
            {onSyncFromBoard && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={onSyncFromBoard}
                    disabled={syncFromBoardPending}
                    className={cn(
                      "flex items-center justify-center p-1.5 rounded-md transition-colors",
                      "hover:bg-muted/50 border border-transparent",
                      syncFromBoardPending && "opacity-60 cursor-not-allowed",
                    )}
                    aria-label={l.syncFromBoard}
                  >
                    <Download className={cn("w-4 h-4", syncFromBoardPending && "animate-pulse")} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <Text>{l.syncFromBoardTooltip}</Text>
                </TooltipContent>
              </Tooltip>
            )}
          </>
        )}
        {trailing != null && <Box className="ml-auto flex shrink-0 items-center">{trailing}</Box>}
      </Flex>
    </TooltipProvider>
  );
}

// Memoized: this toolbar renders unconditionally on every parent render, but
// its own inputs (alignment, wrap, `editor` identity, the callbacks below)
// change rarely — while the parent `TemplateEditor` re-renders once per
// keystroke (a fresh `lineHeights`/`onChange` cycle). The shallow-prop compare
// bails out of reconciling this ~15-button, tooltip-heavy tree on edits that
// don't touch it. For the memo to hold, every prop the parent passes must be
// referentially stable — in particular the `onAlignmentChange`/`onWrapToggle`
// handlers (hoisted to `useCallback` in `TemplateEditor`) and any object a host
// forwards through `toolbarProps` (a fresh object each render would defeat it).
export const TemplateEditorToolbar = memo(TemplateEditorToolbarImpl);
