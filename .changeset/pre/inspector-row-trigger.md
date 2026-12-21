---
"@fiestaboard/ui": patch
---

InspectorRow works as a menu or popover trigger child: an injected `onClick` runs before `onPress` (now optional), so Enter and Space open the menu too.
