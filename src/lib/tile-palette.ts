/**
 * A device model's tile colours, resolved for one board's settings.
 *
 * A model says how its colour codes look in `appearance.tileColors`, keyed by
 * the board settings it offers (`appearance.options`): a white Vestaboard
 * draws white (69) as black and black (70) as white, and says so as
 * `{ board_color: { white: { "69": "#1a1a1a", "70": "#ffffff" } } }`. The kit
 * and the apps using it pass the model and the board's settings along; none
 * of them knows which device swaps what.
 */

import { shownColorName, tileColor, type TilePalette } from "./board-colors";
import type { DeviceModel } from "./devices";

export { shownColorName, tileColor, type TilePalette };

const EMPTY: TilePalette = Object.freeze({});
const cache = new WeakMap<DeviceModel, Map<string, TilePalette>>();

/**
 * The palette a board on `model` gets for its settings (`{ board_color:
 * "white" }`, the same overrides `DisplayPreview`'s `appearance` takes). Only
 * a setting the model offers counts. The result is frozen and the same object
 * for the same model and settings, so memoised renderers can compare it by
 * reference.
 */
export function resolveTilePalette(
  model: DeviceModel,
  settings: Readonly<Record<string, string>> | undefined,
): TilePalette {
  const declared = model.appearance?.tileColors;
  const options = model.appearance?.options;
  if (!declared || !options || !settings) return EMPTY;
  const applied = Object.entries(settings)
    .filter(([key, value]) => Object.hasOwn(options, key) && options[key].includes(value))
    .filter(([key, value]) => Object.hasOwn(declared, key) && Object.hasOwn(declared[key], value))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (applied.length === 0) return EMPTY;
  const key = JSON.stringify(applied);
  let byModel = cache.get(model);
  if (!byModel) cache.set(model, (byModel = new Map()));
  const hit = byModel.get(key);
  if (hit) return hit;
  const palette: TilePalette = Object.freeze(
    Object.assign({}, ...applied.map(([option, value]) => declared[option][value])),
  );
  byModel.set(key, palette);
  return palette;
}
