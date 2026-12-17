# CFWEB-28 image-field visual fixtures

Before: extracted ImageFieldRenderer source from released commit 9787470108ded8a82d9a10b15e5953044ea48c46. After: the targeted port. These are isolated synthetic image fields, not a connected CMS or the public marketing frontend. The before/after initial state uses the same content and viewport. Checking and failure states are new fork behavior, so they have no released-state equivalent.

The Vitest browser harness requested CSS viewports 1440×900 and 390×900. Its exported rasters are 1152×720 and 312×720 (0.8 of the requested CSS dimensions). The files have not been resized. screenshots.json records both sizes and the actual file hashes. Arabic locale exercises RTL geometry with English source fallback; it does not claim translated strings.

| Viewport and direction | Released initial                             | Ported initial                            | Checking                                       | Failed                                     |
| ---------------------- | -------------------------------------------- | ----------------------------------------- | ---------------------------------------------- | ------------------------------------------ |
| Desktop LTR            | ![Released desktop LTR](before-1440-ltr.png) | ![Ported desktop LTR](after-1440-ltr.png) | ![Checking desktop LTR](checking-1440-ltr.png) | ![Failed desktop LTR](failed-1440-ltr.png) |
| Mobile LTR             | ![Released mobile LTR](before-390-ltr.png)   | ![Ported mobile LTR](after-390-ltr.png)   | ![Checking mobile LTR](checking-390-ltr.png)   | ![Failed mobile LTR](failed-390-ltr.png)   |
| Desktop RTL            | ![Released desktop RTL](before-1440-rtl.png) | ![Ported desktop RTL](after-1440-rtl.png) | ![Checking desktop RTL](checking-1440-rtl.png) | ![Failed desktop RTL](failed-1440-rtl.png) |
| Mobile RTL             | ![Released mobile RTL](before-390-rtl.png)   | ![Ported mobile RTL](after-390-rtl.png)   | ![Checking mobile RTL](checking-390-rtl.png)   | ![Failed mobile RTL](failed-390-rtl.png)   |
