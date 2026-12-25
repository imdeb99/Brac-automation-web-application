import { MAX_ROWS_PER_PAGE } from "../render/template.js";
import { bnNumber, icon } from "../ui.js";
import { escapeHtml } from "../utils/html.js";
import { ScheduleWithRows } from "./repo.js";

// The editable columns, in printed order. maxLength matches rowSchema in server.ts.
const FIELDS = [
  { key: "name", redKey: "name", label: "উদ্যোক্তার নাম", maxLength: 120 },
  { key: "member_no", redKey: "memberNo", label: "সদস্য নং", maxLength: 40 },
  { key: "prev_date", redKey: "prevDate", label: "পূর্ববর্তী তারিখ", maxLength: 40, type: "date" },
  { key: "kisti_no", redKey: "kistiNo", label: "কিস্তি নং", maxLength: 40, type: "number" },
  { key: "scheduled_date", redKey: "scheduledDate", label: "নির্ধারিত তারিখ", maxLength: 40, type: "date" },
  { key: "amount", redKey: "amount", label: "নির্ধারিত পরিমাণ", maxLength: 40, type: "number" },
  { key: "actual_date", redKey: "actualDate", label: "আদায়ের তারিখ", maxLength: 40, type: "date" },
  { key: "actual_amount", redKey: "actualAmount", label: "আদায়ের পরিমাণ", maxLength: 40, type: "number" },
  { key: "savings", redKey: "savings", label: "সঞ্চয়", maxLength: 40, type: "number" },
  { key: "comment", redKey: "comment", label: "মন্তব্য", maxLength: 240 },
];

const META = [
  { key: "month", label: "মাসের নাম" },
  { key: "officer", label: "কর্মীর নাম" },
  { key: "branch", label: "শাখা" },
  { key: "area", label: "এলাকা" },
  { key: "region", label: "অঞ্চল" },
] as const;

/** Everything except the rows, which assets/editor.js draws from the JSON block at the end. */
export function editorPage(schedule: ScheduleWithRows): string {
  const rowsPerPage = Math.min(schedule.rows_per_page || 30, MAX_ROWS_PER_PAGE);
  const data = {
    id: schedule.id, version: schedule.version, rowsPerPage, maxRowsPerPage: MAX_ROWS_PER_PAGE, fields: FIELDS,
    rows: schedule.rows.map(({ schedule_id, updated_at, ...row }) => row),
  };
  const stat = (id: string, label: string) => `<div><dt>${label}</dt><dd id="${id}"></dd></div>`;
  const rowAction = (action: string, iconName: Parameters<typeof icon>[0], label: string) =>
    `<button type="button" data-action="${action}"${action === "delete" ? ' class="danger"' : ""}>${icon(iconName)}${label}</button>`;

  return `
<div class="editor">
  <h1 class="sr-only">সিডিউল সম্পাদনা</h1>
  <div class="editor-bar">
    <a class="btn btn-quiet btn-icon" href="/schedules" aria-label="আমার সিডিউলে ফিরে যান">${icon("back", 22)}</a>
    <input class="title-input" id="scheduleTitle" value="${escapeHtml(schedule.title)}" maxlength="120" aria-label="সিডিউলের নাম" />
    <span class="save-status" id="autosaveStatus" role="status">সংরক্ষিত হয়েছে</span>
    <div class="editor-actions">
      <button class="btn btn-secondary" type="button" id="previewBtn">${icon("eye")}প্রিভিউ</button>
      <button class="btn" type="button" id="pdfBtn">${icon("download")}PDF<span class="long">ডাউনলোড</span></button>
    </div>
    <details class="menu editor-more">
      <summary class="btn btn-quiet btn-icon" aria-label="আরও কাজ">${icon("dots", 22)}</summary>
      <div class="menu-list">
        <button type="button" id="importBtn">${icon("paste")}এক্সেল বা শিট থেকে সারি আনুন</button>
        <button type="button" id="exportBtn">${icon("sheet")}CSV ফাইল ডাউনলোড</button>
        <button type="button" id="copyBtn">${icon("copy")}সিডিউলের কপি তৈরি করুন</button>
        <hr />
        <button type="button" data-open-dialog="settingsDialog">${icon("settings")}প্রতি পৃষ্ঠার সারি</button>
      </div>
    </details>
  </div>

  <div class="alert alert-warning" id="conflictBanner" role="alert" hidden>${icon("alert")}
    <div>এই সিডিউল অন্য জায়গা থেকে বদলানো হয়েছে। নতুন তথ্য দেখতে পেজটি আবার লোড করুন।</div>
    <button class="btn btn-secondary" type="button" id="reloadBtn">আবার লোড করুন</button>
  </div>

  <details class="editor-meta" id="metaPanel" open>
    <summary>সিডিউলের তথ্য<span class="muted" id="metaSummary"></span>${icon("chevron", 18)}</summary>
    <div class="editor-meta-fields">
      ${META.map(f => `<div class="field"><label for="meta_${f.key}">${f.label}</label><input id="meta_${f.key}" data-meta="${f.key}" value="${escapeHtml(schedule[f.key] || "")}" maxlength="40" /></div>`).join("")}
    </div>
  </details>

  <div class="grid-wrap" id="gridWrap" role="region" aria-label="সিডিউলের সারি">
    <table class="grid">
      <colgroup><col class="w-serial" /><col class="w-name" />${FIELDS.slice(1).map(f => `<col class="w-${f.key}" />`).join("")}</colgroup>
      <thead>
        <tr>
          <th rowspan="2" scope="col">ক্রমিক</th><th rowspan="2" scope="col">উদ্যোক্তার নাম</th><th rowspan="2" scope="col">সদস্য নং</th><th rowspan="2" scope="col">পূর্ববর্তী কিস্তির তারিখ</th>
          <th colspan="3" scope="colgroup">বর্তমান মাসের নির্ধারিত কিস্তি</th><th colspan="3" scope="colgroup">বর্তমান মাসের প্রকৃত কিস্তি আদায়</th><th rowspan="2" scope="col">মন্তব্য</th>
        </tr>
        <tr><th scope="col">কিস্তি নং</th><th scope="col">তারিখ</th><th scope="col">পরিমাণ</th><th scope="col">তারিখ</th><th scope="col">পরিমাণ</th><th scope="col">সঞ্চয়</th></tr>
      </thead>
      <tbody id="sheetBody"></tbody>
    </table>
  </div>

  <div class="grid-foot">
    <div class="grid-tools">
      <button class="btn btn-secondary" type="button" id="addRowBtn">${icon("plus")}সারি যোগ</button>
      <button class="btn btn-quiet" type="button" id="redBtn" aria-pressed="false" disabled title="বাছাই করা ঘর লাল করুন (Ctrl+R)">${icon("mark")}লাল চিহ্ন</button>
      <button class="btn btn-quiet btn-icon" type="button" id="undoBtn" disabled aria-label="আগের অবস্থায় ফিরুন" title="আগের অবস্থায় ফিরুন (Ctrl+Z)">${icon("undo")}</button>
      <button class="btn btn-quiet btn-icon" type="button" id="redoBtn" disabled aria-label="আবার করুন" title="আবার করুন (Ctrl+Shift+Z)">${icon("redo")}</button>
    </div>
    <p class="cell-hint" id="cellHint" role="status"></p>
    <dl class="grid-stats">${stat("totalRows", "সারি")}${stat("pageCount", "পৃষ্ঠা")}${stat("redCells", "লাল ঘর")}${stat("totalAmount", "মোট টাকা")}</dl>
  </div>
</div>

<div class="menu-list row-menu" id="rowMenu" role="group" hidden>
  ${rowAction("insert-above", "insertAbove", "উপরে সারি যোগ করুন")}
  ${rowAction("insert-below", "insertBelow", "নিচে সারি যোগ করুন")}
  ${rowAction("move-up", "up", "এক ধাপ উপরে নিন")}
  ${rowAction("move-down", "down", "এক ধাপ নিচে নিন")}
  <hr />
  ${rowAction("delete", "trash", "সারি মুছুন")}
</div>

<dialog id="importDialog" aria-labelledby="importTitle"><div class="dialog-body">
  <div class="dialog-head"><div><h2 id="importTitle">এক্সেল বা শিট থেকে সারি আনুন</h2><p>সারিগুলো কপি করে নিচের ঘরে পেস্ট করুন।</p></div>
    <button type="button" class="btn btn-quiet btn-icon" data-close-dialog aria-label="বন্ধ করুন">${icon("close")}</button></div>
  <div class="stack">
    <div class="field">
      <label for="importTextarea">কপি করা সারি</label>
      <textarea id="importTextarea" rows="7" spellcheck="false" aria-describedby="importHint"></textarea>
      <span class="hint" id="importHint">কলামের ক্রম: নাম, সদস্য নং, পূর্ববর্তী তারিখ, কিস্তি নং, পরিমাণ। এর বেশি কলাম থাকলে উপরের টেবিলের ক্রম অনুযায়ী বসবে।</span>
    </div>
    <div class="stack" role="radiogroup" aria-label="সারিগুলো কোথায় বসবে">
      <label class="check"><input type="radio" name="importMode" value="append" checked /><span>এখনকার সারির শেষে যোগ করুন</span></label>
      <label class="check"><input type="radio" name="importMode" value="replace" /><span>এখনকার সব সারি মুছে এগুলো বসান</span></label>
    </div>
  </div>
  <div class="dialog-foot"><button type="button" class="btn btn-secondary" data-close-dialog>বাতিল</button><button type="button" class="btn" id="importConfirmBtn" disabled>সারি আনুন</button></div>
</div></dialog>

<dialog id="settingsDialog" class="confirm" aria-labelledby="settingsTitle"><form class="dialog-body" id="settingsForm">
  <h2 id="settingsTitle">প্রতি পৃষ্ঠার সারি</h2>
  <div class="field" style="margin-top:16px">
    <label for="rowsPerPageInput">একটি A4 পৃষ্ঠায় কত সারি ছাপা হবে</label>
    <input type="number" inputmode="numeric" id="rowsPerPageInput" value="${rowsPerPage}" min="10" max="${MAX_ROWS_PER_PAGE}" required />
    <span class="hint">${bnNumber(10)} থেকে ${bnNumber(MAX_ROWS_PER_PAGE)}। এর বেশি সারি স্বাক্ষরের জায়গায় চলে যায়।</span>
  </div>
  <div class="dialog-foot"><button type="button" class="btn btn-secondary" data-close-dialog>বাতিল</button><button class="btn" type="submit">সংরক্ষণ করুন</button></div>
</form></dialog>

<script type="application/json" id="scheduleData">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}
