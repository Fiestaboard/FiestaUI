"use client";

/**
 * BoardViewport — a board that scrolls inside its bezel instead of shrinking
 * (owner rule 9, C8 / WEB-07; Figma 02 `Board / Scroll viewport` `36:35275`,
 * 07 `57:27771`).
 *
 * A board wider than its slot keeps its real tiles and scrolls sideways:
 * - the bezel stays put and clips; a 44 px fade in the bezel colour
 *   (`--board-edge-fade` → `--board-edge-fade-clear`) marks each side that has
 *   more board;
 * - scrolling snaps one Note at a time on a note array, one column of Notes on a
 *   multi-row array, and one tile column on everything else;
 * - an indicator reads "Note 1 of 3", "Column 1 of 2 · 4 notes" or
 *   "Columns 1–16 of 22", and is what the region's description points at;
 * - the region is a tab stop: ← → move a page, Home / End jump, F toggles
 *   Fit / Actual size; scrolling is instant under reduced motion.
 *
 * **Fit** is the opt-in overview: the board scales to the slot. When that puts
 * a tile under `minTile` (default 13 px, Tile sm — the floor no board tile may
 * go under) the view is labelled an overview, "tap Actual to read". Actual size
 * is the default; the mode follows the R1 precedence shared with
 * `ScaledBoardDisplay` (see `useBoardPreviewMode`).
 *
 * A board that fits draws no chrome at all: no toggle, indicator or fade.
 *
 * The mode shares one session key with ScaledBoardDisplay: a Fit tap carries
 * over to boards mounted later in the session (not to ones already on
 * screen), and a host that controls `mode` should pass `persist={false}`.
 * See `useBoardPreviewMode`.
 *
 * The board renders through `BoardDisplay` with `bezel={false}`; the viewport
 * draws the housing itself so the frame does not scroll away with the tiles.
 *
 * **`layout`** (slice 1.5e) places the board the way the screen designs do, with
 * the same vocabulary and tile sizes as `ScaledBoardDisplay`:
 * - `phone-hero` (Tile sm), `medium-hero` (Tile md) and `full-screen` (Tile lg)
 *   are hero placements (07a `306:53082`, `303:22566`). The tiles sit 12 px
 *   across and 16 px down from the bezel's outer edge, as drawn: 07a's 3 px
 *   stroke is inside the frame, so a 22-column Flagship is 373 px wide and fits
 *   a 390 phone with 8 px gutters. The bezel hugs a board that fits, centred,
 *   with 07a's radius and shadow. A board that overflows by so little that
 *   fitting it keeps every tile at or above `minTile` *settles*: it renders
 *   fitted, with no scroll chrome, instead of hiding a column behind the fade.
 *   Below the floor it scrolls, as without a layout.
 * - `pane` (Tile md) is the editor's preview: the default inset and Actual size.
 * - No layout: the 02 viewport, unchanged. The bezel fills the slot and the
 *   board sits centred in it (02 `36:32556`).
 */

import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { resolveDimensions } from "../../lib/board-dimensions";
import { cn } from "../../lib/utils";
import { BoardDisplay, type BoardDisplayProps } from "./board-display";
import { type BoardPreviewMode, type BoardPreviewModeOptions, useBoardPreviewMode } from "./board-preview-mode";
import { BoardPreviewModeToggle } from "./board-preview-mode-toggle";
import {
  type BoardViewportPaging,
  currentPage,
  pageOffsets,
  pageStartColumns,
  pagingKind,
  visibleColumns,
} from "./board-viewport-geometry";
import { useReducedMotion } from "./reduced-motion";
import type { ScaledBoardLayout } from "./scaled-board-display";

/** Inset between the bezel and the tiles, in px (Figma: 12). */
export const BOARD_VIEWPORT_PADDING = 12;

/** The tile floor: Tile sm's width. Below it a Fit view is an overview. */
export const BOARD_MIN_TILE = 13;

/**
 * A hero layout's inset, from the bezel's outer edge to the tiles, in px
 * (07a `306:53082`: StaticBoardDisplay's 12 / 16 with the stroke inside).
 */
export const BOARD_VIEWPORT_HERO_INSET = { x: 12, y: 16 } as const;

/** The viewport bezel's border width, in px (`border-[3px]`). */
const BEZEL_BORDER = 3;

/** Tile size per layout. The same table as ScaledBoardDisplay's; a test pins the two together. */
const LAYOUT_SIZE: Record<ScaledBoardLayout, NonNullable<BoardDisplayProps["size"]>> = {
  "phone-hero": "sm",
  "medium-hero": "md",
  pane: "md",
  "full-screen": "lg",
};

/** The hero placements: 07a inset, hugging bezel, settle to fit. `pane` is not one. */
const HERO_LAYOUTS: ReadonlySet<ScaledBoardLayout> = new Set(["phone-hero", "medium-hero", "full-screen"]);

/** 07a hero bezel shadow (StaticBoardDisplay `4:3217`: drop 0 2 4, inner highlight). */
const HERO_SHADOW: Record<"black" | "white", string> = {
  black: "0 2px 4px rgba(0,0,0,0.4), inset 0 1px 1px rgba(255,255,255,0.06)",
  white: "0 2px 4px rgba(0,0,0,0.1), inset 0 1px 2px rgba(255,255,255,0.9)",
};

export interface BoardViewportLabels {
  /** The scroll region's accessible name. Default "Board preview". */
  region?: string;
  /** The Fit / Actual size group's name. Default "Preview size". */
  previewSize?: string;
  /** Default "Fit". */
  fit?: string;
  /** Default "Actual size". */
  actual?: string;
  /** One-row note array. Default `Note ${current} of ${total}`. */
  note?: (current: number, total: number) => string;
  /** Multi-row note array. Default `Column ${current} of ${total} · ${notes} notes`. */
  arrayColumn?: (current: number, total: number, notes: number) => string;
  /** Any other board. Default `Columns ${first}–${last} of ${total}`. */
  columns?: (first: number, last: number, total: number) => string;
  /**
   * A Fit view under the tile floor. `notes` is null for a board that is not a
   * note array. Default `Overview · ${notes} notes · tap Actual to read`, or
   * `… ${columns} columns …`.
   */
  overview?: (notes: number | null, columns: number) => string;
}

export const defaultBoardViewportLabels: Required<BoardViewportLabels> = {
  region: "Board preview",
  previewSize: "Preview size",
  fit: "Fit",
  actual: "Actual size",
  note: (current, total) => `Note ${current} of ${total}`,
  arrayColumn: (current, total, notes) => `Column ${current} of ${total} · ${notes} notes`,
  columns: (first, last, total) => `Columns ${first}–${last} of ${total}`,
  overview: (notes, columns) =>
    notes === null
      ? `Overview · ${columns} columns · tap Actual to read`
      : `Overview · ${notes} notes · tap Actual to read`,
};

export interface BoardViewportProps extends Omit<BoardDisplayProps, "bezel">, BoardPreviewModeOptions {
  /** Caption above the board, left of the toggle — e.g. "NOTE ARRAY 3×1 · 45×3". */
  title?: ReactNode;
  /** Appended after the indicator while the board scrolls — e.g. "swipe", or the web's keyboard hint. */
  hint?: ReactNode;
  /** The tile floor in px. A Fit view whose tiles fall under it is labelled an overview. Default 13. */
  minTile?: number;
  labels?: BoardViewportLabels;
  /**
   * How the current page is marked: `"pill"` (default) is web 07's wide dash;
   * `"dot"` is mobile 02's 8 px dot.
   */
  indicator?: "pill" | "dot";
  /**
   * Show the Fit / Actual size pills while the board overflows. Default
   * `true`. Pass `false` when the host renders a `BoardPreviewModeToggle`
   * itself (e.g. in `EditorPreview`'s `headerAction`) and controls `mode`;
   * F still toggles, through `onModeChange`.
   */
  showModeToggle?: boolean;
  /**
   * Where the board sits, as on `ScaledBoardDisplay`. It sets the tile size
   * (`size` still wins) and, for the hero layouts (`phone-hero`,
   * `medium-hero`, `full-screen`), 07a's inset, a bezel that hugs a fitting
   * board, and settle-to-fit above `minTile`. Without it, nothing changes.
   */
  layout?: ScaledBoardLayout;
  /** Class for the viewport's root. (`className` goes to the board, as on BoardDisplay.) */
  rootClassName?: string;
}

interface Geometry {
  clientWidth: number;
  scrollWidth: number;
  boardWidth: number;
  boardHeight: number;
  tileWidth: number;
  tileOffsets: number[];
}

const EMPTY_GEOMETRY: Geometry = {
  clientWidth: 0,
  scrollWidth: 0,
  boardWidth: 0,
  boardHeight: 0,
  tileWidth: 0,
  tileOffsets: [],
};

function sameGeometry(a: Geometry, b: Geometry): boolean {
  return (
    a.clientWidth === b.clientWidth &&
    a.scrollWidth === b.scrollWidth &&
    a.boardWidth === b.boardWidth &&
    a.boardHeight === b.boardHeight &&
    a.tileWidth === b.tileWidth &&
    a.tileOffsets.length === b.tileOffsets.length &&
    a.tileOffsets.every((v, i) => v === b.tileOffsets[i])
  );
}

/*
 * Snap targets, as descendant variants on the scroller: BoardDisplay is not
 * edited (it belongs to the perf session), so its first row's tiles are
 * selected from outside. Spelled out in full so Tailwind's scanner sees them.
 */
const SNAP_CLASSES: Record<BoardViewportPaging, string> = {
  note: "snap-x snap-mandatory [&_[data-note-row]:first-child>[data-note-tile]:first-child]:snap-start [&_[data-note-row]:first-child>[data-note-col-seam]]:snap-start",
  "array-column":
    "snap-x snap-mandatory [&_[data-note-row]:first-child>[data-note-tile]:first-child]:snap-start [&_[data-note-row]:first-child>[data-note-col-seam]]:snap-start",
  column: "snap-x snap-mandatory [&_[data-note-row]:first-child>[data-note-tile]]:snap-start",
};

interface View {
  page: number;
  first: number;
  last: number;
  atStart: boolean;
  atEnd: boolean;
}

function deriveView(geometry: Geometry, startColumns: number[], scrollLeft: number, padding: number): View {
  const maxScroll = Math.max(0, geometry.scrollWidth - geometry.clientWidth);
  const offsets = pageOffsets(geometry.tileOffsets, startColumns);
  const { first, last } = visibleColumns(
    geometry.tileOffsets,
    geometry.tileWidth,
    padding,
    scrollLeft,
    geometry.clientWidth,
  );
  return {
    page: currentPage(offsets, scrollLeft, maxScroll),
    first,
    last,
    atStart: scrollLeft <= 0.5,
    atEnd: scrollLeft >= maxScroll - 0.5,
  };
}

function sameView(a: View, b: View) {
  return (
    a.page === b.page && a.first === b.first && a.last === b.last && a.atStart === b.atStart && a.atEnd === b.atEnd
  );
}

export function BoardViewport({
  title,
  hint,
  minTile = BOARD_MIN_TILE,
  labels: labelOverrides,
  rootClassName,
  indicator = "pill",
  showModeToggle = true,
  layout,
  mode: modeProp,
  onModeChange,
  defaultMode = "actual",
  persist = true,
  ...boardProps
}: BoardViewportProps) {
  const labels = { ...defaultBoardViewportLabels, ...labelOverrides };
  const [mode, setMode] = useBoardPreviewMode({ mode: modeProp, onModeChange, defaultMode, persist });
  const reducedMotion = useReducedMotion();
  const indicatorId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const prevModeRef = useRef(mode);

  const size = boardProps.size ?? (layout ? LAYOUT_SIZE[layout] : undefined);
  const hero = layout !== undefined && HERO_LAYOUTS.has(layout);
  // Scroller padding inside the 3 px border: 07a's inset on a hero, 12 all round otherwise.
  const padX = hero ? BOARD_VIEWPORT_HERO_INSET.x - BEZEL_BORDER : BOARD_VIEWPORT_PADDING;
  const padY = hero ? BOARD_VIEWPORT_HERO_INSET.y - BEZEL_BORDER : BOARD_VIEWPORT_PADDING;

  const deviceType = boardProps.deviceType ?? "flagship";
  const notesWide = boardProps.notesWide ?? 1;
  const notesTall = boardProps.notesTall ?? 1;
  const { cols } = resolveDimensions(deviceType, notesWide, notesTall, boardProps.gridRows, boardProps.gridCols);
  const paging = pagingKind(deviceType, notesWide, notesTall);
  const startColumns = useMemo(() => pageStartColumns(paging, cols), [paging, cols]);
  const isWhite = boardProps.boardType === "white";

  const [geometry, setGeometry] = useState<Geometry>(EMPTY_GEOMETRY);
  const [view, setView] = useState<View>({ page: 0, first: 1, last: 1, atStart: true, atEnd: false });

  const updateView = useCallback(
    (g: Geometry) => {
      const scroller = scrollerRef.current;
      const next = deriveView(g, startColumns, scroller?.scrollLeft ?? 0, padX);
      setView((prev) => (sameView(prev, next) ? prev : next));
    },
    [startColumns, padX],
  );

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    /* v8 ignore next -- the ref is set before any layout effect runs */
    if (!scroller) return;
    const board = scroller.querySelector<HTMLElement>("[data-slot=board-display]");
    const row = board?.querySelector("[data-note-row]");
    const tiles = row ? (Array.from(row.children) as HTMLElement[]) : [];
    const origin = tiles[0]?.getBoundingClientRect().left ?? 0;
    const next: Geometry = {
      clientWidth: scroller.clientWidth,
      scrollWidth: scroller.scrollWidth,
      boardWidth: board?.offsetWidth ?? 0,
      boardHeight: board?.offsetHeight ?? 0,
      tileWidth: tiles[0]?.offsetWidth ?? 0,
      tileOffsets: tiles.map((t) => t.getBoundingClientRect().left - origin),
    };
    setGeometry((prev) => (sameGeometry(prev, next) ? prev : next));
    updateView(next);
  }, [updateView]);

  useLayoutEffect(() => {
    measure();
  }, [
    measure,
    mode,
    boardProps.message,
    boardProps.cells,
    size,
    deviceType,
    notesWide,
    notesTall,
    boardProps.gridRows,
    boardProps.gridCols,
  ]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    /* v8 ignore next */
    if (!scroller) return;
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    };
    // Observe the scroller and the scaled wrapper. Both stay mounted across
    // Fit ↔ Actual (one tree shape), so the observer never watches a detached
    // node; the wrapper's layout box follows the board's natural size.
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    const wrapper = scroller.querySelector("[data-slot=board-viewport-scaled]");
    if (wrapper) ro.observe(wrapper);
    window.addEventListener("resize", schedule);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [measure]);

  // After a switch to Actual size, start from the board's left edge. Keyed on
  // the mode itself, not on who changed it, so a host's header toggle (a
  // controlled `mode`) lands where the pills and F do (slice 1.5d).
  useEffect(() => {
    const previous = prevModeRef.current;
    prevModeRef.current = mode;
    if (previous === "fit" && mode === "actual") scrollTo(0, "auto");
  }, [mode]);

  const viewportWidth = geometry.clientWidth - 2 * padX;
  const measured = viewportWidth > 0 && geometry.boardWidth > 0;
  const wider = measured && geometry.boardWidth > viewportWidth + 0.5;
  const fitScale = wider ? viewportWidth / geometry.boardWidth : 1;
  // A hero board that would hide only what fitting can show at or above the
  // floor settles to fit (the 768 case): no scroll, no chrome. Below the floor
  // it scrolls, as boards always do (owner rule).
  const settled = wider && hero && geometry.tileWidth * fitScale >= minTile;
  const overflowing = wider && !settled;
  const fitted = settled || (overflowing && mode === "fit");
  const scrolling = overflowing && mode === "actual";
  const scale = fitted ? fitScale : 1;
  const overview = fitted && geometry.tileWidth * scale < minTile;
  // G4: a hero bezel hugs a board that fits (07a draws a hugging board). A
  // wider board's bezel fills the slot, whose width the fit and scroll use.
  const hug = hero && !wider;
  const maxScroll = Math.max(0, geometry.scrollWidth - geometry.clientWidth);
  const offsets = pageOffsets(geometry.tileOffsets, startColumns);

  function scrollTo(left: number, behavior: ScrollBehavior) {
    const scroller = scrollerRef.current;
    /* v8 ignore next */
    if (!scroller) return;
    if (typeof scroller.scrollTo === "function") scroller.scrollTo({ left, behavior });
    else scroller.scrollLeft = left;
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      setMode(mode === "fit" ? "actual" : "fit");
      return;
    }
    if (!scrolling) return;
    const scroller = event.currentTarget;
    const page = currentPage(offsets, scroller.scrollLeft, maxScroll);
    let target: number;
    if (event.key === "ArrowRight") target = offsets[Math.min(page + 1, offsets.length - 1)];
    else if (event.key === "ArrowLeft") target = offsets[Math.max(page - 1, 0)];
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = maxScroll;
    else return;
    event.preventDefault();
    scrollTo(Math.min(target, maxScroll), reducedMotion ? "auto" : "smooth");
  };

  const notes = deviceType === "note_array" ? notesWide * notesTall : null;
  let indicatorText: string | null = null;
  if (scrolling) {
    if (paging === "note") indicatorText = labels.note(view.page + 1, offsets.length);
    else if (paging === "array-column") indicatorText = labels.arrayColumn(view.page + 1, offsets.length, notes ?? 0);
    else indicatorText = labels.columns(view.first, view.last, cols);
  } else if (overview) {
    indicatorText = labels.overview(notes, cols);
  }

  // The polite region speaks once a scroll settles (scrollend, or 150 ms of
  // quiet), not on every column a swipe crosses. The visible text follows the
  // scroll live; changes that are not scrolls (mount, Fit ↔ Actual) speak at once.
  const [announced, setAnnounced] = useState(indicatorText);
  const latestTextRef = useRef(indicatorText);
  latestTextRef.current = indicatorText;
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = useCallback(() => {
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
    setAnnounced(latestTextRef.current);
  }, []);
  useEffect(() => {
    if (settleTimerRef.current === null) setAnnounced(indicatorText);
  }, [indicatorText]);
  useEffect(() => {
    const scroller = scrollerRef.current;
    /* v8 ignore next */
    if (!scroller) return;
    scroller.addEventListener("scrollend", settle);
    return () => {
      scroller.removeEventListener("scrollend", settle);
      if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    };
  }, [settle]);
  const onScroll = () => {
    updateView(geometry);
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(settle, 150);
  };

  const fadeFrom = isWhite ? "var(--color-board-bezel-light)" : "var(--board-edge-fade)";
  const fadeTo = isWhite ? "transparent" : "var(--board-edge-fade-clear)";
  const fade = (side: "start" | "end", visible: boolean) => (
    <div
      aria-hidden="true"
      data-slot="board-viewport-fade"
      data-side={side}
      data-visible={visible}
      className={cn(
        "pointer-events-none absolute inset-y-0 w-11 transition-opacity motion-reduce:transition-none",
        side === "start" ? "left-0" : "right-0",
        visible ? "opacity-100" : "opacity-0",
      )}
      style={{ background: `linear-gradient(${side === "start" ? "to right" : "to left"}, ${fadeFrom}, ${fadeTo})` }}
    />
  );

  const board = <BoardDisplay {...boardProps} size={size} bezel={false} />;

  return (
    <div
      data-slot="board-viewport"
      data-mode={mode}
      data-overflow={overflowing}
      data-overview={overview}
      {...(layout ? { "data-layout": layout, "data-settled": settled } : {})}
      className={cn("flex w-full min-w-0 flex-col gap-2.5", rootClassName)}
    >
      {(title || (overflowing && showModeToggle)) && (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <div className="min-w-0 font-mono text-xs tracking-wide text-muted-foreground uppercase">{title}</div>
          {overflowing && showModeToggle && (
            // The shared toggle (1.5d) at the touch size: 44 px targets on any
            // pointer around the 22 px pills (02 S-1), in a 44 px row.
            <BoardPreviewModeToggle
              size="touch"
              mode={mode}
              onModeChange={setMode}
              labels={{ previewSize: labels.previewSize, fit: labels.fit, actual: labels.actual }}
            />
          )}
        </div>
      )}
      <div
        data-slot="board-viewport-bezel"
        className={cn(
          // The focus ring is an outline, not a ring: a ring is a box-shadow, which
          // the hero bezel's inline boxShadow overrides, leaving no visible focus.
          "relative overflow-hidden border-[3px] outline-ring has-[[data-slot=board-viewport-scroller]:focus-visible]:outline-2 has-[[data-slot=board-viewport-scroller]:focus-visible]:outline-offset-2",
          // 07a's StaticBoardDisplay radius (10) on a hero; 02's rounded-xl otherwise.
          hero ? "rounded-lg" : "rounded-xl",
          hug && "mx-auto w-fit max-w-full",
        )}
        style={{
          backgroundColor: isWhite ? "var(--color-board-bezel-light)" : "var(--color-board-bezel-dark)",
          borderColor: isWhite ? "var(--color-board-bezel-border-light)" : "var(--color-board-bezel-border-dark)",
          ...(hero ? { boxShadow: HERO_SHADOW[isWhite ? "white" : "black"] } : {}),
        }}
      >
        {/* A scrollable region must be focusable (axe scrollable-region-focusable),
            and its keys are what replace the scrollbar it hides: ← → Home End F.
            It is a `region` landmark only while it scrolls; a board that fits is a
            named `group`, so a list of boards does not pile up landmarks. In a
            list, pass each board its own `labels.region`. At Fit it cannot scroll,
            so it leaves the Tab order (the Fit / Actual size toggle, ours or the
            host's, is the way back) but stays focusable: F from Actual size keeps
            focus here instead of dropping it to the body. */}
        <div
          ref={scrollerRef}
          role={overflowing ? "region" : "group"}
          aria-label={labels.region}
          aria-describedby={announced ? indicatorId : undefined}
          tabIndex={scrolling ? 0 : overflowing ? -1 : undefined}
          data-slot="board-viewport-scroller"
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          className={cn(
            "overflow-y-hidden outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            fitted ? "overflow-x-hidden" : "overflow-x-auto",
            scrolling && SNAP_CLASSES[paging],
          )}
          style={
            hero
              ? { padding: `${padY}px ${padX}px`, scrollPaddingLeft: padX }
              : { padding: BOARD_VIEWPORT_PADDING, scrollPaddingLeft: BOARD_VIEWPORT_PADDING }
          }
        >
          {/* One tree shape in both modes, so Fit ↔ Actual never remounts the
              board (its flap state survives) and observers keep their targets. */}
          <div
            data-slot="board-viewport-box"
            className={cn("mx-auto", !fitted && "w-max")}
            style={
              fitted
                ? { width: scale < 1 ? viewportWidth : geometry.boardWidth, height: geometry.boardHeight * scale }
                : undefined
            }
          >
            <div
              data-slot="board-viewport-scaled"
              style={
                fitted
                  ? { transform: `scale(${scale})`, transformOrigin: "top left", width: "fit-content" }
                  : { width: "fit-content" }
              }
            >
              {board}
            </div>
          </div>
        </div>
        {scrolling && fade("start", !view.atStart)}
        {scrolling && fade("end", !view.atEnd)}
      </div>
      {/* Always mounted, so its first change is a mutation AT announces. */}
      <span id={indicatorId} aria-live="polite" className="sr-only" data-slot="board-viewport-live">
        {announced}
      </span>
      {indicatorText && (
        <div data-slot="board-viewport-indicator" className="flex items-center gap-2.5 text-xs text-muted-foreground">
          {paging === "column" ? (
            <span
              aria-hidden="true"
              className="relative h-1 w-8 shrink-0 overflow-hidden rounded-full bg-muted-foreground/25"
            >
              <span
                data-slot="board-viewport-progress-thumb"
                className="absolute inset-y-0 rounded-full bg-foreground"
                style={
                  overview
                    ? { left: "0%", width: "100%" }
                    : {
                        left: `${((view.first - 1) / cols) * 100}%`,
                        width: `${((view.last - view.first + 1) / cols) * 100}%`,
                      }
                }
              />
            </span>
          ) : (
            <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5">
              {offsets.map((_, i) => {
                const current = overview || i === view.page;
                // An overview lights every page as a dot (02): pills on every
                // page would read as all of them selected.
                const shape = overview ? "dot" : indicator;
                return (
                  <span
                    key={i}
                    data-slot="board-viewport-dot"
                    data-current={current}
                    data-shape={shape}
                    className={cn(
                      "rounded-full",
                      !current && "size-1.5 bg-muted-foreground/40",
                      current && (shape === "pill" ? "h-1.5 w-4 bg-foreground" : "size-2 bg-foreground"),
                    )}
                  />
                );
              })}
            </span>
          )}
          <span>
            <span aria-hidden="true" data-slot="board-viewport-indicator-text">
              {indicatorText}
            </span>
            {hint && scrolling ? <> · {hint}</> : null}
          </span>
        </div>
      )}
    </div>
  );
}
