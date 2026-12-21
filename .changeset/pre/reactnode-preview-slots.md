---
"@fiestaboard/ui": minor
---

`EditorPreview`'s `title` and `PreviewStatus`'s `message` accept a React node, not only a string. `DisplayPreview`'s `size` takes a number, an LED matrix's pitch in CSS px as `LedMatrixDisplay` does; a split-flap board given a number now draws at its default size instead of with unsized tiles.
