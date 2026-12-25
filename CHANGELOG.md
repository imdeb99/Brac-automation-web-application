# CHANGELOG.md

Purpose: user-visible changes, grouped by version.

> Format: Keep a Changelog. This repository has **no commits or tags**, so version history is reconstructed from the code snapshot on 2026-12-07, not from git.

## [Unreleased]

### Redesigned (2026-12-25)

- New look for every screen, on desktop and phone: clearer navigation, one main action per page, readable contrast, proper empty, error, and loading states.
- Editor: shows about three times as many rows, headers and names stay visible, a row menu replaces the hover buttons, and undo, redo, and red mark are buttons (also on phones).
- Deleting a row or schedule can be undone. Moving, deleting, and importing rows no longer reload the page.
- Schedules can be searched, copied, and deleted from the list.
- Preview shows every page, waits for unsaved edits, and opens in its own tab.
- Column matching shows an example value under each choice, and problems are listed in Bengali with the sheet's own row number.
- Dates and times are in Bengali and in Bangladesh time.
- No navigation is shown after logout, and the Back button no longer brings back a signed-in page.

### Fixed in the redesign (2026-12-25)

- PDFs embed the real Noto Sans Bengali font; before, they used whatever font the computer had. Dates are no longer cut off.
- Rows per page is limited to 36. Above that, rows ran into the signatures or were missing from the PDF.
- The "Letter" paper choice was removed: it never had any effect.
- Sheet totals no longer count the sheet's own "মোট" line, and amounts in Bengali digits are included.
- Fixing a duplicate member number also clears the mark on the other row.

### Security (2026-12-25)

- `/files/*` serves only PDFs listed in history; before, any signed-in user could download `app.db` or other server files.
- Closed a script-injection hole on the login page and in every input value.
- Login limits can no longer be bypassed with a forged `X-Forwarded-For` header.
- Sessions are stored hashed in SQLite, expire, survive restarts, and end when the user is deleted.
- Each user sees and downloads only their own PDFs; older PDFs without a recorded owner are visible to admins only.
- Users can change their password (`/account/password`); the default admin password triggers a prompt; new passwords need 8+ characters.
- Security headers, generic error pages, download size/time limits, and Fastify 5.

### Fixed (2026-12-25)

- Pasting removed every "s" from names, dropped rows beyond the last one, split "1,500" into two cells, and ignored single values.
- The PDF button hung after any edit, and Enter on the last row did not add a row.
- A rejected save was retried thousands of times; now it is reported once, and network failures retry with backoff.
- Marking a second cell red cleared the first; editing a red cell hid its color.
- Undo/redo, the back button, import-append position, insert above/below position, and valid-number highlighting.
- Sheet flow: clicking a tab name selects it, "Preview" shows the preview, and a wrong password shows a message instead of a blank page.
- Page counts in the sheet flow match the PDF.

### Changed (2026-12-25)

- Pages are about 24 KB instead of 660 KB (fonts and logo are cached files).
- Removed unused Google Sheets API code, `/dev/sample`, and unused dependencies.
- New Dockerfile and compose file: data is now actually written to the `/data` volume.

### Added

- Direct-entry workflow for users who do not use Google Sheets: `/schedules` lists saved schedules and creates new ones; `/schedules/:id` supports daily row entry and PDF download.
- Every printed column is now stored and editable: scheduled date, actual date, actual amount, savings, and comment.
- Editor "PDF" button downloads the saved schedule as an A4 PDF at any time.
- "সারি যোগ" and row insert actions add rows without reloading the page.
- AI-readable documentation set: `CLAUDE.md`, `MEMORY.md`, `TODO.md`, `PRD.md`, `ARCHITECTURE.md`, `DESIGN.md`, `DECISIONS.md`, `LESSONS.md`, `APPSTORE.md`, `RELEASE.md`, `CHANGELOG.md`, and the merged `README.md` — 2026-12-07.

### Changed

- `rows_per_page` is now honored by PDF pagination (10–50, default 30), matching the editor's page breaks.
- Paper size validation now accepts `A4` and `Letter`, matching the editor's options.
- `README.md` merged and corrected: removed stale `USERS_JSON` guidance and clarified the active Google XLSX flow.

### Fixed

- Inserting a row now returns the row that was actually created instead of the last row by position.
- Pasting/importing accepts the full 10-column layout while still supporting legacy 5-column rows.

## [1.0.0] - TODO (release date unknown)

> Initial baseline as found in `package.json`. No git tag or release note exists.

### Added

- Bengali login page, session auth, and admin/user roles.
- Admin user management at `/admin/users`.
- Google Sheet link scan, tab selection, header detection, metadata parsing, auto-mapping, and validation.
- A4 PDF generation with Noto Sans Bengali, BRAC logo, and calibrated print geometry.
- PDF history list and re-download at `/` and `/history`.
- Saved schedules with owner scoping, soft delete/restore, duplicate, and optimistic version locking.
- Spreadsheet-style editor with autosave, keyboard navigation, row actions, red-cell marking, paste/import, CSV export, and page-break preview.
- Paper size and rows-per-page settings in the editor.
- Dockerfile, docker-compose, and a `/data` volume for SQLite and PDFs.
- Vitest unit tests for the repository and helpers; Playwright editor tests.

### Changed

- Nothing recorded.

### Fixed

- Nothing recorded.

### Security

- Passwords are bcrypt-hashed; mutating JSON routes require `X-Requested-With: fetch`.
- Known gaps at the time: in-memory sessions, no `Secure` cookie flag, seeded default admin, no password reset.
