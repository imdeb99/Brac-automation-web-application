import { join } from "path";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { DATA_DIR, HOST, PORT, SESSION_TTL_MS, TRUST_PROXY } from "./env.js";
import Fastify, { FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import formbody from "@fastify/formbody";
import staticPlugin from "@fastify/static";
import bcrypt from "bcryptjs";
import { z } from "zod";
import db from "./db.js";
import { createSession, destroySession, destroyUserSessions, findSession, renewSession, Session } from "./auth/sessions.js";
import { extractSpreadsheetId, loadWorkbook, readWorksheet, SheetError } from "./sheets/xlsxReader.js";
import { findHeaderRow, parseMetadata } from "./sheets/fixedLayout.js";
import { autoMap } from "./mapping/autoMap.js";
import { isTotalRow, SHEET_ROWS_PER_PAGE, validate } from "./validation/validate.js";
import { buildPages, MAX_ROWS_PER_PAGE, renderDocument, Row, HeaderFields } from "./render/template.js";
import { renderPreview } from "./render/preview.js";
import { toBengaliDigits } from "./utils/bengaliDigits.js";
import { escapeHtml } from "./utils/html.js";
import { closeBrowser, htmlToPdf } from "./pdf/generator.js";
import { shell } from "./shell.js";
import { alertBox, bnNumber, formatDate, formatDateTime, icon, passwordField, textField } from "./ui.js";
import {
  listSchedules, getSchedule, createSchedule, updateScheduleMeta,
  duplicateSchedule, softDeleteSchedule, restoreSchedule,
  addRow, updateRow, deleteRow, moveRow, bulkInsertRows, replaceAllRows,
  countSchedules, scheduleTotals
} from "./schedules/repo.js";
import { toRenderRows, scheduleToHeaderFields } from "./schedules/render.js";
import { editorPage } from "./schedules/editorPage.js";
import { addHistory, findHistoryFile, HistoryEntry, listHistory } from "./history.js";

const MIN_PASSWORD_LENGTH = 8;
const DEFAULT_ADMIN_PASSWORD = "admin"; // seeded by db.ts outside production

// Mapping persistence
function getSavedMapping(sheetId: string, tab: string): { mapping: Record<string, number | null>; header: HeaderFields } | null {
  const row = db.prepare("SELECT mapping, header FROM mappings WHERE sheetId = ? AND tab = ?").get(sheetId, tab) as any;
  if (!row) return null;
  try {
    return { mapping: JSON.parse(row.mapping), header: JSON.parse(row.header) };
  } catch {
    return null;
  }
}

function saveMapping(sheetId: string, tab: string, mapping: Record<string, number | null>, header: HeaderFields): void {
  db.prepare("INSERT OR REPLACE INTO mappings (sheetId, tab, mapping, header) VALUES (?, ?, ?, ?)")
    .run(sheetId, tab, JSON.stringify(mapping), JSON.stringify(header));
}

function colIndexToLetter(idx: number): string {
  let s = "";
  while (idx >= 0) {
    s = String.fromCharCode(65 + (idx % 26)) + s;
    idx = Math.floor(idx / 26) - 1;
  }
  return s;
}

interface User { id: number; username: string; passwordHash: string; role: string }

function getUser(username: string): User | undefined {
  return db.prepare("SELECT * FROM users WHERE username = ?").get(username) as User | undefined;
}

// Create new user
function createUser(username: string, password: string, role: string = "user"): { id: number; username: string; role: string } {
  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare("INSERT INTO users (username, passwordHash, role, created) VALUES (?, ?, ?, datetime('now'))").run(username, hash, role);
  return { id: result.lastInsertRowid as number, username, role };
}

function changePassword(id: number, password: string): void {
  db.prepare("UPDATE users SET passwordHash = ? WHERE id = ?").run(bcrypt.hashSync(password, 10), id);
}

// List users
function listUsers(): { id: number; username: string; role: string; created: string }[] {
  return db.prepare("SELECT id, username, role, created FROM users ORDER BY id").all() as any[];
}

// Delete user
function deleteUser(id: number): boolean {
  const result = db.prepare("DELETE FROM users WHERE id = ?").run(id);
  return result.changes > 0;
}

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || "info" },
  trustProxy: TRUST_PROXY,
  bodyLimit: 5 * 1024 * 1024, // a 5,000-row import is larger than Fastify's 1 MB default
});
await app.register(formbody);

// All scripts are files in assets/, so inline ones are blocked. Inline styles stay allowed for the printable pages.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

app.addHook("onSend", async (req, reply, payload) => {
  const ct = reply.getHeader("content-type");
  if (typeof ct === "string" && ct.startsWith("text/html") && !/charset/i.test(ct)) {
    reply.header("content-type", "text/html; charset=utf-8");
  }
  reply.header("content-security-policy", CSP);
  reply.header("x-content-type-options", "nosniff");
  reply.header("x-frame-options", "DENY");
  reply.header("referrer-policy", "same-origin");
  // Nothing private may reappear from the browser's cache after logout. Pages answering a POST are left out:
  // going back to them would ask to resend the form (assets/app.js checks the session on those).
  const page = req.method === "GET" && typeof ct === "string" && ct.startsWith("text/html");
  if (page || req.url.startsWith("/api/") || req.url.startsWith("/files/")) reply.header("cache-control", "no-store");
  return payload;
});

await app.register(cookie);
await app.register(staticPlugin, { root: join(process.cwd(), "assets"), prefix: "/assets/", maxAge: "7d" });

const HTML = "text/html; charset=utf-8";

const ERROR_TITLES: Record<number, string> = { 403: "প্রবেশের অনুমতি নেই", 404: "খুঁজে পাওয়া যায়নি" };

function sendErrorPage(req: any, reply: any, status: number, message: string) {
  const sess = getSession(req);
  const title = ERROR_TITLES[status] ?? "সমস্যা হয়েছে";
  const body = `<div class="empty">${icon("alert")}<h1>${title}</h1><p role="alert">${escapeHtml(message)}</p>
    <div class="actions">${sess ? '<a href="/schedules" class="btn">আমার সিডিউলে যান</a>' : '<a href="/login" class="btn">লগইন করুন</a>'}</div></div>`;
  // Signed-out visitors never see the header or navigation.
  return reply.code(status).type(HTML).send(sess
    ? shell(title, body, { user: sess.user, role: sess.role })
    : shell(title, `<main id="main">${body}</main>`, { layout: "bare" }));
}

function isApi(req: any): boolean { return req.url.startsWith("/api/"); }

app.setErrorHandler((err: FastifyError | SheetError, req, reply) => {
  const status = err instanceof SheetError ? 400 : "statusCode" in err && err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
  if (status >= 500) req.log.error(err);
  const message = err instanceof SheetError ? err.message
    : status === 413 ? "ডেটা অনেক বড়। ছোট অংশে ভাগ করে আবার চেষ্টা করুন।"
    : status >= 500 ? "সার্ভারে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।"
    : "অনুরোধটি সঠিক নয়।";
  return isApi(req) ? reply.code(status).send({ message }) : sendErrorPage(req, reply, status, message);
});

app.setNotFoundHandler((req, reply) =>
  isApi(req) ? reply.code(404).send({ message: "পাওয়া যায়নি" }) : sendErrorPage(req, reply, 404, "পেজটি পাওয়া যায়নি।"));

function getSession(req: any): Session | null {
  return findSession(req.cookies?.sid);
}

function setSessionCookie(reply: any, token: string): void {
  // "auto" marks the cookie Secure whenever the request arrived over HTTPS (directly or via TRUST_PROXY).
  reply.setCookie("sid", token, { path: "/", httpOnly: true, sameSite: "lax", secure: "auto", maxAge: Math.floor(SESSION_TTL_MS / 1000) });
}

function requireAdmin(req: any, reply: any): boolean {
  if (getSession(req)?.role === "admin") return true;
  sendErrorPage(req, reply, 403, "এই পেজটি শুধু অ্যাডমিনের জন্য।");
  return false;
}

// Failed-login limiter, per client IP. req.ip honours X-Forwarded-For only when TRUST_PROXY is set.
const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const loginFailures = new Map<string, { count: number; reset: number }>();

function isLoginBlocked(ip: string): boolean {
  const rec = loginFailures.get(ip);
  if (rec && Date.now() > rec.reset) loginFailures.delete(ip);
  return (loginFailures.get(ip)?.count ?? 0) >= MAX_LOGIN_FAILURES;
}

function recordLoginFailure(ip: string): void {
  const now = Date.now();
  for (const [key, rec] of loginFailures) if (now > rec.reset) loginFailures.delete(key);
  const rec = loginFailures.get(ip) ?? { count: 0, reset: now + LOGIN_WINDOW_MS };
  rec.count++;
  loginFailures.set(ip, rec);
}

// Liveness probe for Docker / the reverse proxy; also proves the database answers.
app.get("/healthz", async () => {
  db.prepare("SELECT 1").get();
  return { status: "ok" };
});

// Decoration for the login page: a message, a preview of the printed form with made-up rows, and three features.
const LOGIN_ART = (() => {
  const rows = Array.from({ length: 6 }, (_, i) => {
    const name = ["রহিমা বেগম", "আব্দুল করিম", "সালমা খাতুন", "শাহিনুর রহমান", "হাসিনা আক্তার", "মমতাজ বেগম", "রফিকুল ইসলাম"][i % 7];
    const amount = bnNumber(1500 + ((i * 7) % 9) * 250);
    return `<tr><td class="c">${bnNumber(i + 1)}</td><td>${name}</td><td class="c">${toBengaliDigits(1204 + i * 3)}</td><td class="r">${amount}</td><td class="r">${i < 4 ? amount : ""}</td></tr>`;
  }).join("");
  const feature = (name: Parameters<typeof icon>[0], text: string) => `<li><span>${icon(name, 18)}</span>${text}</li>`;
  return `<div class="art-inner">
    <div class="art-copy">
      <h2>মাঠের কিস্তির হিসাব,<br />ছাপার জন্য তৈরি।</h2>
      <p>গুগল শিট বা নিজের লেখা তালিকা থেকে এক ক্লিকে অফিসের ফর্মে সাজানো PDF।</p>
    </div>
    <div class="art-stage">
      <div class="paper">
        <div class="paper-head"><img class="logo" src="/assets/brac-logo.png" alt="" width="66" height="22" /><div><strong>মাইক্রোফাইন্যান্স কর্মসূচি</strong>প্রগতি<strong>কিস্তি আদায়ের সিডিউল</strong></div></div>
        <div class="paper-meta"><span>শাখাঃ মিরপুর</span><span>এলাকাঃ ঢাকা উত্তর</span><span>মাসঃ জানুয়ারি</span></div>
        <table><colgroup><col style="width:11%"><col style="width:35%"><col style="width:18%"><col style="width:18%"><col style="width:18%"></colgroup>
        <thead><tr><th>ক্রমিক</th><th>উদ্যোক্তার নাম</th><th>সদস্য নং</th><th>পরিমাণ</th><th>আদায়</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="paper-foot">মোট আদায়: ${bnNumber(9500)} টাকা</div>
      </div>
      <div class="art-badge"><span>${icon("check", 18)}</span><div><strong>PDF তৈরি হয়েছে</strong>২ পৃষ্ঠা · A4</div></div>
    </div>
    <ul class="art-features">
      ${feature("sheet", "গুগল শিট থেকে সরাসরি")}${feature("check", "লেখার সাথে সাথে সংরক্ষণ")}${feature("pdf", "A4 মাপে হুবহু ছাপা")}
    </ul>
  </div>`;
})();

app.get("/login", async (req, reply) => {
  const sess = getSession(req);
  if (sess) return reply.redirect("/");
  const blocked = isLoginBlocked(req.ip);
  const err = (req.query as any)?.err;
  const username = (req.query as any)?.u || "";
  const msg = blocked ? "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" : (err ? "ইউজারনেম বা পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।" : "");
  const code = blocked ? 429 : (err ? 401 : 200);
  const body = `
    <main class="login" id="main">
      <div class="login-form">
        <img class="logo" src="/assets/brac-logo.png" alt="ব্র্যাক" width="120" height="40" />
        <h1>কিস্তি আদায়ের সিডিউল</h1>
        <p>সিডিউল লিখুন, মিলিয়ে নিন, A4 কাগজে ছাপুন।</p>
        ${msg ? alertBox("error", msg) : ""}
        <form method="POST" action="/login" class="stack">
          <div class="field"><label for="username">ইউজারনেম</label><input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required ${username ? "" : "autofocus"} value="${escapeHtml(username)}" /></div>
          ${passwordField("পাসওয়ার্ড", "password", `autocomplete="current-password"${username ? " autofocus" : ""}`)}
          <button class="btn btn-block" type="submit">লগইন করুন</button>
        </form>
      </div>
      <div class="login-art" aria-hidden="true">${LOGIN_ART}</div>
    </main>`;
  reply.code(code).type(HTML).send(shell("লগইন", body, { layout: "bare" }));
});

app.post("/login", async (req, reply) => {
  const body = req.body as any;
  const username = String(body?.username || "");
  const password = String(body?.password || "");
  if (isLoginBlocked(req.ip)) return reply.redirect("/login", 303);
  const user = getUser(username);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    recordLoginFailure(req.ip);
    return reply.redirect(`/login?err=1&u=${encodeURIComponent(username)}`, 303);
  }
  loginFailures.delete(req.ip);
  setSessionCookie(reply, createSession(user.id));
  return reply.redirect(password === DEFAULT_ADMIN_PASSWORD ? "/account/password?default=1" : "/", 303);
});

app.get("/logout", async (req, reply) => {
  const token = req.cookies?.sid;
  if (token) destroySession(token);
  return reply.clearCookie("sid", { path: "/" }).redirect("/login");
});

// Auth guard: everything except the login page, static assets and the health check.
app.addHook("preHandler", async (req, reply) => {
  const path = req.url.split("?")[0];
  if (path === "/login" || path === "/healthz" || path.startsWith("/assets/")) return;
  const sess = getSession(req);
  if (!sess) {
    if (isApi(req)) return reply.code(401).send({ message: "লগইনের মেয়াদ শেষ। আবার লগইন করুন।" });
    return reply.redirect("/login");
  }
  // Sliding expiry, so nobody is logged out in the middle of a working day.
  if (sess.expiresAt - Date.now() < SESSION_TTL_MS / 2) {
    const token = req.cookies.sid!;
    renewSession(token);
    setSessionCookie(reply, token);
  }
});

const PASSWORD_ERRORS: Record<string, string> = {
  current: "বর্তমান পাসওয়ার্ড ভুল হয়েছে।",
  short: `নতুন পাসওয়ার্ড কমপক্ষে ${toBengaliDigits(MIN_PASSWORD_LENGTH)} অক্ষরের হতে হবে।`,
  match: "নতুন পাসওয়ার্ড দুটি মেলেনি।",
};

app.get("/account/password", async (req, reply) => {
  const sess = getSession(req)!;
  const query = req.query as any;
  const err = PASSWORD_ERRORS[query?.err];
  const rule = `কমপক্ষে ${bnNumber(MIN_PASSWORD_LENGTH)} অক্ষর`;
  const body = `
    <div class="page-head"><div><h1>পাসওয়ার্ড পরিবর্তন</h1><p>পরিবর্তন করলে অন্য সব ডিভাইস থেকে আপনি লগআউট হয়ে যাবেন।</p></div></div>
    ${query?.default ? alertBox("warning", "আপনি ডিফল্ট পাসওয়ার্ড ব্যবহার করছেন। নিরাপত্তার জন্য এখনই পরিবর্তন করুন।") : ""}
    ${err ? alertBox("error", err) : ""}
    ${query?.done ? alertBox("success", "পাসওয়ার্ড পরিবর্তন হয়েছে।") : ""}
    <form method="POST" action="/account/password" class="card card-body stack">
      ${passwordField("বর্তমান পাসওয়ার্ড", "current", 'autocomplete="current-password"')}
      ${passwordField("নতুন পাসওয়ার্ড", "next", `minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"`, rule)}
      ${passwordField("নতুন পাসওয়ার্ড আবার লিখুন", "confirm", `minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"`)}
      <div class="actions"><button class="btn" type="submit">পাসওয়ার্ড পরিবর্তন করুন</button></div>
    </form>`;
  return reply.type(HTML).send(shell("পাসওয়ার্ড পরিবর্তন", body, { active: "/account/password", layout: "narrow", user: sess.user, role: sess.role }));
});

app.post("/account/password", async (req, reply) => {
  const sess = getSession(req)!;
  const body = req.body as any;
  const next = String(body?.next || "");
  const fail = (code: string) => reply.redirect(`/account/password?err=${code}`, 303);
  if (!(await bcrypt.compare(String(body?.current || ""), getUser(sess.user)!.passwordHash))) return fail("current");
  if (next.length < MIN_PASSWORD_LENGTH) return fail("short");
  if (next !== body?.confirm) return fail("match");
  changePassword(sess.userId, next);
  destroyUserSessions(sess.userId); // sign out every other device
  setSessionCookie(reply, createSession(sess.userId));
  return reply.redirect("/account/password?done=1", 303);
});

const SHEET_STEPS = ["লিংক দিন", "ট্যাব বাছুন", "কলাম মিলিয়ে PDF নিন"];

function steps(current: number): string {
  return `<ol class="steps">${SHEET_STEPS.map((label, i) =>
    `<li${i < current ? ' class="done"' : i === current ? ' aria-current="step"' : ""}><span class="step-num">${i < current ? icon("check", 16) : bnNumber(i + 1)}</span><span class="step-label">${label}</span></li>`).join("")}</ol>`;
}

function historyRows(entries: HistoryEntry[]): string {
  return entries.map(e => `<li class="list-row">
    <span class="file-icon">${icon("pdf")}</span>
    <div class="list-main"><span class="list-title">${escapeHtml(e.tab)}</span><span class="list-meta">${formatDateTime(e.created)}</span></div>
    <a class="btn btn-secondary" href="/files/${encodeURIComponent(e.file)}" aria-label="${escapeHtml(e.tab)} PDF ডাউনলোড">${icon("download")}PDF</a>
  </li>`).join("");
}

// Home: Google Sheet -> PDF
app.get("/", async (req, reply) => {
  const sess = getSession(req)!;
  const query = req.query as any;
  const recent = listHistory(sess, 5);
  const schedules = listSchedules(sess.user).slice(0, 3);
  const body = `
    <section class="card home-hero">
      <div class="hero-main">
        <h1>গুগল শিট থেকে PDF</h1>
        <p>শিটের লিংক দিন। তথ্য মিলিয়ে নিয়ে ছাপার উপযোগী A4 PDF ডাউনলোড করুন।</p>
        ${query?.err ? alertBox("error", escapeHtml(query.err)) : ""}
        <form method="POST" action="/scan" id="scanForm" class="field">
          <label for="sheetUrl">গুগল শিটের লিংক</label>
          <div class="hero-form">
            <div class="hero-input">${icon("sheet")}<input id="sheetUrl" name="sheetUrl" type="url" inputmode="url" required autofocus placeholder="https://docs.google.com/spreadsheets/d/…" value="${escapeHtml(query?.u || "")}" /></div>
            <button class="btn" type="submit">শিট খুলুন</button>
          </div>
        </form>
        ${steps(0)}
      </div>
      <aside class="hero-help" aria-labelledby="shareHelp">
        <h2 id="shareHelp">শিটটি আগে শেয়ার করে নিন</h2>
        <ol class="howto">
          <li><span class="step-num">১</span><span>গুগল শিটে <strong>Share</strong> বোতামে চাপুন</span></li>
          <li><span class="step-num">২</span><span><strong>Anyone with the link</strong> বাছুন, অনুমতি <strong>Viewer</strong> রাখুন</span></li>
          <li><span class="step-num">৩</span><span>সেটিংসে ডাউনলোড বন্ধ থাকলে চালু করুন</span></li>
        </ol>
      </aside>
    </section>
    <div class="home-grid">
      <section class="card" aria-labelledby="recentPdf">
        <div class="card-head"><h2 id="recentPdf">সাম্প্রতিক PDF</h2>${recent.length ? '<a href="/history">সব দেখুন</a>' : ""}</div>
        ${recent.length ? `<ul>${historyRows(recent)}</ul>` : `<div class="empty empty-compact">${icon("pdf")}<p>এখনো কোনো PDF তৈরি হয়নি। শিটের লিংক দিয়ে প্রথম PDF নিলে এখানে দেখা যাবে।</p></div>`}
      </section>
      <section class="card home-manual" aria-labelledby="manualHead">
        <div class="card-body">
          <span class="feature-icon">${icon("list")}</span>
          <h2 id="manualHead">শিট ছাড়াই লিখতে চান?</h2>
          <p>নিজের সিডিউল এখানেই লিখে রাখুন। লেখার সাথে সাথে সংরক্ষণ হয়, যেকোনো সময় PDF নিতে পারবেন।</p>
          ${schedules.length ? `<ul class="mini-list">${schedules.map(s => `<li><a href="/schedules/${encodeURIComponent(s.id)}"><span>${escapeHtml(s.title)}</span><span class="muted">${formatDate(s.updated_at)}</span></a></li>`).join("")}</ul>` : ""}
          <a class="btn btn-secondary btn-block" href="/schedules">${schedules.length ? "সব সিডিউল দেখুন" : `${icon("plus")}প্রথম সিডিউল তৈরি করুন`}</a>
        </div>
      </section>
    </div>`;
  return reply.type(HTML).send(shell("গুগল শিট থেকে PDF", body, { active: "/", user: sess.user, role: sess.role }));
});

// Scan
app.post("/scan", async (req, reply) => {
  const body = req.body as any;
  const sess = getSession(req)!;
  try {
    const id = extractSpreadsheetId(body?.sheetUrl || "");
    const wb = await loadWorkbook(id, true);
    const tabs = wb.worksheets.map((ws: any) => `
      <label class="pick"><input type="checkbox" name="tabs" value="${escapeHtml(ws.name)}" />
        <span class="pick-main">${escapeHtml(ws.name)}</span><span class="muted">${bnNumber(ws.rowCount || ws.actualRowCount || 0)} সারি</span></label>`);
    const html = `
      <div class="page-head"><div><h1>কোন ট্যাবগুলোর PDF চান?</h1><p>সাধারণত প্রতিটি ট্যাবে একজন কর্মীর সিডিউল থাকে। একাধিক ট্যাব বাছতে পারেন।</p></div></div>
      ${steps(1)}
      <form action="/process" method="POST" id="processForm">
        <input type="hidden" name="sheetId" value="${id}" />
        <div id="tabError" hidden>${alertBox("error", "কমপক্ষে একটি ট্যাব বাছুন।")}</div>
        <div class="card">
          <div class="card-head"><label class="check"><input type="checkbox" id="selectAll" /><span>সব ট্যাব</span></label><span class="muted" id="tabCount" role="status"></span></div>
          ${tabs.join("").replace('class="pick"', 'class="pick" style="border-top:0"')}
          <div class="form-foot"><a href="/" class="btn btn-secondary">অন্য শিট দিন</a><button class="btn" type="submit">কলাম মিলান</button></div>
        </div>
      </form>`;
    return reply.type(HTML).send(shell("ট্যাব বাছুন", html, { active: "/", user: sess.user, role: sess.role }));
  } catch (e: any) {
    if (!(e instanceof SheetError)) req.log.error(e);
    const msg = e instanceof SheetError ? e.message : "শিটটি পড়া যায়নি। একটু পরে আবার চেষ্টা করুন।";
    return reply.redirect(`/?err=${encodeURIComponent(msg)}&u=${encodeURIComponent(body?.sheetUrl || "")}`);
  }
});

const SHEET_FIELDS = [
  { key: "serial", label: "ক্রমিক নং", required: false },
  { key: "name", label: "উদ্যোক্তার নাম", required: true },
  { key: "memberNo", label: "সদস্য নং", required: true },
  { key: "prevDate", label: "পূর্ববর্তী কিস্তির তারিখ", required: false },
  { key: "installmentNo", label: "কিস্তি নং", required: true },
  { key: "amount", label: "পরিমাণ", required: true },
  { key: "savings", label: "সঞ্চয়", required: false },
];

/** Long problem lists would bury the buttons, so only the first few are written out. */
function problemList(title: string, items: string[]): string {
  const MAX = 6;
  const more = items.length > MAX ? `<li>আরও ${bnNumber(items.length - MAX)}টি</li>` : "";
  return `<strong>${title}</strong><ul>${items.slice(0, MAX).map(m => `<li>${escapeHtml(m)}</li>`).join("")}${more}</ul>`;
}

// Process selected tabs -> mapping screen
app.post("/process", async (req, reply) => {
  const body = req.body as any;
  const id = extractSpreadsheetId(body?.sheetId || "");
  const tabs = Array.isArray(body.tabs) ? body.tabs : (body.tabs ? [body.tabs] : []);
  if (tabs.length === 0) return sendErrorPage(req, reply, 400, "কোনো ট্যাব বাছা হয়নি। আগের পেজে ফিরে কমপক্ষে একটি ট্যাব বাছুন।");
  const wb = await loadWorkbook(id);

  // One form per selected tab
  let html = `
    <div class="page-head"><div><h1>কলাম মিলিয়ে নিন</h1><p>শিটের কোন কলাম ফর্মের কোথায় বসবে, তা আমরা মিলিয়ে দিয়েছি। একবার দেখে নিন, ভুল থাকলে বদলে দিন।</p></div></div>
    ${steps(2)}`;

  for (let ti = 0; ti < tabs.length; ti++) {
    const tab = tabs[ti];
    const ws = wb.getWorksheet(tab);
    if (!ws) continue;
    const data = readWorksheet(ws);
    const strRows = data.rows.map(r => r.map(c => c.value));
    const H = findHeaderRow(strRows);
    const meta = H >= 0 ? parseMetadata(strRows, H) : { month: "", officer: "", branch: "", area: "", region: "" };
    
    // Load saved mapping/header or fall back to autoMap
    const saved = getSavedMapping(id, tab);
    let mapping: Record<string, number | null>;
    let headerFields: HeaderFields;
    
    if (saved) {
      mapping = saved.mapping;
      headerFields = saved.header;
    } else {
      // Use the actual header row (H), not row 0
      const actualHeaders = H >= 0 ? data.rows[H].map(c => c.value) : data.headers;
      mapping = autoMap(actualHeaders);
      headerFields = {
        month: toBengaliDigits(meta.month),
        officer: meta.officer,
        branch: meta.branch,
        area: meta.area,
        region: meta.region
      };
    }
    
    // Validation preview
    const dataStart = H >= 0 ? H + 2 : 0;
    const dataRows = data.rows.slice(dataStart);
    const redInfo = { count: data.redCellCount, rows: data.redRows, cols: data.redCols };
    const validation = validate(mapping, dataRows, redInfo, dataStart + 1);
    const columnNames = H >= 0 ? data.rows[H].map(c => c.value) : data.headers;
    // The first filled value of each column, so a wrong match is easy to spot.
    const samples = columnNames.map((_, i) => String(dataRows.find(row => String(row[i]?.value ?? "").trim())?.[i]?.value ?? ""));
    const problems = validation.errors.length + validation.warnings.length;
    const stat = (label: string, value: number) => `<div><dt>${label}</dt><dd>${bnNumber(value)}</dd></div>`;

    html += `
      <form action="/generate" method="POST" class="card sheet-form" data-samples="${escapeHtml(JSON.stringify(samples))}">
        <input type="hidden" name="sheetId" value="${id}" />
        <input type="hidden" name="tab" value="${escapeHtml(tab)}" />
        <details ${ti === 0 ? "open" : ""}>
          <summary><h2>${escapeHtml(tab)}</h2>
            ${problems ? `<span class="badge badge-error">${bnNumber(problems)}টি বিষয় দেখুন</span>` : `<span class="badge badge-success">${icon("check", 14)}সব ঠিক আছে</span>`}
            <span class="chevron">${icon("chevron")}</span></summary>
          <dl class="stats">${stat("সারি", validation.rowCount)}${stat("পৃষ্ঠা", validation.pageCount)}${stat("মোট টাকা", validation.sumAmount)}${stat("লাল ঘর", validation.redCellCount)}</dl>
          ${H < 0 ? alertBox("error", "শিরোনামের সারি (ক্রমিক নং, উদ্যোক্তার নাম…) পাওয়া যায়নি। কলামগুলো নিজে বেছে দিন।") : ""}
          ${validation.errors.length ? alertBox("error", problemList("এগুলো ঠিক না করলে PDF-এ ভুল বা ফাঁকা ঘর থাকবে", validation.errors)) : ""}
          ${validation.warnings.length ? alertBox("warning", problemList("এগুলো একবার দেখে নিন", validation.warnings)) : ""}
          <fieldset><legend>ফর্মের উপরের তথ্য</legend>
            <div class="form-grid">
              ${([["month", "মাসের নাম"], ["officer", "কর্মীর নাম"], ["branch", "শাখা"], ["area", "এলাকা"], ["region", "অঞ্চল"]] as const).map(([key, label]) =>
                `<label class="field"><span>${label}</span><input name="${key}" value="${escapeHtml(headerFields[key])}" /></label>`).join("")}
            </div>
          </fieldset>
          <fieldset><legend>কলাম<small>তারকা (*) দেওয়া কলামগুলো দরকারি।</small></legend>
            <div class="form-grid">
              ${SHEET_FIELDS.map(f => `<label class="field"><span>${f.label}${f.required ? " *" : ""}</span>
                <select name="map_${f.key}"${f.required ? " data-required" : ""}><option value="">ফাঁকা রাখুন</option>${columnNames.map((name, i) =>
                  `<option value="${i}"${mapping[f.key] === i ? " selected" : ""}>${escapeHtml(name || `কলাম ${colIndexToLetter(i)}`)}</option>`).join("")}</select>
                <span class="sample"></span></label>`).join("")}
            </div>
          </fieldset>
          <div class="form-foot">
            <button class="btn btn-secondary" type="submit" name="preview" value="1" formtarget="_blank">${icon("eye")}প্রিভিউ</button>
            <button class="btn" type="submit" name="download" value="1">${icon("download")}PDF ডাউনলোড</button>
          </div>
        </details>
      </form>`;
  }

  const sess = getSession(req)!;
  return reply.type(HTML).send(shell("কলাম মিলিয়ে নিন", html, { active: "/", user: sess.user, role: sess.role }));
});

app.post("/generate", async (req, reply) => {
  const body = req.body as any;
  const sheetId = extractSpreadsheetId(body?.sheetId || "");
  const tab = String(body?.tab || "");
  const wb = await loadWorkbook(sheetId);
  const ws = tab ? wb.getWorksheet(tab) : undefined;
  if (!ws) return sendErrorPage(req, reply, 404, "ট্যাবটি পাওয়া যায়নি।");
  const data = readWorksheet(ws);
  const strRows = data.rows.map(r => r.map(c => c.value));
  const H = findHeaderRow(strRows);
  const dataStart = H >= 0 ? H + 2 : 0;
  const dataRows = data.rows.slice(dataStart);

  // Build mapping from form fields (map_serial, map_name, etc.)
  const mapping: Record<string, number | null> = {};
  const fieldKeys = ["serial", "name", "memberNo", "prevDate", "installmentNo", "amount", "savings"];
  for (const k of fieldKeys) {
    const v = body[`map_${k}`];
    mapping[k] = (v === "" || v === undefined) ? null : Number(v);
  }

  const header: HeaderFields = {
    month: toBengaliDigits(body.month || ""),
    officer: body.officer || "",
    branch: body.branch || "",
    area: body.area || "",
    region: body.region || ""
  };

  // Save mapping and header for persistence
  saveMapping(sheetId, tab, mapping, header);

  const rows: Row[] = [];
  let serialCounter = 1;
  for (let idx = 0; idx < dataRows.length; idx++) {
    const r = dataRows[idx];
    const get = (key: string) => {
      const ci = mapping[key];
      return ci != null ? r[ci] || { value: "", textColor: { r: 0, g: 0, b: 0 }, bgColor: { r: 255, g: 255, b: 255 }, bold: false } 
        : { value: "", textColor: { r: 0, g: 0, b: 0 }, bgColor: { r: 255, g: 255, b: 255 }, bold: false };
    };
    const toMapped = (c: any) => ({ value: toBengaliDigits(c.value || ""), textColor: c.textColor, bgColor: c.bgColor, bold: c.bold, runs: c.runs });
    const nameVal = get("name").value;
    if (!nameVal.trim()) continue;
    if (isTotalRow(nameVal)) break;
    const serialVal = get("serial").value;
    const serial = serialVal && !isNaN(Number(serialVal)) ? Number(serialVal) : serialCounter;
    serialCounter = serial + 1;
    rows.push({
      serial,
      name: toMapped(get("name")),
      memberNo: toMapped(get("memberNo")),
      prevDate: toMapped(get("prevDate")),
      installmentNo: toMapped(get("installmentNo")),
      scheduledDate: toMapped(get("scheduledDate")),
      amount: toMapped(get("amount")),
      actualDate: toMapped(get("actualDate")),
      actualAmount: toMapped(get("actualAmount")),
      savings: toMapped(get("savings")),
      comment: toMapped(get("comment")),
      sheetRow: dataStart + idx + 1
    });
  }

  const pages = buildPages(rows, header, { colorMode: "sheet", rowsPerPage: SHEET_ROWS_PER_PAGE });
  
  if (body.preview) return reply.type(HTML).send(renderPreview(pages, { title: tab }));

  const html = renderDocument(pages);

  const pdf = await htmlToPdf(html);

  const monthDir = new Date().toISOString().slice(0, 7);
  const dir = `${DATA_DIR}/pdfs/${monthDir}`;
  mkdirSync(dir, { recursive: true });
  const fname = `${tab.replace(/[^a-z0-9]/gi, "_")}_${Date.now()}.pdf`;
  const fpath = `${dir}/${fname}`;
  writeFileSync(fpath, pdf);
  addHistory(getOwner(req), tab, `${monthDir}/${fname}`);

  reply.type("application/pdf")
    .header("Content-Disposition", `attachment; filename="${fname}"`)
    .header("X-PDF-Filename", fname)
    .send(pdf);
});

// Only files in the user's own history can be downloaded, so the URL can never point outside data/pdfs.
app.get("/files/*", async (req, reply) => {
  const entry = findHistoryFile(getSession(req)!, (req.params as any)["*"]);
  try {
    if (entry) return reply.type("application/pdf").send(readFileSync(join(DATA_DIR, "pdfs", entry.file)));
  } catch (err) {
    req.log.warn(err, "history file is missing on disk");
  }
  return sendErrorPage(req, reply, 404, "ফাইলটি পাওয়া যায়নি।");
});

app.get("/history", async (req, reply) => {
  const sess = getSession(req)!;
  const entries = listHistory(sess, 50);
  const body = `
    <div class="page-head"><div><h1>PDF ইতিহাস</h1><p>গুগল শিট থেকে আপনার তৈরি শেষ ${bnNumber(50)}টি PDF। শুধু আপনিই এগুলো দেখতে পান।</p></div></div>
    <div class="card">${entries.length ? `<ul>${historyRows(entries)}</ul>` : `<div class="empty">${icon("pdf")}<h2>এখনো কোনো PDF নেই</h2><p>গুগল শিট থেকে PDF তৈরি করলে তার কপি এখানে জমা থাকবে।</p>
      <div class="actions"><a href="/" class="btn">শিট থেকে PDF তৈরি করুন</a></div></div>`}</div>`;
  return reply.type(HTML).send(shell("PDF ইতিহাস", body, { active: "/history", user: sess.user, role: sess.role }));
});

// User management (admin only)
const USER_ERRORS: Record<string, string> = {
  missing: "ইউজারনেম ও পাসওয়ার্ড দুটোই দিতে হবে।",
  short: `পাসওয়ার্ড কমপক্ষে ${toBengaliDigits(MIN_PASSWORD_LENGTH)} অক্ষরের হতে হবে।`,
  exists: "এই ইউজারনেম আগে থেকেই আছে।",
  self: "নিজের অ্যাকাউন্ট মোছা যাবে না।",
  notfound: "ব্যবহারকারী পাওয়া যায়নি।",
  unknown: "ব্যবহারকারী তৈরি করা যায়নি।",
};

app.get("/admin/users", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const sess = getSession(req)!;
  const users = listUsers();
  const query = req.query as any;
  const err = USER_ERRORS[query?.err];
  const done = query?.created ? "ব্যবহারকারী তৈরি হয়েছে।" : query?.deleted ? "ব্যবহারকারী মুছে ফেলা হয়েছে।" : "";
  const rows = users.map(u => `<tr>
      <th scope="row"><strong>${escapeHtml(u.username)}</strong>${u.username === sess.user ? ' <span class="muted">(আপনি)</span>' : ""}</th>
      <td><span class="badge${u.role === "admin" ? " badge-primary" : ""}">${u.role === "admin" ? "অ্যাডমিন" : "ব্যবহারকারী"}</span></td>
      <td class="extra">${formatDate(u.created)}</td>
      <td>${u.username === sess.user ? "" : `<form action="/admin/users/delete" method="POST" data-confirm="${escapeHtml(u.username)}-এর অ্যাকাউন্ট মুছবেন?" data-confirm-body="এই ব্যবহারকারী সঙ্গে সঙ্গে লগআউট হবেন এবং আর ঢুকতে পারবেন না। এটি ফেরানো যাবে না।" data-confirm-label="অ্যাকাউন্ট মুছুন">
        <input type="hidden" name="id" value="${u.id}" /><button class="btn btn-quiet btn-icon" type="submit" aria-label="${escapeHtml(u.username)} মুছুন">${icon("trash")}</button></form>`}</td>
    </tr>`);
  const body = `
    <div class="page-head"><div><h1>ব্যবহারকারী</h1><p>কারা এই অ্যাপে ঢুকতে পারবেন তা এখান থেকে ঠিক করুন।</p></div></div>
    ${err ? alertBox("error", err) : ""}${done ? alertBox("success", done) : ""}
    <div class="split">
      <section class="card table-scroll"><table class="table">
        <thead><tr><th scope="col">ইউজারনেম</th><th scope="col">ভূমিকা</th><th scope="col" class="extra">তৈরি হয়েছে</th><th><span class="sr-only">কাজ</span></th></tr></thead>
        <tbody>${rows.join("")}</tbody></table></section>
      <section class="card card-body">
        <h2 style="margin-bottom:16px">নতুন ব্যবহারকারী</h2>
        <form action="/admin/users/create" method="POST" id="createUserForm" class="stack">
          ${textField("ইউজারনেম", "username", String(query?.u || ""), 'required autocomplete="off" autocapitalize="none" spellcheck="false"')}
          ${passwordField("পাসওয়ার্ড", "password", `minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"`, `কমপক্ষে ${bnNumber(MIN_PASSWORD_LENGTH)} অক্ষর`)}
          <div class="field"><label for="role">ভূমিকা</label><select id="role" name="role" aria-describedby="roleHint"><option value="user">ব্যবহারকারী</option><option value="admin">অ্যাডমিন</option></select>
            <span class="hint" id="roleHint">অ্যাডমিন নতুন ব্যবহারকারী যোগ করতে ও মুছতে পারেন।</span></div>
          <button class="btn" type="submit">ব্যবহারকারী যোগ করুন</button>
        </form>
      </section>
    </div>`;
  return reply.type(HTML).send(shell("ব্যবহারকারী", body, { active: "/admin/users", user: sess.user, role: sess.role }));
});

app.post("/admin/users/create", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const body = req.body as any;
  const username = body?.username?.trim();
  const password = body?.password || "";
  const role = body?.role === "admin" ? "admin" : "user";
  const fail = (code: string) => reply.redirect(`/admin/users?err=${code}&u=${encodeURIComponent(username || "")}`);
  if (!username || !password) return fail("missing");
  if (password.length < MIN_PASSWORD_LENGTH) return fail("short");
  try {
    createUser(username, password, role);
    reply.redirect("/admin/users?created=1");
  } catch (e: any) {
    return fail(e.code === "SQLITE_CONSTRAINT_UNIQUE" ? "exists" : "unknown");
  }
});

app.post("/admin/users/delete", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const body = req.body as any;
  const id = Number(body?.id);
  const sess = getSession(req);
  const user = db.prepare("SELECT username FROM users WHERE id = ?").get(id) as any;
  if (user && user.username === sess?.user) {
    return reply.redirect("/admin/users?err=self");
  }
  if (id && deleteUser(id)) {
    reply.redirect("/admin/users?deleted=1");
  } else {
    reply.redirect("/admin/users?err=notfound");
  }
});

// Alias for convenience
app.get("/admin/user", async (req, reply) => {
  reply.redirect("/admin/users");
});
app.get("/admin/user/", async (req, reply) => {
  reply.redirect("/admin/users");
});

// ===== SCHEDULE EDITOR PAGE =====
type NewSchedule = Partial<Record<"title" | "month" | "officer" | "branch" | "area" | "region", string>>;

/** Saved schedules. After a rejected create, the dialog opens again with what the user typed. */
function schedulesPage(sess: Session, opts: { error?: string; rejected?: NewSchedule } = {}): string {
  const schedules = listSchedules(sess.user);
  const totals = scheduleTotals(sess.user);
  const values = opts.rejected ?? {};
  const newButton = `<button class="btn" type="button" data-open-dialog="newSchedule">${icon("plus")}নতুন সিডিউল</button>`;
  const rows = schedules.map(s => {
    const { rows, amount } = totals.get(s.id) ?? { rows: 0, amount: 0 };
    return `<li class="list-row has-stats" data-schedule="${s.id}">
      <div class="list-main"><a class="list-title list-link" href="/schedules/${s.id}">${escapeHtml(s.title)}</a>
        <span class="list-meta">${escapeHtml([s.officer, s.branch, s.month].filter(Boolean).join(", "))}${s.officer || s.branch || s.month ? "<br>" : ""}শেষ পরিবর্তন ${formatDateTime(s.updated_at)}</span></div>
      <dl class="list-stats"><div><dt>সারি</dt><dd>${bnNumber(rows)}</dd></div><div><dt>টাকা</dt><dd>${bnNumber(amount)}</dd></div></dl>
      <details class="menu"><summary class="btn btn-quiet btn-icon" aria-label="${escapeHtml(s.title)}: আরও কাজ">${icon("dots")}</summary>
        <div class="menu-list"><button type="button" data-action="copy">${icon("copy")}কপি তৈরি করুন</button><button type="button" class="danger" data-action="delete">${icon("trash")}মুছুন</button></div></details>
    </li>`;
  });
  const body = `
    <div class="page-head"><div><h1>আমার সিডিউল</h1><p>কিস্তির তথ্য এখানে লিখে রাখুন। যেকোনো সময় PDF নিতে পারবেন।</p></div>${schedules.length ? newButton : ""}</div>
    ${opts.error && !opts.rejected ? alertBox("error", escapeHtml(opts.error)) : ""}
    ${schedules.length > 5 ? `<div class="search">${icon("search", 18)}<input type="search" data-filter aria-label="সিডিউল খুঁজুন" placeholder="নাম, কর্মী বা শাখা দিয়ে খুঁজুন" /></div>` : ""}
    ${schedules.length ? `<p class="muted" style="margin-bottom:8px"><span id="scheduleCount">${bnNumber(schedules.length)}</span>টি সিডিউল</p>
      <div class="card" id="scheduleList"><ul>${rows.join("")}</ul><p class="empty muted" id="noMatch" hidden>এমন কোনো সিডিউল পাওয়া যায়নি।</p></div>`
      : `<div class="card"><div class="empty">${icon("list")}<h2>প্রথম সিডিউলটি তৈরি করুন</h2><p>নাম দিয়ে শুরু করুন, তারপর সারি লিখুন বা এক্সেল থেকে পেস্ট করুন।</p><div class="actions">${newButton}</div></div></div>`}
    <dialog id="newSchedule" aria-labelledby="newScheduleTitle"${opts.rejected ? " data-autoopen" : ""}><form class="dialog-body" method="POST" action="/schedules/new">
      <div class="dialog-head"><div><h2 id="newScheduleTitle">নতুন সিডিউল</h2><p>নাম ছাড়া বাকি তথ্য পরেও দেওয়া যাবে।</p></div>
        <button type="button" class="btn btn-quiet btn-icon" data-close-dialog aria-label="বন্ধ করুন">${icon("close")}</button></div>
      ${opts.error && opts.rejected ? alertBox("error", escapeHtml(opts.error)) : ""}
      <div class="stack">
        ${textField("সিডিউলের নাম", "title", values.title || "", 'required maxlength="120" autofocus placeholder="যেমন: জানুয়ারি ২০২৭, মিরপুর শাখা"')}
        <div class="form-grid">
          ${textField("মাসের নাম", "month", values.month || "", 'maxlength="40"')}
          ${textField("কর্মীর নাম", "officer", values.officer || "", 'maxlength="40"')}
          ${textField("শাখা", "branch", values.branch || "", 'maxlength="40"')}
          ${textField("এলাকা", "area", values.area || "", 'maxlength="40"')}
          ${textField("অঞ্চল", "region", values.region || "", 'maxlength="40"')}
        </div>
      </div>
      <div class="dialog-foot"><button type="button" class="btn btn-secondary" data-close-dialog>বাতিল</button><button class="btn" type="submit">তৈরি করুন</button></div>
    </form></dialog>`;
  return shell("আমার সিডিউল", body, { active: "/schedules", user: sess.user, role: sess.role });
}

app.get("/schedules", async (req, reply) =>
  reply.type(HTML).send(schedulesPage(getSession(req)!, { error: (req.query as any)?.err })));

app.post("/schedules/new", async (req, reply) => {
  const sess = getSession(req)!;
  const body = req.body as any;
  const values: NewSchedule = {};
  for (const key of ["title", "month", "officer", "branch", "area", "region"] as const) values[key] = String(body?.[key] || "").trim() || undefined;
  const fail = (error: string) => reply.code(400).type(HTML).send(schedulesPage(sess, { error, rejected: values }));
  if (!values.title) return fail("সিডিউলের নাম দিতে হবে");
  if (countSchedules(sess.user) >= 200) return fail("সিডিউল লিমিট অতিক্রম (সর্বোচ্চ ২০০)");
  const parse = scheduleCreateSchema.safeParse(values);
  if (!parse.success) return fail(parse.error.errors[0].message);
  const schedule = createSchedule(sess.user, { ...parse.data, source: "manual" });
  return reply.redirect("/schedules/" + schedule.id);
});

app.get("/schedules/:id", async (req, reply) => {
  const sess = getSession(req)!;
  const { id } = req.params as { id: string };
  let schedule = getSchedule(sess.user, id);
  if (!schedule) return reply.redirect("/schedules?err=" + encodeURIComponent("সিডিউলটি পাওয়া যায়নি। হয়তো মুছে ফেলা হয়েছে।"));
  // In-app schedules start with one persisted row so the first keystroke autosaves.
  if (schedule.rows.length === 0) {
    addRow(sess.user, id, {});
    schedule = getSchedule(sess.user, id)!;
  }
  return reply.type(HTML).send(shell(schedule.title, editorPage(schedule), {
    active: "/schedules", user: sess.user, role: sess.role, layout: "wide", bodyClass: "editor-body", css: "editor.css", js: "editor.js",
  }));
});

// ===== SCHEDULES API =====
// zod's built-in messages are English; users only ever see these.
z.setErrorMap(issue => ({
  message: issue.code === "too_big" ? "লেখা বা সারির সংখ্যা সীমার চেয়ে বড়"
    : issue.code === "too_small" ? "তথ্য অসম্পূর্ণ"
    : "তথ্য সঠিক নয়",
}));

const scheduleCreateSchema = z.object({
  title: z.string().min(1, "শিরোনাম দরকার").max(120),
  month: z.string().max(40).optional(),
  officer: z.string().max(40).optional(),
  branch: z.string().max(40).optional(),
  area: z.string().max(40).optional(),
  region: z.string().max(40).optional(),
  paper: z.enum(["A4", "Letter"]).optional(),
  rows_per_page: z.number().int().min(10).max(MAX_ROWS_PER_PAGE).optional(),
});

const scheduleUpdateSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  month: z.string().max(40).optional().nullable(),
  officer: z.string().max(40).optional().nullable(),
  branch: z.string().max(40).optional().nullable(),
  area: z.string().max(40).optional().nullable(),
  region: z.string().max(40).optional().nullable(),
  paper: z.enum(["A4", "Letter"]).optional(),
  rows_per_page: z.number().int().min(10).max(MAX_ROWS_PER_PAGE).optional(),
  version: z.number().int().min(1),
});

// Every column printed on the schedule form (serial is derived from position).
const rowSchema = z.object({
  name: z.string().max(120).optional(),
  member_no: z.string().max(40).optional(),
  prev_date: z.string().max(40).optional(),
  kisti_no: z.string().max(40).optional(),
  scheduled_date: z.string().max(40).optional(),
  amount: z.string().max(40).optional(),
  actual_date: z.string().max(40).optional(),
  actual_amount: z.string().max(40).optional(),
  savings: z.string().max(40).optional(),
  comment: z.string().max(240).optional(),
  red: z.record(z.boolean()).optional(),
});

const rowPatchSchema = rowSchema;

const bulkInsertSchema = z.object({
  afterPosition: z.number().int().min(0).optional(),
  rows: z.array(rowSchema).min(1).max(5000),
});

const moveRowSchema = z.object({
  toPosition: z.number().int().min(1),
});

const duplicateSchema = z.object({
  title: z.string().min(1).max(120),
  month: z.string().max(40).optional(),
  clearRows: z.boolean().optional(),
});

function getOwner(req: any): string {
  const sess = getSession(req);
  if (!sess) throw new Error("UNAUTHENTICATED");
  return sess.user;
}

function checkCsrf(req: any): boolean {
  const header = req.headers["x-requested-with"];
  return header === "fetch";
}

function requireCsrf(req: any, reply: any): boolean {
  if (!checkCsrf(req)) {
    reply.code(403).send({ message: "CSRF validation failed. Include header X-Requested-With: fetch" });
    return false;
  }
  return true;
}

function sendError(reply: any, status: number, message: string, extra?: any) {
  return reply.code(status).send({ message, ...extra });
}

// List schedules
app.get("/api/schedules", async (req, reply) => {
  const owner = getOwner(req);
  const schedules = listSchedules(owner);
  return reply.send({ schedules, count: schedules.length });
});

// Create schedule
app.post("/api/schedules", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  if (countSchedules(owner) >= 200) {
    return sendError(reply, 400, "সিডিউল লিমিট অতিক্রম (সর্বোচ্চ ২০০)");
  }
  const parse = scheduleCreateSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  const schedule = createSchedule(owner, parse.data);
  return reply.code(201).send({ schedule, version: schedule.version, updated_at: schedule.updated_at });
});

// Get schedule with rows
app.get("/api/schedules/:id", async (req, reply) => {
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const schedule = getSchedule(owner, id);
  if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
  return reply.send({ schedule, version: schedule.version, updated_at: schedule.updated_at });
});

// Update schedule meta (optimistic locking via version)
app.patch("/api/schedules/:id", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const parse = scheduleUpdateSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  try {
    const schedule = updateScheduleMeta(owner, id, parse.data);
    if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
    return reply.send({ schedule, version: schedule.version, updated_at: schedule.updated_at });
  } catch (e: any) {
    if (e.message === "VERSION_MISMATCH") return sendError(reply, 409, "ভার্সন পুরনো, দয়া করে রিফ্রেশ করুন", { version: e.version });
    throw e;
  }
});

// Soft delete schedule
app.delete("/api/schedules/:id", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const ok = softDeleteSchedule(owner, id);
  if (!ok) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
  return reply.send({ message: "সিডিউল মুছে ফেলা হয়েছে" });
});

// Duplicate schedule
app.post("/api/schedules/:id/duplicate", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  if (countSchedules(owner) >= 200) {
    return sendError(reply, 400, "সিডিউল লিমিট অতিক্রম (সর্বোচ্চ ২০০)");
  }
  const parse = duplicateSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  const schedule = duplicateSchedule(owner, id, parse.data);
  if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
  return reply.code(201).send({ schedule, version: schedule.version, updated_at: schedule.updated_at });
});

// Restore schedule
app.post("/api/schedules/:id/restore", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const schedule = restoreSchedule(owner, id);
  if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি বা মুছে ফেলা নেই");
  return reply.send({ schedule, version: schedule.version, updated_at: schedule.updated_at });
});

// Add single row
app.post("/api/schedules/:id/rows", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const parse = z.object({ afterPosition: z.number().int().min(0).optional(), ...rowSchema.shape }).safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  try {
    const row = addRow(owner, id, parse.data as { afterPosition?: number; name?: string; member_no?: string; prev_date?: string; kisti_no?: string; amount?: string; red?: Record<string, boolean> });
    if (!row) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
    const schedule = getSchedule(owner, id);
    return reply.code(201).send({ row, version: schedule!.version, updated_at: schedule!.updated_at });
  } catch (e: any) {
    if (e.message === "MAX_ROWS_EXCEEDED") return sendError(reply, 400, "সারির লিমিট অতিক্রম (সর্বোচ্চ ৫০০০)");
    throw e;
  }
});

// Bulk insert rows
app.post("/api/schedules/:id/rows/bulk", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const parse = bulkInsertSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  try {
    const rows = bulkInsertRows(owner, id, parse.data.afterPosition ?? 0, parse.data.rows);
    const schedule = getSchedule(owner, id);
    return reply.code(201).send({ rows, count: rows.length, version: schedule!.version, updated_at: schedule!.updated_at });
  } catch (e: any) {
    if (e.message === "MAX_ROWS_EXCEEDED") return sendError(reply, 400, "সারির লিমিট অতিক্রম (সর্বোচ্চ ৫০০০)");
    if (e.message === "NOT_FOUND") return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
    throw e;
  }
});

// Replace all rows
app.put("/api/schedules/:id/rows", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const parse = z.object({ rows: z.array(rowSchema).max(5000) }).safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  try {
    const rows = replaceAllRows(owner, id, parse.data.rows);
    const schedule = getSchedule(owner, id);
    return reply.send({ rows, count: rows.length, version: schedule!.version, updated_at: schedule!.updated_at });
  } catch (e: any) {
    if (e.message === "MAX_ROWS_EXCEEDED") return sendError(reply, 400, "সারির লিমিট অতিক্রম (সর্বোচ্চ ৫০০০)");
    if (e.message === "NOT_FOUND") return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
    throw e;
  }
});

// Update row
app.patch("/api/rows/:rowId", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { rowId } = req.params as { rowId: string };
  const parse = rowPatchSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  const row = updateRow(owner, rowId, parse.data as any);
  if (!row) return sendError(reply, 404, "সারি পাওয়া যায়নি");
  const schedule = getSchedule(owner, row.schedule_id);
  return reply.send({ row, version: schedule!.version, updated_at: schedule!.updated_at });
});

// Delete row
app.delete("/api/rows/:rowId", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { rowId } = req.params as { rowId: string };
  const row = db.prepare(`
    SELECT sr.schedule_id FROM schedule_rows sr
    JOIN schedules s ON sr.schedule_id = s.id
    WHERE sr.id = ? AND s.owner = ? AND s.deleted_at IS NULL
  `).get(rowId, owner) as any;
  if (!row) return sendError(reply, 404, "সারি পাওয়া যায়নি");
  const ok = deleteRow(owner, rowId);
  if (!ok) return sendError(reply, 404, "সারি মুছে ফেলা যায়নি");
  const schedule = getSchedule(owner, row.schedule_id);
  return reply.send({ message: "সারি মুছে ফেলা হয়েছে", version: schedule!.version, updated_at: schedule!.updated_at });
});

// Move row
app.post("/api/rows/:rowId/move", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { rowId } = req.params as { rowId: string };
  const parse = moveRowSchema.safeParse(req.body);
  if (!parse.success) return sendError(reply, 400, parse.error.errors[0].message);
  try {
    const row = moveRow(owner, rowId, parse.data.toPosition);
    if (!row) return sendError(reply, 404, "সারি পাওয়া যায়নি");
    const schedule = getSchedule(owner, row.schedule_id);
    return reply.send({ row, version: schedule!.version, updated_at: schedule!.updated_at });
  } catch (e: any) {
    if (e.message === "INVALID_POSITION") return sendError(reply, 400, "অবৈধ পজিশন");
    throw e;
  }
});

// Preview saved schedule (reuses existing PDF renderer)
app.get("/api/schedules/:id/preview", async (req, reply) => {
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const schedule = getSchedule(owner, id);
  if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
  const rows = toRenderRows(schedule);
  const header = scheduleToHeaderFields(schedule);
  const pages = buildPages(rows, header, { colorMode: "sheet", rowsPerPage: schedule.rows_per_page || 30 });
  return reply.type(HTML).send(renderPreview(pages, { title: schedule.title, note: "PDF-এ লাল লেখা মোটা কালো অক্ষরে ছাপা হয়" }));
});

// Download saved schedule as PDF
app.post("/api/schedules/:id/pdf", async (req, reply) => {
  if (!requireCsrf(req, reply)) return;
  const owner = getOwner(req);
  const { id } = req.params as { id: string };
  const schedule = getSchedule(owner, id);
  if (!schedule) return sendError(reply, 404, "সিডিউল পাওয়া যায়নি");
  const rows = toRenderRows(schedule);
  const header = scheduleToHeaderFields(schedule);
  const pages = buildPages(rows, header, { colorMode: "blackwhite", rowsPerPage: schedule.rows_per_page || 30 });
  const html = renderDocument(pages);
  const pdf = await htmlToPdf(html);
  const fname = `${schedule.title.replace(/[^a-z0-9]/gi, "_")}_${Date.now()}.pdf`;
  return reply.type("application/pdf")
    .header("Content-Disposition", `attachment; filename="${fname}"`)
    .send(pdf);
});

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref(); // do not hang on a stuck request
  try {
    await app.close();
    await closeBrowser();
    db.close();
    process.exit(0);
  } catch (err) {
    app.log.error(err, "shutdown failed");
    process.exit(1);
  }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

const admin = getUser("admin");
if (admin && bcrypt.compareSync(DEFAULT_ADMIN_PASSWORD, admin.passwordHash)) {
  app.log.warn("The admin account still uses the default password. Change it at /account/password.");
}

try {
  await app.listen({ port: PORT, host: HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
