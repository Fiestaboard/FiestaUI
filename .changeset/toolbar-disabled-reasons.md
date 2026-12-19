---
"@fiestaboard/ui": minor
---

TemplateEditorToolbar takes optional `undoDisabledReason` / `redoDisabledReason` labels: with one, an unavailable Undo or Redo stays hoverable and focusable (`aria-disabled`) and its tooltip says why, e.g. "Nothing to undo". Without them nothing changes.
