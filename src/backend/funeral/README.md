# Heyday Funeral Home Portal (backend)

Separate from the kids' portal (`backend/heyday/`). Shares only `HeydaySettings` and the Dropbox connection
(`backend/heyday/dropbox.js`). Files go under `Funeral Homes/` in the Dropbox app folder.

| File | What it does |
|---|---|
| `config.js` | Collections, stages, limits, settings keys, CMS field lists |
| `core.js` | Login checks, orders, uploads, notes, stories, proofs, stage rules, e-mails |
| `setup.js` | Creates the Funeral* collections (admin-only), stage rows and settings. Run from the "Funeral portal setup" card on the Heyday admin page |
| `jobs.js` | Hourly safety net (`jobs.config`): missed welcome e-mails, stage checks, proofs |
| `../funeral-portal.web.js` | Web methods used by `<funeral-portal>` |
| `../data.js` | CMS hooks: welcome e-mail, stage checks, proof processing |

Page: `Funeral Portal` (`/funeral-portal`), element `#funeralPortal`, tag `funeral-portal`,
controller `public/funeral/funeral-controller.js`.

How it works:
- Staff log in with a normal Wix login. Access = an active `FuneralStaff` row with the same e-mail, an active home
  and accepted sign-up terms. There is no e-mail confirmation check (the site's sign-up doesn't confirm e-mails).
- Every web method checks the order belongs to the caller's funeral home.
- `FuneralOrders.stage` is a reference to `FuneralStages` (fixed row IDs such as `in-production`), so the team
  picks it from a dropdown. The team may set Content Received, In Production and Completed / Dispatched
  (only after approval). Anything else is put back by the code.
- Adding a row in `FuneralProofs` (order + PDF) sends a proof: version number, Dropbox copy, Ready for Review, e-mail 3.
  Only PDF files are sent; any other file leaves the row as "Not sent: please upload a PDF file" until a PDF is put in.
- The code's own writes use `suppressHooks`, so hooks only react to the team's CMS edits.
- E-mail templates and IDs: `email-templates/funeral/README.md` (outside the repo).

Client rules (16 Dec 2026), all in `config.js`:
- One package, the "Remembrance Book", A5 or A4 (must be picked in step 1), 1–20 copies (`F_LIMITS.MAX_COPIES`).
  No prices in the portal; Heyday invoices separately.
- Up to 240 photos and up to 20 videos + voice recordings/audio together per order (`FILE_LIMITS`). Artefacts are not counted.
- Stories can be typed or uploaded as Word (.doc, .docx) or PDF (kind `story`, saved in `Stories/`).
- Fonts: the client's 9 fonts (`FONTS`). Optional; empty = Heyday chooses.
