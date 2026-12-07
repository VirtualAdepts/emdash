---
"@emdash-cms/plugin-atproto": patch
---

Fixes the plugin failing on every storage access: it read a `records` collection that its descriptor never declared, and now uses the declared `publications` collection. Content syncs, deletions, page metadata and the status views work again, and a failed sync no longer stops other plugins' `content:afterSave` hooks.
