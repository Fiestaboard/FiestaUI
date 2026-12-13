---
"@fiestaboard/ui": patch
---

LED text editing is honest: typed spaces are plain spaces (old U+00A0 pages no longer show false warnings), the editor keeps the board's rows (with a "last row" note), a text colour can wait for the next typed text and is drawn pressed, block colours get a pressed state, and `heart` on an LED face inserts `♥`.

Backspace after a row's last caret anchor (and Delete before a row's first) now removes one character instead of the row's whole text run.
