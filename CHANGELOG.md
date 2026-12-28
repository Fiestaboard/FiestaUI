# @fiestaboard/ui

## 8.18.0

### Minor Changes

- [#455](https://github.com/Fiestaboard/FiestaUI/pull/455) [`afd44f6`](https://github.com/Fiestaboard/FiestaUI/commit/afd44f65adb0408b954d5a403849fb9d49cd41aa) Thanks [@jeffredodd](https://github.com/jeffredodd)! - `TemplateEditor` on an LED character set: spaces stay plain spaces and are no longer flagged, the caption counts the rows in use, Enter stops at the board's last row, and a color picked with nothing selected applies to what you type next. "Colour" is now spelled "color" in its labels.

## 8.17.0

### Minor Changes

- [#470](https://github.com/Fiestaboard/FiestaUI/pull/470) [`7c5a69b`](https://github.com/Fiestaboard/FiestaUI/commit/7c5a69b9328483c23a04afd85093a8e247b02ca6) Thanks [@jeffredodd](https://github.com/jeffredodd)! - Device models can now say how their colour codes look under a board setting (`appearance.tileColors`, in the type, `validateDeviceModel` and `device-model.schema.json`), and the kit draws from that palette instead of a white-board rule of its own. `resolveTilePalette(model, { board_color })` gives a board's palette; `BoardDisplay`, `StaticBoardDisplay`, `BoardTeaser` (and the wrappers that pass props through) take it as `tileColors`; `DisplayPreview` always passes the model's. The editor's tile swatches follow it too: `ColorPickerContent` and `TemplateEditorToolbar`'s draw-mode swatches take `tileColors` and are drawn and named as the board shows them, while each still inserts its own token. The built-in Vestaboard models and the FiestaPanel split-flap fixture declare the white board's swap of white (69) and black (70), so previews look the same. `tileColor` and `shownColorName` are new helpers; `resolveColorCode` is deprecated, and passing only `boardType="white"` keeps the old swap for now.

  **Migration:** `DisplayPreview` now always passes the model's palette, so a split-flap model document that offers a white housing but declares no `tileColors` draws white and black as named on a white board (it used to get the Vestaboard swap). Re-vendor `device-models.json` / `plugin-models.json` together with this bump, and a plugin whose hardware swaps should declare it in `appearance.tileColors`. The kit's `TemplateEditor` takes `tileColors` too and pushes it to its colour-tile node views and toolbar.
