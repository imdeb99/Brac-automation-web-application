# MEMORY.md

Purpose: current state and handoff notes for the next session.

Last updated: 2026-12-25

## Current state

- `npm run typecheck`, `npm test` (29/29), and `npm run test:e2e` (27/27) pass.
- UI redesigned on 2026-12-25; the design system is described in `DESIGN.md`.
- Fastify 5 server on port 3000; SQLite at `data/app.db` on the evening of 2026-12-25: 2 users (`admin`, `apudeb`), 3 schedules, 10 history entries.
- Around 21:00 on 2026-12-25 the accounts `newuser`, `deb` and `user2` were deleted through the Users page while `admin` was signed in (not by an agent). They are still in `data/backup-2026-12-25-before-test-cleanup.db`. `user2`'s schedule remains, with no account that can open it.
- The 105 `admin` test schedules were deleted on request. Backup from just before: `data/backup-2026-12-25-before-test-cleanup.db` (delete it when no longer needed).
- Remaining schedules: two "January" ones (`apudeb`) and one empty "User2 Schedule" (`user2`).
- The app was in real use on 2026-12-25 (PDFs generated that evening).

## Last work done (2026-12-25)

- Redesign of every screen; CSS/JS moved from template literals to `assets/`; editor rebuilt as a full-window grid.
- Real fonts installed (the old files were saved 404 pages). PDFs now embed Noto Sans Bengali SemiCondensed instead of falling back to macOS's Kohinoor Bangla; page geometry is unchanged.
- The version from before the redesign is in the macOS Trash (`brac-before-redesign-2026-12-25`).
- Security: path traversal in `/files/*`, login-page XSS, login-limit bypass, session handling, password change page, headers.
- Editor: paste/import data loss, hanging PDF button, retry storm, red flags, undo/redo, row insertion.
- Rewrote `Dockerfile` and `docker-compose.yml`, added `.env.example`, `.gitignore`, `.dockerignore`, and test configs.
- Removed: cookie files, duplicate PDFs, logs, `data-smoke/`, debug tests, unused Sheets API code and dependencies. They were moved to the macOS Trash together with a copy of the previous source (`brac-cleanup-2026-12-25`).

## Known blockers / issues

- The Docker image has never been built (Docker is not installed on this machine).
- The `admin` account still had the default password.
- The 10 PDFs made before 2026-12-25 have no recorded owner, so only admins see them.
- `npm audit`: zod (memory use on oversized input; bodies are capped at 5 MB) and ExcelJS's unzipper/uuid (only Google's XLSX export is parsed). Fixes need major upgrades.
- Safari and Firefox have not been tested; the browser tests run in Chromium.
- The printed comment column is narrow (about 8 letters); longer comments are cut off in print. The editor warns about it.
- The code is on GitHub at https://github.com/imdeb99/Brac-automation-web-application (public repository, branch `main`). The notes there mention account names, so change the `admin` password before the app is reachable by others.

## Handoff notes

- High-risk files: `src/server.ts` (routes + page HTML), `assets/editor.js` (autosave, undo), `src/schedules/repo.ts`, `src/render/template.ts`.
- Before editing print output, compare against `Printing Format.pdf`, `reference/geometry.json`, and `reference/layout.json`.
- Do not delete `data/`; it holds real records and PDFs.
- Keep all new user-facing copy in Bengali. The letter "য়" exists in two Unicode forms in the source, so text searches can miss matches.
