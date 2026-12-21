---
"@fiestaboard/ui": minor
---

`TemplateEditorToolbar` labels take optional `insertFormulaAriaLabel` and `drawModeActiveAriaLabel`, so those two buttons' tooltips can add a shortcut ("Insert formula (⌘K)") while their accessible names stay plain, as Undo and Redo already do. Unset, one string serves both, as before.
