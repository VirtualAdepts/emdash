---
"@emdash-cms/admin": patch
---

Records the SHA-256, byte length and served content type of a local image in the saved image field value (`meta.sha256`, `meta.byteSize`, `meta.contentType`) when it is selected in the image picker. The values are measured from the bytes the media endpoint serves, so anything consuming the field can pin the exact image a post references. The download is cancellable and bounded: it has stall and overall deadlines and uses the CMS upload size as its ceiling, and it is aborted when the selection is replaced or removed, or when the editor is reset or unmounted. Saving is held while a selection is being verified. If the image cannot be read, the selection is not applied and an error is shown.
