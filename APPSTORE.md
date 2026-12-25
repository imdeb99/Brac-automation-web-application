# APPSTORE.md

Purpose: distribution, privacy, and store-readiness status.

> **This project is a web application, not an iOS app.** No `Info.plist`, entitlements, bundle ID, Xcode project, App Store metadata, IAP, or store submission exists. iOS-specific items are marked `TODO:` / N/A rather than invented.

## Distribution status

- Delivery model: self-hosted Node.js server + browser UI.
- Installable app: no (no PWA manifest or service worker found).
- App Store / TestFlight: N/A.
- Bundle ID: `TODO:` (not applicable unless a native wrapper is created).
- Apple Developer team/signing: N/A.

## Permissions and capabilities

- iOS usage descriptions: none (no `Info.plist`).
- Browser permission prompts: none found for camera, microphone, geolocation, notifications, Bluetooth, or filesystem.
- Push notifications: none.
- In-app purchases / subscriptions: none.
- Background modes / entitlements: none.
- File access: users upload/paste text and download PDFs through normal browser download.
- Network access: outbound HTTPS to `docs.google.com` for sheet export; local Chromium for PDF rendering.

## In-app purchases and subscriptions

- None. No StoreKit, billing, pricing, paywall, or subscription code exists.
- `TODO:` Confirm the commercial model with the product owner (internal tool vs. chargeable service).

## Privacy and data collection

Data stored in `data/app.db` and `data/pdfs/`:

- **Account data:** username, bcrypt password hash, role (`admin`/`user`), creation timestamp.
- **Schedule data:** title, month, officer, branch, area, region, paper size, rows per page.
- **Member data:** name, member number, previous payment date, kisti number, scheduled date, amount, actual date, actual amount, savings, comment, red flags.
- **Google Sheet references:** spreadsheet ID, tab name, column mapping, parsed header values.
- **Generated documents:** PDF files grouped by `YYYY-MM`, with a history row (tab name, path, timestamp).
- **Session cookie:** `sid`, httpOnly, sameSite=lax, path `/`, `Secure` over HTTPS; the server stores only its hash.
- **Logs:** Fastify request logs include method, URL, hostname, IP, and timing. No request bodies are logged by default.

Not present:

- No analytics, advertising, crash-reporting, or tracking SDK.
- No email, phone, or address collection.
- No payment data.
- No public sign-up, consent banner, or cookie preference center.

Third parties:

- Google (`docs.google.com`) receives the spreadsheet export request.
- Chromium runs locally; no external PDF conversion service.
- No cloud storage or CDN integration in code.

Retention and deletion:

- No automatic retention or purge job. Data remains until manually deleted.
- Schedules are soft-deleted (`deleted_at`) and can be restored; rows remain in SQLite.
- Deleting a user does not delete that user's schedules (owner is stored as a username string).
- `TODO:` Define retention periods and a data-deletion procedure.

Data residency and hosting:

- `TODO:` Document hosting region, operator, and whether member data may leave Bangladesh.
- `TODO:` Document TLS termination, backup encryption, and access control for `data/`.

## Age rating

- N/A for a web app.
- If packaged for the App Store, expected rating is 4+ (no user-generated public content, no gambling, no mature content). `TODO:` Confirm.

## Support and legal URLs

- Support URL: `TODO:`
- Privacy policy URL: `TODO:`
- Terms of use URL: `TODO:`
- Contact email: `TODO:`

## App Store review notes

- N/A (no native submission).
- If a wrapper is built: reviewer needs test credentials, a sample Google Sheet shared as Viewer, and an explanation of the Bengali financial form.

## ASO (App Store Optimization)

- N/A for web.
- If a store listing is created: `TODO:` app name, subtitle, keywords, screenshots, and description in Bengali/English.

## Security/privacy gaps to resolve before external exposure

- Default admin is seeded automatically; force a password change.
- Sessions are in memory and do not expire on a timer; restart logs everyone out.
- `sid` cookie lacks `Secure`; production must sit behind HTTPS.
- No password reset, MFA, or audit log.
- No rate limit on API routes beyond login attempts.
- `TODO:` Add a privacy notice for staff whose member data is processed.
