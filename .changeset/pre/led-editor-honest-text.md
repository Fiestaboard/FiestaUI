---
"@fiestaboard/ui": minor
---

LED text editing is honest: typed spaces are plain spaces (old U+00A0 pages no longer show false warnings), the editor keeps the board's rows (with a "last row" note), a text color can wait for the next typed text and is drawn pressed, block colors get a pressed state, and `heart` on an LED face inserts `♥`. `ColorPickerContent` gains `activeTextColor`, `activeBlockColor` and `hasSelection` (with the `textColorHintSelection` / `textColorHintNext` labels), and the touch toolbar's Text color sheet shows them too.

Backspace after a row's last caret anchor (and Delete before a row's first) now removes one character instead of the row's whole text run.
