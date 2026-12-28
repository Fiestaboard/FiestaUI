/**
 * FiestaBoard Official Color Palette
 *
 * These are the 8 official colors supported by the board hardware.
 * All UI components should use these colors for consistency between
 * the preview display and status indicators.
 *
 * The hex values here are the same values published as `--color-board-*`
 * tokens in theme.css — the tokens and this module are two views of the
 * one palette contract. Keep them in lockstep.
 *
 * Reference: https://fiestaboard.app/docs/reference/color-guide
 *
 * Color Codes:
 * - 63: Red    - Alerts, hot temperatures, errors
 * - 64: Orange - Warm temperatures, warnings
 * - 65: Yellow - Comfortable temperatures, cautions
 * - 66: Green  - Good status, success, cool temperatures
 * - 67: Blue   - Information, cold temperatures
 * - 68: Violet - Very cold, secondary info
 * - 69: White  - Reserved
 * - 70: Black  - Reserved (same as tile background)
 */

// Board's official color hex values (= theme.css --color-board-* tokens)
export const BOARD_COLORS = {
  red: "#eb4034",
  orange: "#f5a623",
  yellow: "#f8e71c",
  green: "#7ed321",
  blue: "#4a90d9",
  violet: "#9b59b6",
  white: "#ffffff",
  black: "#1a1a1a",
} as const;

/**
 * Legacy alias. The FiestaBoard app named this exact map `FIESTABOARD_COLORS`
 * (`@/lib/board-colors`), and its template-editor components import it by that
 * name. Same object, same name → hex contract — kept so the app can drop its
 * local copy without a rename sweep. Prefer `BOARD_COLORS` in new code.
 */
export const FIESTABOARD_COLORS = BOARD_COLORS;

// Type for board color names
export type BoardColorName = keyof typeof BOARD_COLORS;

// Numeric code to color mapping (for board API)
export const COLOR_CODE_MAP: Record<string, string> = {
  "63": BOARD_COLORS.red,
  "64": BOARD_COLORS.orange,
  "65": BOARD_COLORS.yellow,
  "66": BOARD_COLORS.green,
  "67": BOARD_COLORS.blue,
  "68": BOARD_COLORS.violet,
  "69": BOARD_COLORS.white,
  "70": BOARD_COLORS.black,
  "71": BOARD_COLORS.black, // Filled tile
};

// Combined mapping for both numeric codes and named colors.
// Built on a null-prototype object so that inherited keys (`toString`,
// `constructor`, …) can never masquerade as valid colors: a message
// containing `{toString}` must not pass the lookup guards in parseLine and
// resolveColorCode. Lookups also skip the prototype chain on a miss.
export const ALL_COLOR_CODES: Record<string, string> = Object.assign(Object.create(null), {
  // Numeric codes
  ...COLOR_CODE_MAP,
  // Named aliases
  red: BOARD_COLORS.red,
  orange: BOARD_COLORS.orange,
  yellow: BOARD_COLORS.yellow,
  green: BOARD_COLORS.green,
  blue: BOARD_COLORS.blue,
  violet: BOARD_COLORS.violet,
  purple: BOARD_COLORS.violet, // alias
  white: BOARD_COLORS.white,
  black: BOARD_COLORS.black,
  // The filled tile, code 71 — FiestaBoard's renderer accepts `{filled}`
  // as its name, so the preview must draw the same tile.
  filled: COLOR_CODE_MAP["71"],
});

// List of available color names for pickers/selectors
export const AVAILABLE_COLORS: BoardColorName[] = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "violet",
  "white",
  "black",
];

// Color display configuration for UI elements (backgrounds, text colors).
// Utility classes resolve through the --color-board-* theme.css tokens.
export const COLOR_DISPLAY: Record<BoardColorName, { bg: string; text: string }> = {
  red: { bg: "bg-board-red", text: "text-board-black" },
  orange: { bg: "bg-board-orange", text: "text-board-black" },
  yellow: { bg: "bg-board-yellow", text: "text-board-black" },
  green: { bg: "bg-board-green", text: "text-board-black" },
  blue: { bg: "bg-board-blue", text: "text-board-black" },
  violet: { bg: "bg-board-violet", text: "text-board-white" },
  white: { bg: "bg-board-white border", text: "text-board-black" },
  black: { bg: "bg-board-black", text: "text-board-white" },
};

// Helper function to get color by name or code
export function getBoardColor(nameOrCode: string): string {
  const lowerKey = nameOrCode.toLowerCase();
  return ALL_COLOR_CODES[nameOrCode] || ALL_COLOR_CODES[lowerKey] || BOARD_COLORS.black;
}

// Helper function to check if a string is a valid color
export function isValidBoardColor(value: string): boolean {
  const lowerKey = value.toLowerCase();
  return Object.hasOwn(ALL_COLOR_CODES, value) || Object.hasOwn(ALL_COLOR_CODES, lowerKey);
}

/**
 * How a device draws its colour codes, by numeric code (`"63"`–`"71"`) →
 * `#rrggbb`. A code it leaves out is drawn as named. Comes from the device
 * model (`appearance.tileColors`, resolved for the board's settings by
 * `resolveTilePalette`); the kit itself knows no device's quirks.
 */
export type TilePalette = Readonly<Record<string, string>>;

/** The numeric code of each colour name, for looking a name up in a palette. */
const CODE_BY_NAME: Readonly<Record<string, string>> = Object.assign(Object.create(null), {
  red: "63",
  orange: "64",
  yellow: "65",
  green: "66",
  blue: "67",
  violet: "68",
  purple: "68",
  white: "69",
  black: "70",
  filled: "71",
});

/**
 * The palette `boardType="white"` stood for before device models declared
 * their own: a white Vestaboard draws white (69) as black and black (70) as
 * white. Only the deprecated fallback uses it; a model says this itself.
 */
export const LEGACY_WHITE_BOARD_TILE_COLORS: TilePalette = Object.freeze({
  "69": BOARD_COLORS.black,
  "70": BOARD_COLORS.white,
});

/** Whether two palettes draw every code the same (by content, not identity). */
export function samePalette(a: TilePalette | undefined, b: TilePalette | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
}

/** A colour name's numeric code, or the code itself. */
function numericCode(code: string): string {
  const lower = code.toLowerCase();
  return Object.hasOwn(CODE_BY_NAME, lower) ? CODE_BY_NAME[lower] : code;
}

/**
 * The colour a tile is drawn in: a numeric code or colour name, through the
 * device's palette. A code the palette leaves out keeps its own colour; an
 * unknown code is drawn black, as it always has been.
 */
export function tileColor(code: string, palette?: TilePalette): string {
  const numeric = numericCode(code);
  if (palette && Object.hasOwn(palette, numeric)) return palette[numeric];
  return ALL_COLOR_CODES[numeric] || ALL_COLOR_CODES[code] || BOARD_COLORS.black;
}

const NAMES = Object.keys(BOARD_COLORS) as BoardColorName[];

/**
 * The colour a person sees on the tile, by name — for labels and pickers.
 * The token's own name, unless the palette draws that code as another board
 * colour. A palette colour that is not a board colour keeps the token's name.
 */
export function shownColorName(code: string, palette?: TilePalette): string {
  const numeric = numericCode(code);
  const own = NAMES.find((name) => CODE_BY_NAME[name] === numeric) ?? code;
  if (!palette || !Object.hasOwn(palette, numeric)) return own;
  const hex = palette[numeric].toLowerCase();
  return NAMES.find((name) => BOARD_COLORS[name] === hex) ?? own;
}

/**
 * Resolve a colour code to hex, with the old white-board swap.
 *
 * @deprecated Pass the device model's palette to {@link tileColor} instead
 * (`resolveTilePalette(model, { board_color })`). The swap is a Vestaboard
 * trait the Vestaboard model now declares; this keeps it for callers that
 * only know `boardType`.
 */
export function resolveColorCode(code: string, isWhiteBoard: boolean): string {
  return tileColor(code, isWhiteBoard ? LEGACY_WHITE_BOARD_TILE_COLORS : undefined);
}
