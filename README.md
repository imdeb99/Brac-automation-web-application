# Brac Kisti Collection Schedule

Purpose: human setup guide for the BRAC Microfinance kisti schedule PDF web app.

A Node.js/TypeScript web app that reads Google Sheets (or manual rows) and prints Bengali, BRAC-formatted A4 kisti collection schedules as PDFs. It includes a login system, an admin user manager, a one-shot Google Sheet flow, and a saved schedule editor with autosave.

## Requirements

- Node.js 22 (audited on v22.23.1) and npm 10.
- Chromium for PDF generation: `npx playwright install chromium`.
- Write access to `DATA_DIR` (default `./data`).

## Setup

1. Install dependencies:

   ```bash
   npm ci
   npx playwright install chromium
   ```

2. Optional: copy `.env.example` to `.env` and adjust it (never commit `.env`).

3. Start the dev server:

   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000/login`.

5. On first run the app creates `data/app.db` with an `admin` account. In development its password is `admin`; the app asks you to change it right after login. Every user can change their own password by clicking their name in the menu (`/account/password`).

6. For Google Sheets: share the spreadsheet as **Anyone with the link → Viewer**. The active flow downloads Google's XLSX export, so no service account is required.

### Entering data without Google Sheets

Open **আমার সিডিউল** (`/schedules`) → **নতুন সিডিউল** → fill the title and header fields → **তৈরি করুন ও তথ্য লিখুন**.

- Add rows with **সারি যোগ** or by pressing Enter on the last cell.
- Every printed column is editable and autosaved: name, member no, previous date, kisti no, scheduled date, amount, actual date, actual amount, savings, comment.
- Use **PDF** at any time to download the current schedule.
- Paste from Google Sheets/Excel still works; a copied header row is skipped automatically.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | First production start | Password (8+ characters) of the `admin` account, created only when no users exist. |
| `TRUST_PROXY` | Behind a proxy | Proxy address(es): IP, CIDR, `loopback`, or `uniquelocal`. Enables `Secure` cookies and per-client login limits. Leave empty when users connect directly. |
| `NODE_ENV` | Yes in production | `production` refuses to seed a default admin password. Set by the Docker image. |
| `PORT` / `HOST` | No | Defaults `3000` / `0.0.0.0`. |
| `DATA_DIR` | No | SQLite and PDF directory; `./data`, or `/data` in Docker. |
| `SESSION_TTL_HOURS` | No | Login lifetime, renewed while in use; default `24`. |
| `LOG_LEVEL` | No | pino level, default `info`. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Watch-mode server via `tsx` on port 3000. |
| `npm run build` | TypeScript compile to `dist/`. |
| `npm start` | Run the compiled server. |
| `npm run typecheck` | TypeScript check without output. |
| `npm test` | Vitest unit suite; uses a temporary database. |
| `npm run test:e2e` | Playwright browser suite; starts its own server. |
| `npm run inspect -- <sheetId> [tab]` | Print sheet headers, colors, and first rows. |
| `npm run dump -- <url\|id\|file.xlsx> [tab]` | Dump cell types, merges, and hidden rows. |

### E2E tests

`npm run test:e2e` starts the app on port 3100 with a temporary database and a fake Google Sheets download, so it is safe to run while your own server is up on port 3000.

## Folder overview

```
src/server.ts        Fastify routes, page HTML, editor JS/CSS, JSON API
src/env.ts           Environment variables (loads .env)
src/db.ts            SQLite schema, migrations, admin seed
src/auth/            Login sessions
src/shell.ts         Page frame and navigation (styles: assets/app.css)
src/schedules/       Schedule repository and render mapping
src/render/          A4 HTML template and Bengali font embedding
src/pdf/             Playwright Chromium HTML-to-PDF
src/sheets/          XLSX download, reading, header/metadata parsing
src/mapping/         Column auto-mapping aliases
src/validation/      Mapping/row validation
assets/              Styles, browser scripts, logo, Noto Sans Bengali fonts
tests/               Vitest unit tests and Playwright e2e tests
data/                Runtime SQLite database and generated PDFs (do not commit)
reference/           Measured print geometry from the reference PDF
scripts/             Sheet inspection and print-geometry utilities
```

## Data and backup

- SQLite database: `data/app.db`.
- Generated PDFs: `data/pdfs/YYYY-MM/`.
- Back up the entire `/data` volume (database **and** PDFs), not just the database.
- There is no automatic backup or retention job.

## Docker

```bash
cp .env.example .env     # set ADMIN_PASSWORD
docker compose up -d --build
```

- The image installs the Chromium build matching the locked Playwright version and runs as the non-root `node` user.
- `app.db` and the PDFs live in the `pdfdata` volume mounted at `/data`.
- `/healthz` backs the container health check.
- Put an HTTPS reverse proxy in front and set `TRUST_PROXY` to its address.
- The image has not been built yet (Docker was unavailable on 2026-12-25); build it once before relying on it.

## Fonts and logo

- Fonts are included in `assets/fonts/` (Noto Sans Bengali, OFL licence): `.woff2` for the screens, SemiCondensed `.ttf` for PDFs. `scripts/build-webfonts.py` rebuilds the `.woff2` files.
- Place the BRAC logo at `assets/brac-logo.png`.
- Both are read at startup; missing files break page rendering and PDF generation.

## Documentation

- `CLAUDE.md` — AI session guide and hard constraints.
- `MEMORY.md` — current state and handoff.
- `TODO.md` — active and backlog work.
- `PRD.md` — product scope and flows.
- `ARCHITECTURE.md` — schema, routes, data flow, auth.
- `DESIGN.md` — tokens, components, print layout.
- `DECISIONS.md` / `LESSONS.md` — append-only decision and bug logs.
- `APPSTORE.md` / `RELEASE.md` — distribution status and deployment steps.
- `CHANGELOG.md` — version history (no release tags yet).

## Known gaps

- Source: https://github.com/imdeb99/Brac-automation-web-application
- An admin cannot reset another user's password (delete and recreate the account instead).
- No UI to delete a saved schedule (API only).
