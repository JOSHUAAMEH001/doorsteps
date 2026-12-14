# DOORS bug & testing register

Kept up to date after every task (rule 9 of `docs/QA-RULES.md`). Status words: Implemented · Tested · Tested with limits · Not tested · Open.

| Date | Bug | Root cause | Files / DB | Fix | Tests done | Status |
|---|---|---|---|---|---|---|
| 2026-12-12 | Chimezie (vendor) "account isn't linked to a store yet" | His store was created inactive; vendors could only read active stores, so the dashboard saw no store | DB policy `vendor reads own vendor` (`supabase/migrations/20261212_vendor_reads_own_vendor_row.sql`) | Vendor can read own store row | SQL test as his user: sees only own store. Photo/video upload policies checked by reading. | Tested with limits: not yet tried on his phone |
| 2026-12-13 | "Fill out this field" on Add item | Name (required) empty; message hidden behind the keyboard | none (user action) | Told him to fill Name | Screenshot only | Open: confirm full add-product + photo upload on a phone |
| 2026-12-13 | Small/iPhone screens: intro buttons pushed off-screen, no scrolling; splash forced `100vh` (taller than iPhone Safari's visible area) | Fixed-size illustration + `overflow-hidden` parent; inline `minHeight: 100vh` overrode `dvh` | `components/screens/onboarding-screen.tsx`, `components/screens/splash-screen.tsx` | Content region scrolls, illustration scales with `dvh`, safe-area padding, inline 100vh removed | Reproduced in Chromium emulation at 360x560 (buttons at y 562-610 of 560 before, 457-505 after); also 375x667 and 393x852. | Tested with limits: no real iPhone available |
| 2026-12-12 | Rider screen wording | n/a | `components/dashboard/rider-dashboard.tsx` (PR #93, merged) | "Delivery from X to Y", Available/Unavailable, rejected card | `tsc` only | Implemented, merged, not tested in a browser |
| 2026-12-13 | Store editor / product upload screen does not fit on iPhone (page zoomed and shifted, banner and buttons clipped) | iPhone Safari zooms the page when a text box font is under 16px; our inputs were 14px | `app/globals.css`, `components/dashboard/vendor-dashboard.tsx` (PR #95) | 16px text boxes on touch screens only; sheet gets overscroll-contain and safe-area padding | Computed font sizes in Chromium touch emulation (14 to 16px phone, 14px desktop); `tsc` | Tested with limits: no real iPhone, logged-in editor screens not rendered |

## Known gaps
- Other screens may still have the iPhone layout problem (the report named no screen). Not yet audited: auth, vendor/rider dashboards, checkout, bottom sheets.
- No automated end-to-end tests for any role flow yet.
- No real iPhone available; only browser emulation.
