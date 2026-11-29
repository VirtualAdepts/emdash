---
"@emdash-cms/admin": patch
---

Records the SHA-256, byte length and served content type of a local image in the saved image field value (`meta.sha256`, `meta.byteSize`, `meta.contentType`) when it is selected in the image picker. The values are measured from the bytes the media endpoint serves, so anything consuming the field can pin the exact image a post references. If the image cannot be read, the selection is not applied and an error is shown.
