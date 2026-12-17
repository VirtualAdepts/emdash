---
"@emdash-cms/admin": patch
---

Record the SHA-256, byte length and served content type of local image selections in `meta.sha256`, `meta.byteSize` and `meta.contentType`. Picker selections, uploads, edited assets and dark variants retain their captions and metadata while the served bytes are checked. Reads have stall and overall deadlines and a 50 MiB ceiling. Replaced or removed selections, editor resets and unmounts cancel outstanding checks; late responses cannot replace a newer selection. Manual saving, autosaving and publishing wait for image checks across nested fields. An unreadable image leaves the previous selection unchanged and shows an error. These client measurements retain the fork's export contract; they do not constitute a server-signed media identity.
