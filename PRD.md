# PRD.md

Purpose: product scope, users, features, and flows inferred from the code.

## Product purpose

- Generate accurate monthly kisti (installment) collection schedules for BRAC Microfinance.
- Accept data from Google Sheets or manual entry, then produce Bengali A4 PDFs for field printing.
- Reduce manual reformatting and preserve the official printed layout.

## Target user

- **Branch/field staff:** create and edit schedules for an officer, branch, area, and region.
- **Admin:** manage user accounts and roles; the only role with access to `/admin/users`.
- **Language:** Bengali-first; all user-facing labels are Bengali.
- **Context:** desktop or mobile browser; print output is A4 portrait.

## Existing features

### Authentication and users
- Username/password login with bcrypt-verified hashes; server-side session cookie.
- Login rate limiting: 5 failures per IP per 10-minute window.
- Admin user creation and deletion; roles `admin` and `user`; self-deletion blocked.
- Default admin is seeded when the users table is empty (`src/db.ts`).

### Google Sheet import (legacy one-shot flow)
- Accept a Google Sheets URL or bare spreadsheet ID.
- Read the workbook through Google's public `.xlsx` export (share as "Anyone with the link: Viewer").
- List tabs with row counts; select one or many.
- Auto-detect the header row by the Bengali label "ক্রমিক".
- Parse month, officer, branch, area, and region from the sheet header block.
- Auto-map columns using Bengali/English aliases (`src/config/mapping.json`).
- Manual mapping correction and header editing.
- Validation: required mappings, numeric amount/kisti, duplicate member numbers, row/page counts, total amount, red cells.
- Persist mapping + header per spreadsheet/tab in SQLite.
- Preview every page in a new tab; download the full PDF.
- Record generated PDFs in `history`; list them on `/` and `/history`.

### Saved schedule editor
- `/schedules` lists saved schedules and creates a new one from a form (no Google Sheet required).
- Search, copy, and delete (with undo) schedules in the list.
- Create schedules through the dialog or `POST /api/schedules`; open at `/schedules/:id`.
- Editable columns (all printed fields): name, member no, previous date, kisti no, scheduled date, amount, actual date, actual amount, savings, comment.
- Autosave on blur, debounced title/meta edits, save queue with retry.
- Optimistic concurrency via a `version` column; 409 shows a reload banner.
- Keyboard navigation: Tab/Shift+Tab, Enter, arrows, Escape; Enter on the last row adds a row.
- Row actions: insert above/below, move up/down, delete with undo, without reloading.
- Red-text marking per cell, stored as JSON in `schedule_rows.red`.
- Paste/import from Google Sheets or CSV, append or replace.
- CSV export of current rows.
- Duplicate a schedule (with or without rows).
- Settings: rows per page (10-36). Paper is always A4.
- Summary cards: total rows, total amount, page count, red cells.
- Page breaks and padded rows in the editor; print CSS for browser printing.
- Preview saved schedule as HTML using `/api/schedules/:id/preview`.
- PDF download from the editor toolbar (`POST /api/schedules/:id/pdf`), available at any time.
- Direct daily entry: add a row from the toolbar or by pressing Enter on the last row, without reloading.

### History and admin
- `/history` lists the user's own last 50 generated PDFs with download links.
- `/admin/users` lists users, creates users, deletes users, and shows roles.

## User flows

### Flow A: Google Sheet to PDF (legacy)
1. `/login` → sign in.
2. `/` → paste Google Sheet link → `POST /scan`.
3. Tab selection screen → choose tabs → `POST /process`.
4. Column mapping + validation screen → adjust mapping/header → `POST /generate`.
5. Browser receives the PDF; entry is saved to `history`.
6. `/history` or `/` shows recent PDFs for re-download.

### Flow B: Saved schedule editor (no Google Sheet)
1. Open `/schedules` → create a schedule from the form.
2. Open `/schedules/:id`.
3. Fill month/officer/branch/area/region, then add and edit rows; every change autosaves.
4. Add rows daily with the toolbar button or Enter on the last row.
5. Use import/paste to bulk-add rows, CSV to export, duplicate to clone.
6. Preview the first page in a new tab, or click PDF to download the schedule.
7. Reload to verify persistence; conflicts show a refresh banner.

### Flow C: Admin
1. Sign in as an admin.
2. Top navigation shows "ব্যবহারকারী" → `/admin/users`.
3. Create a user with role `user` or `admin`; delete other users.

## Out of scope (verified absent)

- No native iOS or Android app.
- No organization-level sharing of saved schedules (each schedule belongs to one username).
- No write-back to Google Sheets; import is read-only.
- No offline data persistence; only online/offline toasts and an in-memory retry queue.
- No email, SMS, push, or notification delivery.
- No multi-organization/tenant model; isolation is per username owner.
- No granular permissions beyond `admin`/`user`.
- No billing, subscription, or payment handling.
- No localization toggle or language switcher; Bengali only.
- No dark mode.
- No audit log or per-record change history.
- No public sign-up or password reset flow.
- No automated backup or scheduled export.
