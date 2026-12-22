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
| `../data.js` | CMS hooks: welcome e-mail, stage checks, "Unlocked" box, proof processing |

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
- Up to 240 photos and up to 20 videos + voice recordings/audio together per order. Artefacts and story documents
  are not counted. The team can change these in Heyday Settings: `FUNERAL_MAX_PHOTOS`, `FUNERAL_MAX_VIDEOS_AND_AUDIO`,
  `FUNERAL_AUDIO_COUNTS_IN_LIMIT` ("no" = the limit counts videos only). Missing or invalid = 240 / 20 / yes.
- Stories can be typed or uploaded as Word (.doc, .docx) or PDF (kind `story`, saved in `Stories/`).
- Fonts: the client's 9 fonts (`FONTS`). Optional; empty = Heyday chooses.
- Cover (22 Dec): drafts get the first photo as the cover (`defaultCover`) until staff pick another or untick it.
  Unticking on purpose saves `coverPhoto = NO_COVER`, so no photo is picked again.

Client rules (21–22 Dec 2026):
- Large files by link: staff paste share links (http/https only, max 50 per order) with an optional note in step 2
  (`FuneralLinks`). Shown as plain links, never embedded. Also in the order's `largeFileLinks` field, the team
  e-mail and "Order details.txt". An order can be submitted with only a link.
- Unlocking: the team ticks `FuneralOrders.unlocked`. The funeral home can then add/remove files, notes, stories and
  links (not the order details or preferences). The stage doesn't change. Checked on the server (`assertContentOpen`).
  - Each unlock sends e-mail 12 to the staff member on the order; unticking locks it again (logged in `stageLog`).
  - Content changes while unlocked update the CMS row, "Order details.txt" and "Notes.txt", and send e-mail 10 to
    the team once per portal visit (the portal sends a random visit ID).
  - Removing a file or story from an unlocked order moves its Dropbox copy to `Removed/` (drafts: deleted).
    The chosen cover photo can't be removed while unlocked.
  - Approved books can't be unlocked (the box is unticked again); approving an unlocked order locks it.
- Tracking: `trackingNumber` and `trackingLink` on the order (typed by the team). Shown on the order page and in
  e-mail 6. Fill them in before setting Completed / Dispatched; added later they only show on the order page.
