# ARCHITECTURE.md

Purpose: how the system is built, where data lives, and where to change it safely.

## Runtime shape

- Single Node.js process: Fastify serves HTML pages, JSON APIs, static assets, and PDFs.
- No separate frontend build. HTML is template strings in TypeScript; CSS and browser JavaScript are static files in `assets/`, versioned by file time (`asset()` in `src/ui.ts`).
- SQLite is opened synchronously at startup (`src/db.ts`); tables and indexes are created if missing.
- Playwright launches one Chromium instance lazily and reuses it; at most two PDFs render at once.
- Google Sheets are read via the public XLSX export URL, not the Sheets API.

## Folder structure

```
.
├── src/
│   ├── server.ts            # all routes, page HTML, API (largest file)
│   ├── env.ts               # environment variables; loads .env before other modules
│   ├── auth/sessions.ts     # login sessions stored in SQLite (hashed tokens)
│   ├── db.ts                # SQLite open, schema, additive migrations, admin seed
│   ├── shell.ts             # page frame: head, header, navigation
│   ├── ui.ts                # icons, alerts, fields, Bengali numbers and dates, asset URLs
│   ├── history.ts           # generated-PDF list, scoped per user
│   ├── schedules/
│   │   ├── repo.ts          # schedule/row CRUD, limits, versioning, soft delete
│   │   ├── editorPage.ts    # editor HTML + JSON data block
│   │   └── render.ts        # DB rows -> PDF renderer Row/HeaderFields
│   ├── render/
│   │   ├── template.ts      # A4 page HTML builder + PDF document CSS
│   │   ├── preview.ts       # the same pages with a bar on top
│   │   └── fonts.ts         # embeds Noto Sans Bengali SemiCondensed as base64 @font-face
│   ├── pdf/generator.ts     # Playwright Chromium -> PDF Buffer, shutdown hook
│   ├── sheets/
│   │   ├── xlsxReader.ts    # public XLSX export, workbook cache, cell/style reading
│   │   └── fixedLayout.ts   # header-row detection + metadata parsing
│   ├── mapping/autoMap.ts   # alias-based column auto-mapping
│   ├── validation/validate.ts # mapping/row validation report
│   ├── utils/               # Bengali digits, amount parsing, HTML escaping
│   └── config/mapping.json  # column aliases (compiled into dist/)
├── assets/
│   ├── app.css, app.js      # design system, shared browser behavior (window.ui)
│   ├── editor.css, editor.js # schedule editor
│   ├── brac-logo.png, favicon.png
│   └── fonts/               # .woff2 for the UI, SemiCondensed .ttf for print
├── tests/
│   ├── unit/                # Vitest: repo, sessions, helpers
│   └── e2e/                 # Playwright: editor, auth, sheet flow (mocked Google)
├── scripts/                 # inspect/dump sheets, PDF geometry extractor
├── data/                    # runtime: app.db + pdfs/YYYY-MM/*.pdf (do not commit)
├── reference/               # geometry.json + layout.json measured from Printing Format.pdf
├── dist/                    # tsc output (do not edit)
├── Dockerfile
├── docker-compose.yml
└── package.json
```

## Data flow

### A. Google Sheet to PDF
1. `POST /scan` extracts a spreadsheet ID (`src/sheets/xlsxReader.ts:extractSpreadsheetId`).
2. `fetchXlsx` downloads `https://docs.google.com/spreadsheets/d/<id>/export?format=xlsx` (`src/sheets/xlsxReader.ts`).
3. ExcelJS loads the workbook; `loadWorkbook` caches up to 20 workbooks for 15 minutes.
4. `readWorksheet` reads values, font colors, fills, bold, rich-text runs, and red-cell flags.
5. `findHeaderRow` locates the row starting with "ক্রমিক"; `parseMetadata` extracts header fields.
6. `autoMap` proposes column indexes; the user can override them.
7. `validate` produces errors/warnings and counts; the mapping/header is saved in `mappings`.
8. `POST /generate` builds `Row` objects, calls `buildPages` + `renderDocument`, then `htmlToPdf`.
9. PDF is written to `data/pdfs/YYYY-MM/`; a `history` row is inserted; the PDF is returned.

### B. Saved schedule editor
1. `/schedules` lists the user's schedules and creates one via `POST /schedules/new`.
2. Opening an empty schedule persists a starter row so the first keystroke autosaves.
3. Browser loads `/schedules/:id`; the server sends the page frame and the rows as JSON; `assets/editor.js` draws the grid and page breaks.
4. Client JavaScript tracks `version`, `saveQueue`, `unsavedChanges`, and undo/redo stacks.
5. Edits call the JSON API with `X-Requested-With: fetch`; the server enforces owner scope.
6. Any schedule/row write updates `updated_at` and increments `schedules.version`.
7. A 409 response shows the conflict banner and asks the user to refresh.
8. Adding, moving, deleting, restoring, pasting and importing rows patch the DOM without reloading.
9. Preview waits for unsaved edits, opens in a new tab, shows every page, and uses `toRenderRows` + `scheduleToHeaderFields` + `buildPages`; the PDF button posts to `/api/schedules/:id/pdf`.

## Database schema (`data/app.db`)

### `users`
- `id` INTEGER PK, `username` TEXT UNIQUE, `passwordHash` TEXT, `role` TEXT default `user`, `created` TEXT.

### `sessions`
- `token_hash` TEXT PK (SHA-256 of the cookie), `user_id` FK -> `users(id)` ON DELETE CASCADE, `expires_at` INTEGER (ms).

### `schedules`
- `id` TEXT PK (UUID), `owner` TEXT (username), `title` TEXT, `month`, `officer`, `branch`, `area`, `region`.
- `paper` TEXT default `A4`, `rows_per_page` INTEGER default `30`, `source` TEXT default `manual`.
- `created_at`, `updated_at` TEXT ISO, `version` INTEGER default 1, `deleted_at` TEXT nullable.
- Indexes: `(owner, updated_at DESC)`, `(owner, deleted_at)`.

### `schedule_rows`
- `id` TEXT PK (UUID), `schedule_id` TEXT FK -> `schedules(id)` ON DELETE CASCADE.
- `position` INTEGER (dense, 1-based), `name`, `member_no`, `prev_date`, `kisti_no` TEXT.
- `scheduled_date`, `amount`, `actual_date`, `actual_amount`, `savings`, `comment` TEXT.
- `red` TEXT JSON object, `updated_at` TEXT.
- Indexes: `(schedule_id, position)`, `(schedule_id)`.
- Existing databases gain `scheduled_date`, `actual_date`, `actual_amount`, `savings`, and `comment` via `migrateScheduleRows()` in `src/db.ts`.

### `history`
- `id` INTEGER PK, `tab` TEXT, `file` TEXT (relative `YYYY-MM/name.pdf`), `created` TEXT, `owner` TEXT (username; NULL for PDFs made before 2026-12-25, which only admins see).

### `mappings`
- `sheetId` TEXT + `tab` TEXT composite PK, `mapping` TEXT JSON, `header` TEXT JSON.

## API and page routes

### Pages
| Method | Path | Notes |
|---|---|---|
| GET | `/login` | Login page; 429 when IP is blocked |
| POST | `/login` | bcrypt check, creates `sid` session |
| GET | `/logout` | Deletes session, clears cookie |
| GET | `/` | Sheet-link form + 5 recent PDFs |
| POST | `/scan` | Fetch workbook, list tabs |
| POST | `/process` | Build mapping/validation screen |
| POST | `/generate` | Build PDF, save to history, return file |
| GET | `/history` | The user's own last 50 PDFs |
| GET | `/files/*` | Serve a PDF from the user's own `history`; anything else is 404 |
| GET, POST | `/account/password` | Change own password; signs out other devices |
| GET | `/healthz` | Public health check |
| GET | `/schedules` | Saved schedule list; create dialog |
| POST | `/schedules/new` | Create a saved schedule, then redirect to the editor; 400 with the filled-in dialog when rejected |
| GET | `/schedules/:id` | Schedule editor |
| GET | `/admin/users` | Admin user list/create |
| POST | `/admin/users/create` | Admin only |
| POST | `/admin/users/delete` | Admin only; self-delete blocked |
| GET | `/admin/user`, `/admin/user/` | Redirect aliases |

### JSON API
| Method | Path | Notes |
|---|---|---|
| GET | `/api/schedules` | List current user's schedules |
| POST | `/api/schedules` | Create; max 200 per user |
| GET | `/api/schedules/:id` | Schedule + rows |
| PATCH | `/api/schedules/:id` | Meta update; requires `version` |
| DELETE | `/api/schedules/:id` | Soft delete |
| POST | `/api/schedules/:id/duplicate` | Copy with/without rows |
| POST | `/api/schedules/:id/restore` | Restore soft-deleted |
| POST | `/api/schedules/:id/rows` | Insert one row |
| POST | `/api/schedules/:id/rows/bulk` | Insert many; max 5,000 rows |
| PUT | `/api/schedules/:id/rows` | Replace all rows |
| PATCH | `/api/rows/:rowId` | Update fields/red flags |
| DELETE | `/api/rows/:rowId` | Delete + renumber |
| POST | `/api/rows/:rowId/move` | Move to position |
| GET | `/api/schedules/:id/preview` | All pages as HTML |
| POST | `/api/schedules/:id/pdf` | PDF download (editor PDF button) |

- All mutating `/api/*` routes require header `X-Requested-With: fetch`.
- Validation uses zod; errors return `{ message }` with Bengali text.
- A global `preHandler` redirects unauthenticated pages to `/login` and answers `/api/*` with 401; it skips `/login`, `/assets`, and `/healthz`.
- `onSend` adds CSP and other security headers. Unexpected errors are logged and shown as a generic Bengali message.

## State management

- **Server:** sessions live in SQLite; the workbook cache and `loginFailures` (5 per IP per 10 minutes) are per-process memory.
- **Client:** plain module-scoped variables in the editor script (`version`, `saveQueue`, `unsavedChanges`, `failedKeys`, `undoStack`, `redoStack`). Saves run one at a time; network/5xx errors retry with backoff, 4xx errors are reported and not retried.
- **Concurrency:** optimistic locking on `schedules.version`; rows share the parent schedule version.
- **No global client store** (no Redux/Zustand/React Query) and no service worker.

## Local storage

- SQLite: `data/app.db` (override `DATA_DIR`).
- Filesystem: `data/pdfs/YYYY-MM/*.pdf`.
- In-memory only: workbook cache, login attempts, save queues.
- No CoreData, SwiftData, UserDefaults, Keychain, localStorage, sessionStorage, or IndexedDB usage.

## Auth flow

1. `db.ts` creates the `users` table and seeds an admin if empty.
2. `POST /login` looks up the username, compares with `bcrypt.compare`.
3. On success, a 32-byte random token is set as the `sid` cookie (`httpOnly`, `sameSite=lax`, `Secure` over HTTPS); only its hash is stored in `sessions`.
4. `getSession` joins `sessions` to `users`, so deleting or demoting a user takes effect at once. Expiry slides while the session is used.
5. `requireAdmin` gates admin routes and returns a Bengali 403 page.
6. Repo functions scope every query by `owner`; ownership tests cover cross-user isolation.
7. Logout deletes the token and clears the cookie.

## Third-party SDKs and libraries

- **Fastify ecosystem:** HTTP routing, cookies, form bodies, static assets.
- **better-sqlite3:** synchronous SQLite access and transactions.
- **ExcelJS:** parses Google's XLSX export, including styles and rich text.
- **Playwright:** Chromium HTML-to-PDF rendering; browser is reused and closed on SIGINT/SIGTERM.
- **zod:** request validation schemas.
- **bcryptjs:** password hashing.
- **dotenv:** loads `.env` in `src/env.ts`.

## Key files to read first

- `src/server.ts` — routing, auth, page HTML, API behavior.
- `src/schedules/repo.ts` — all persistence rules and ownership checks.
- `src/db.ts` — schema, migrations, admin seed.
- `src/render/template.ts` — print layout and pagination.
- `assets/app.css`, `assets/app.js`, `src/shell.ts`, `src/ui.ts` — design system and navigation (see `DESIGN.md`).
- `assets/editor.js` — editor behavior: autosave queue, undo, paste, row menu.
- `reference/geometry.json` + `reference/layout.json` — print calibration data.
