# RELEASE.md

Purpose: build, deploy, verify, and roll back the application.

> This is a web service. iOS signing, TestFlight, and bundle IDs do not apply. iOS-specific fields are marked N/A.

## App identity

- Name: `brac-kisti-collection-schedule` (package.json).
- Version: `1.0.0`.
- Runtime: Node.js 22 (Docker base is `node:22-bookworm-slim`).
- Bundle ID: N/A (web app). `TODO:` only if a native wrapper is created.
- Repository URL: https://github.com/imdeb99/Brac-automation-web-application (public), branch `main`.
- Git tags: none yet (history starts 2026-12-25).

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

- Never commit real values or `.env` files.
- With `NODE_ENV=production` and no users, the app will not start without `ADMIN_PASSWORD`.

## Signing

- Code signing: N/A (web app).
- TLS: not implemented in-process. Terminate HTTPS at a reverse proxy or platform load balancer. `TODO:` document the chosen proxy and certificate process.
- Container image signing: `TODO:` (none configured).

## Version numbering

- Single package version in `package.json` (`1.0.0`).
- No semantic-release, no tags, no build number, no changelog automation.
- Recommended: SemVer + a git tag per deploy (`v1.0.0`) + a `CHANGELOG.md` entry. Not yet established.

## Build

### Local
```bash
npm ci
npm run build          # tsc -p tsconfig.json -> dist/
npm start              # node dist/server.js
```

### Docker
```bash
docker compose up -d --build
```
- Two-stage build on `node:22-bookworm-slim`; the final image has production dependencies, `dist/`, `assets/`, and the matching Chromium.
- Runs as the `node` user with a `/healthz` health check. **Not yet built or run**: Docker was unavailable on 2026-12-25.
- Persist `/data` as a volume; it holds `app.db` and generated PDFs.

## Tests before release

```bash
npm run typecheck
npm test
npm run test:e2e     # own server on port 3100, temporary database
```
- Baseline on 2026-12-25: 26/26 unit and 20/20 e2e tests pass.
- Manual smoke: login, scan a shared sheet, map columns, download PDF, open editor, edit/autosave, reload, preview, CSV export.

## CI/CD

- No CI config found (`.github/`, Fastlane, Xcode Cloud, GitLab CI: none).
- No automated deploy, image registry, or migration step.
- `TODO:` Add a pipeline that runs `npm run typecheck`, `npm test`, `npm run test:e2e`, and a build; publish an image; deploy with a `/data` volume.

## TestFlight / store upload

- N/A. No iOS target or App Store Connect configuration exists.

## Release checklist

- [ ] Tag the release (`git tag v1.0.0 && git push --tags`).
- [ ] Confirm `npm ci` and `npm run build` succeed from a clean checkout.
- [ ] Run `npm run typecheck` and `npm test`; record results.
- [ ] Run `npm run test:e2e`, or explicitly note it was skipped.
- [ ] Set `ADMIN_PASSWORD` for a new installation, and `TRUST_PROXY` when a reverse proxy is used.
- [ ] Confirm the log has no "default password" warning, and create named users.
- [ ] Verify `assets/brac-logo.png` and the four Noto Sans Bengali files in `assets/fonts/` are present (`npm test` checks that they are real fonts).
- [ ] Verify Google Sheet export access with a real shared sheet.
- [ ] Back up the `/data` volume before deploying.
- [ ] Confirm the container can write `DATA_DIR` and launch Chromium.
- [ ] Verify HTTPS, cookie behavior, and login rate limiting through the proxy.
- [ ] Smoke-test PDF output against `Printing Format.pdf` geometry.
- [ ] Update `CHANGELOG.md` and `MEMORY.md`.

## Rollback

1. Stop the new container.
2. Restore the previous image/tag.
3. Restore the `/data` backup taken before deploy (SQLite schema changes are additive, but data is not automatically reversible).
4. Start the old container and verify login plus PDF download.
5. Sessions are stored in `app.db`, so restarts keep users signed in; versions before 2026-12-25 ignore them.

## Backup and restore

- Back up the entire `DATA_DIR` (`app.db` + `pdfs/`), not just the database.
- No automated backup job exists; schedule one externally.
- SQLite should be copied with the app stopped or via a consistent SQLite backup mechanism.
- Restore by placing the backup back into the volume before starting the app.
- `TODO:` Document retention, off-site storage, and restore testing.

## Post-release verification

- `GET /login` returns 200 and renders Bengali text and the logo.
- Login succeeds and `/` renders the sheet form.
- A generated PDF opens and matches A4 geometry.
- `/history` lists the new PDF and the file downloads.
- Editor autosave status reaches "সংরক্ষিত হয়েছে" and survives a reload.
- `/admin/users` is reachable only as admin.
