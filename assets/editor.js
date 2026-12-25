// Schedule editor: draws the grid from the JSON in the page and saves every change on its own.
(function () {
  "use strict";
  const { toast, confirm, bn } = window.ui;
  const $ = id => document.getElementById(id);
  const data = JSON.parse($("scheduleData").textContent);
  const FIELDS = data.fields;
  const FIELD_KEYS = FIELDS.map(f => f.key);
  const FIELD = Object.fromEntries(FIELDS.map(f => [f.key, f]));
  const DEBOUNCE_MS = 500;
  const MAX_UNDO = 50;

  let version = data.version;
  let rowsPerPage = data.rowsPerPage;
  const unsavedChanges = new Set(); // keys not yet confirmed by the server
  const failedKeys = new Set();     // keys the server rejected; retrying cannot help
  let saveQueue = [];
  let isSaving = false;
  let retryTimer = null;
  let retryDelay = 1000;
  let undoStack = [];
  let redoStack = [];

  const tbody = $("sheetBody");
  const titleInput = $("scheduleTitle");
  const redBtn = $("redBtn");
  const rowMenu = $("rowMenu");

  // ===== HELPERS =====
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fromBengaliDigits = s => String(s).replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d));
  const normalizeText = s => s.replace(/\s+/g, " ").trim();
  const plainNumber = s => fromBengaliDigits(s).replace(/,/g, "").trim();
  const isNumeric = s => /^-?\d+(\.\d+)?$/.test(plainNumber(s));
  const parseAmount = s => Number(plainNumber(s)) || 0;
  const isDate = s => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(fromBengaliDigits(s));

  const dataRows = () => Array.from(tbody.querySelectorAll("tr[data-row-id]"));
  const rowById = rowId => tbody.querySelector(`tr[data-row-id="${rowId}"]`);
  const cellInput = (tr, col) => tr.querySelector(`td[data-col="${col}"] input`);
  const isBlank = tr => FIELD_KEYS.every(col => !cellInput(tr, col).value.trim());

  function setStatus(text, type = "") {
    $("autosaveStatus").textContent = text;
    $("autosaveStatus").className = "save-status " + type;
  }

  // ===== GRID =====
  function parseRed(red) {
    try { return JSON.parse(red) || {}; } catch { return {}; }
  }

  function rowHtml(row) {
    const red = parseRed(row.red);
    const cells = FIELDS.map(f => {
      const isRed = red[f.redKey] === true || red[f.key] === true; // snake_case keys are from older versions
      return `<td data-col="${f.key}" data-row="${row.id}" data-red="${isRed ? 1 : 0}"${isRed ? ' class="red-text"' : ""}>` +
        `<input type="text" inputmode="${f.type === "number" ? "decimal" : "text"}" value="${escapeHtml(row[f.key] || "")}" maxlength="${f.maxLength}" spellcheck="false" autocomplete="off" aria-label="${f.label}" /></td>`;
    });
    return `<tr data-row-id="${row.id}"><th scope="row" class="serial-cell"><button type="button" class="row-btn" tabindex="-1" aria-haspopup="true" aria-expanded="false"><span></span>` +
      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 5v.01M12 12v.01M12 19v.01"/></svg></button></th>${cells.join("")}</tr>`;
  }

  // rows must be consecutive; the first one's position decides where the block goes.
  function insertRows(rows) {
    const holder = document.createElement("tbody");
    holder.innerHTML = rows.map(rowHtml).join("");
    const inserted = Array.from(holder.children);
    const next = dataRows()[rows[0].position - 1] || null;
    inserted.forEach(tr => tbody.insertBefore(tr, next));
    refresh();
    return inserted;
  }

  // Serial numbers, page breaks, hints and totals all follow from the rows on screen.
  function refresh() {
    closeRowMenu();
    tbody.querySelectorAll(".page-break").forEach(tr => tr.remove());
    dataRows().forEach((tr, i) => {
      tr.dataset.position = i + 1;
      const btn = tr.querySelector(".row-btn");
      btn.firstElementChild.textContent = bn(i + 1);
      btn.setAttribute("aria-label", `সারি ${bn(i + 1)}-এর কাজ`);
      if (i > 0 && i % rowsPerPage === 0) {
        const line = document.createElement("tr");
        line.className = "page-break";
        line.innerHTML = `<td colspan="11"><span>পৃষ্ঠা ${bn(i / rowsPerPage + 1)}</span></td>`;
        tr.before(line);
      }
    });
    markDuplicates();
    updateTotals();
  }

  function updateTotals() {
    const rows = dataRows();
    $("totalRows").textContent = bn(rows.length);
    $("totalAmount").textContent = bn(rows.reduce((sum, tr) => sum + parseAmount(cellInput(tr, "amount").value), 0));
    $("pageCount").textContent = bn(Math.max(1, Math.ceil(rows.length / rowsPerPage)));
    $("redCells").textContent = bn(tbody.querySelectorAll('[data-red="1"]').length);
  }

  // ===== HINTS (a value that looks wrong is still saved) =====
  function checkCell(td) {
    const type = FIELD[td.dataset.col].type;
    const value = td.querySelector("input").value.trim();
    td.classList.toggle("validation-error", type === "number" && value !== "" && !isNumeric(value));
    td.classList.toggle("validation-warning", type === "date" && value !== "" && !isDate(value));
    if (td.contains(document.activeElement)) showHint(td);
  }
  function markDuplicates() {
    const seen = new Map();
    const cells = Array.from(tbody.querySelectorAll('td[data-col="member_no"]'));
    const valueOf = td => fromBengaliDigits(td.firstElementChild.value.trim());
    cells.forEach(td => seen.set(valueOf(td), (seen.get(valueOf(td)) || 0) + 1));
    cells.forEach(td => td.classList.toggle("duplicate-marker", valueOf(td) !== "" && seen.get(valueOf(td)) > 1));
  }
  function showHint(td) {
    $("cellHint").textContent = !td ? ""
      : td.classList.contains("validation-error") ? "এখানে সংখ্যা থাকার কথা।"
      : td.classList.contains("validation-warning") ? "তারিখ এভাবে লিখুন: ০৫/০১/২০২৭"
      : td.classList.contains("duplicate-marker") ? "এই সদস্য নং অন্য সারিতেও আছে।"
      : td.dataset.col === "comment" && td.firstElementChild.value.trim().length > 8 ? "ছাপার ঘরটি ছোট, লম্বা মন্তব্যের শেষটা কাটা পড়বে।" : "";
  }

  // ===== API =====
  function apiError(message, retryable) {
    return Object.assign(new Error(message), { retryable });
  }

  async function send(path, method, body) {
    const headers = { "X-Requested-With": "fetch" };
    if (body !== undefined) headers["Content-Type"] = "application/json"; // the server rejects empty JSON bodies
    let res;
    try {
      res = await fetch("/api" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw apiError("ইন্টারনেট সংযোগ নেই", true);
    }
    if (res.status === 409) {
      $("conflictBanner").hidden = false;
      throw new Error("CONFLICT");
    }
    if (!res.ok) {
      const { message } = await res.json().catch(() => ({}));
      // 401 is retryable: logging in again in another tab lets the queue continue.
      throw apiError(message || "সার্ভারে সমস্যা হয়েছে", res.status >= 500 || res.status === 401 || res.status === 429);
    }
    if (res.headers.get("Content-Type")?.includes("application/pdf")) return res;
    const json = await res.json();
    // Responses can arrive out of order, so never move the version backwards.
    if (json.version) version = Math.max(version, json.version);
    return json;
  }

  // For one-off actions outside the autosave queue: show the failure and return undefined.
  async function attempt(fn) {
    try {
      return await fn();
    } catch (e) {
      if (e.message !== "CONFLICT") toast(e.message, { type: "error" });
    }
  }

  const schedulePath = "/schedules/" + data.id;
  const saveRow = (rowId, values) => send("/rows/" + rowId, "PATCH", values);
  const deleteRowApi = rowId => send("/rows/" + rowId, "DELETE");
  const saveScheduleMeta = values => send(schedulePath, "PATCH", { ...values, version });
  const addRowApi = (afterPosition, values = {}) => send(schedulePath + "/rows", "POST", { afterPosition, ...values });
  const bulkInsertApi = (afterPosition, rows) => send(schedulePath + "/rows/bulk", "POST", { afterPosition, rows });

  // ===== AUTOSAVE QUEUE =====
  // One save at a time, in order. A newer save for the same key replaces one still waiting.
  function queueSave(key, run) {
    failedKeys.delete(key);
    unsavedChanges.add(key);
    saveQueue = saveQueue.filter(job => job.key !== key);
    saveQueue.push({ key, run });
    processQueue();
  }

  async function processQueue() {
    if (isSaving || retryTimer) return;
    isSaving = true;
    while (saveQueue.length > 0) {
      setStatus("সংরক্ষণ হচ্ছে…", "saving");
      const job = saveQueue.shift();
      try {
        await job.run();
        retryDelay = 1000;
        if (!saveQueue.some(j => j.key === job.key)) unsavedChanges.delete(job.key);
      } catch (e) {
        if (e.retryable) {
          if (!saveQueue.some(j => j.key === job.key)) saveQueue.unshift(job);
          isSaving = false;
          setStatus("সংরক্ষণ হয়নি – আবার চেষ্টা হচ্ছে", "error");
          if (retryDelay === 1000) toast("সংরক্ষণ হয়নি: " + e.message, { type: "error", action: { label: "আবার চেষ্টা", run: retryNow } });
          retryTimer = setTimeout(retryNow, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 30000);
          return;
        }
        failedKeys.add(job.key);
        if (e.message !== "CONFLICT") toast("সংরক্ষণ হয়নি: " + e.message, { type: "error" });
      }
    }
    isSaving = false;
    if (failedKeys.size > 0) setStatus("কিছু তথ্য সংরক্ষণ হয়নি", "error");
    else if (unsavedChanges.size === 0) setStatus("সংরক্ষিত হয়েছে (" + new Date().toLocaleTimeString("bn-BD", { hour: "numeric", minute: "2-digit", hour12: false }) + ")");
  }

  function retryNow() {
    clearTimeout(retryTimer);
    retryTimer = null;
    processQueue();
  }
  window.addEventListener("online", retryNow);
  window.addEventListener("offline", () => toast("ইন্টারনেট সংযোগ নেই। সংযোগ ফিরলে পরিবর্তনগুলো সংরক্ষণ হবে।", { type: "error" }));
  window.addEventListener("beforeunload", e => { if (unsavedChanges.size > 0) e.preventDefault(); });

  // Resolves true once everything is saved, false if something was rejected or is still failing.
  function waitForSaves(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    return new Promise(resolve => {
      (function check() {
        if (unsavedChanges.size === 0) return resolve(true);
        const rejected = failedKeys.size > 0 && !isSaving && saveQueue.length === 0;
        if (rejected || Date.now() > deadline) return resolve(false);
        setTimeout(check, 50);
      })();
    });
  }

  // Actions that print, copy or reorder must not run on top of unsaved edits.
  async function ensureSaved() {
    if (await waitForSaves()) return true;
    toast("কিছু তথ্য এখনো সংরক্ষণ হয়নি। আগে সেটি ঠিক করুন।", { type: "error" });
    return false;
  }

  // ===== UNDO / REDO =====
  // action = { changes: [{ rowId, col, before, after }], addedRowIds: [], deletedRow }
  function pushUndo(action) {
    const entry = { changes: [], addedRowIds: [], ...action };
    undoStack.push(entry);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
    return entry;
  }
  function updateUndoButtons() {
    $("undoBtn").disabled = undoStack.length === 0;
    $("redoBtn").disabled = redoStack.length === 0;
  }
  function applyChanges(changes, side) {
    const byRow = new Map();
    changes.forEach(c => byRow.set(c.rowId, { ...byRow.get(c.rowId), [c.col]: c[side] }));
    byRow.forEach((values, rowId) => {
      const tr = rowById(rowId);
      if (tr) setRowCells(tr, values);
    });
  }
  let undoing = false;
  // A toast undoes its own action, even when newer edits were made since.
  async function undo(action = undoStack.at(-1)) {
    if (undoing || !undoStack.includes(action)) return;
    undoing = true;
    undoStack = undoStack.filter(a => a !== action);
    applyChanges(action.changes, "before");
    if (action.deletedRow) {
      await restoreRow(action.deletedRow);
    } else if (action.addedRowIds.length > 0) {
      for (const rowId of action.addedRowIds) {
        if (await attempt(() => deleteRowApi(rowId))) rowById(rowId)?.remove();
      }
      refresh();
    } else {
      redoStack.push(action);
    }
    undoing = false;
    updateUndoButtons();
  }
  function redo() {
    const action = redoStack.pop();
    if (!action) return;
    undoStack.push(action);
    applyChanges(action.changes, "after");
    updateUndoButtons();
  }
  $("undoBtn").addEventListener("click", () => undo());
  $("redoBtn").addEventListener("click", redo);

  // ===== CELL EDITING =====
  let currentInput = null;
  let originalValue = "";

  tbody.addEventListener("focusin", e => {
    if (!e.target.matches("input")) return;
    currentInput = e.target;
    originalValue = e.target.value;
    e.target.select();
    const td = e.target.closest("td");
    redBtn.disabled = false;
    redBtn.setAttribute("aria-pressed", String(td.dataset.red === "1"));
    showHint(td);
  });
  tbody.addEventListener("focusout", e => {
    if (!e.target.matches("input")) return;
    commitInput(e.target);
    currentInput = null;
    if (!e.relatedTarget?.closest("#sheetBody td")) {
      redBtn.disabled = true;
      redBtn.setAttribute("aria-pressed", "false");
      showHint(null);
    }
  });

  function commitInput(input) {
    const value = input.value;
    if (value === originalValue) return;
    const td = input.closest("td");
    pushUndo({ changes: [{ rowId: td.dataset.row, col: td.dataset.col, before: originalValue, after: value }] });
    originalValue = value;
    checkCell(td);
    saveCells(td.dataset.row, { [td.dataset.col]: value });
  }

  function saveCells(rowId, values) {
    queueSave("cells-" + rowId + "-" + Object.keys(values).join(), () => saveRow(rowId, values));
    if ("member_no" in values) markDuplicates();
    updateTotals();
  }

  // Writes values into one row, saves only what changed, and returns the changes for undo.
  function setRowCells(tr, values) {
    const changes = [];
    const patch = {};
    for (const col of FIELD_KEYS) {
      if (!(col in values)) continue;
      const input = cellInput(tr, col);
      if (input.value === values[col]) continue;
      changes.push({ rowId: tr.dataset.rowId, col, before: input.value, after: values[col] });
      input.value = values[col];
      if (input === currentInput) originalValue = input.value;
      patch[col] = values[col];
      checkCell(input.closest("td"));
    }
    if (changes.length > 0) saveCells(tr.dataset.rowId, patch);
    return changes;
  }

  function toggleRed(td) {
    const red = td.dataset.red !== "1";
    td.dataset.red = red ? "1" : "0";
    td.classList.toggle("red-text", red);
    redBtn.setAttribute("aria-pressed", String(red));
    queueSave("red-" + td.dataset.row + "-" + td.dataset.col, () => saveRow(td.dataset.row, { red: { [FIELD[td.dataset.col].redKey]: red } }));
    updateTotals();
  }
  redBtn.addEventListener("mousedown", e => e.preventDefault()); // keep the cell focused
  redBtn.addEventListener("click", () => { if (currentInput) toggleRed(currentInput.closest("td")); });

  // ===== KEYBOARD =====
  tbody.addEventListener("keydown", async e => {
    if (e.isComposing) return; // Enter/arrows belong to the Bengali input method while composing
    const tr = e.target.closest("tr");
    const rows = dataRows();
    const sibling = step => rows[rows.indexOf(tr) + step];

    if (e.target.matches(".row-btn")) {
      const target = e.key === "ArrowRight" ? cellInput(tr, "name")
        : e.key === "ArrowDown" ? sibling(1)?.querySelector(".row-btn")
        : e.key === "ArrowUp" ? sibling(-1)?.querySelector(".row-btn") : null;
      if (target) { e.preventDefault(); target.focus(); }
      return;
    }

    const input = e.target;
    const td = input.closest("td");
    const col = FIELD_KEYS.indexOf(td.dataset.col);
    const focusCell = (row, index) => {
      const target = row && cellInput(row, FIELD_KEYS[index]);
      if (target) { e.preventDefault(); target.focus(); }
    };
    // One step sideways, continuing on the next or previous row at the edges.
    const sideways = dir => {
      const index = col + dir;
      if (index >= 0 && index < FIELD_KEYS.length) focusCell(tr, index);
      else focusCell(sibling(dir), dir > 0 ? 0 : FIELD_KEYS.length - 1);
    };
    const atStart = input.selectionStart === 0;
    const atEnd = input.selectionEnd === input.value.length;
    const command = e.ctrlKey || e.metaKey;

    if (e.key === "Tab") sideways(e.shiftKey ? -1 : 1); // leaves the grid from the first and last cell
    else if (e.key === "Enter") {
      e.preventDefault();
      if (sibling(1)) return focusCell(sibling(1), col);
      input.blur(); // commits the cell
      await addRowAfter(rows.length);
    } else if (e.key === "ArrowDown") focusCell(sibling(1), col);
    else if (e.key === "ArrowUp") focusCell(sibling(-1), col);
    else if (e.key === "ArrowLeft" && atStart) {
      if (col > 0) return sideways(-1);
      e.preventDefault();
      tr.querySelector(".row-btn").focus();
    } else if (e.key === "ArrowRight" && atEnd) sideways(1);
    else if (e.key === "Escape") { input.value = originalValue; input.blur(); }
    else if (command && e.key.toLowerCase() === "r") { e.preventDefault(); toggleRed(td); }
    else if (command && e.key.toLowerCase() === "z") {
      e.preventDefault();
      commitInput(input);
      if (e.shiftKey) redo(); else undo();
    }
  });

  // ===== ROWS =====
  async function addRowAfter(position) {
    const res = await attempt(() => addRowApi(position));
    if (!res) return;
    const [tr] = insertRows([res.row]);
    cellInput(tr, "name").focus();
  }
  $("addRowBtn").addEventListener("click", () => addRowAfter(dataRows().length));

  async function moveRow(tr, step) {
    if (!(await ensureSaved())) return;
    const position = Number(tr.dataset.position) + step;
    if (!(await attempt(() => send("/rows/" + tr.dataset.rowId + "/move", "POST", { toPosition: position })))) return;
    const others = dataRows().filter(row => row !== tr);
    tbody.insertBefore(tr, others[position - 1] || null);
    refresh();
    tr.querySelector(".row-btn").focus();
  }

  async function deleteRow(tr) {
    if (!(await ensureSaved())) return;
    const position = Number(tr.dataset.position);
    const red = {};
    tr.querySelectorAll('td[data-red="1"]').forEach(td => { red[FIELD[td.dataset.col].redKey] = true; });
    const values = Object.fromEntries(FIELD_KEYS.map(col => [col, cellInput(tr, col).value]));
    if (!(await attempt(() => deleteRowApi(tr.dataset.rowId)))) return;
    tr.remove();
    refresh();
    const action = pushUndo({ deletedRow: { id: tr.dataset.rowId, position, values: { ...values, red } } });
    toast(`সারি ${bn(position)} মুছে ফেলা হয়েছে`, { action: { label: "ফেরত আনুন", run: () => undo(action) } });
    const rows = dataRows();
    if (rows.length === 0) await addRowAfter(0); // the editor always has a row to type in
    else (rows[position - 1] || rows[position - 2]).querySelector(".row-btn").focus();
  }

  async function restoreRow({ id, position, values }) {
    const res = await attempt(() => addRowApi(position - 1, values));
    if (!res) return;
    insertRows([res.row]);
    // The row has a new id now; older undo steps must still find it.
    [...undoStack, ...redoStack].forEach(action => action.changes.forEach(c => { if (c.rowId === id) c.rowId = res.row.id; }));
  }

  // ===== ROW MENU =====
  let menuButton = null;
  let menuTop = 0;
  function closeRowMenu(returnFocus = false) {
    if (!menuButton) return;
    rowMenu.hidden = true;
    menuButton.setAttribute("aria-expanded", "false");
    if (returnFocus) menuButton.focus();
    menuButton = null;
  }
  tbody.addEventListener("click", e => {
    const btn = e.target.closest(".row-btn");
    if (!btn) return;
    const reopen = btn !== menuButton;
    closeRowMenu();
    if (!reopen) return;
    menuButton = btn;
    btn.setAttribute("aria-expanded", "true");
    const position = Number(btn.closest("tr").dataset.position);
    rowMenu.setAttribute("aria-label", btn.getAttribute("aria-label"));
    rowMenu.querySelector('[data-action="move-up"]').disabled = position === 1;
    rowMenu.querySelector('[data-action="move-down"]').disabled = position === dataRows().length;
    rowMenu.hidden = false;
    const at = btn.getBoundingClientRect();
    menuTop = at.top;
    const below = at.bottom + rowMenu.offsetHeight + 8 < window.innerHeight;
    rowMenu.style.left = at.left + 8 + "px";
    rowMenu.style.top = (below ? at.bottom + 2 : Math.max(8, at.top - rowMenu.offsetHeight - 2)) + "px";
    rowMenu.querySelector("button").focus({ preventScroll: true });
  });
  rowMenu.addEventListener("click", e => {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    const tr = menuButton.closest("tr");
    const position = Number(tr.dataset.position);
    closeRowMenu();
    if (action === "insert-above") addRowAfter(position - 1);
    else if (action === "insert-below") addRowAfter(position);
    else if (action === "move-up") moveRow(tr, -1);
    else if (action === "move-down") moveRow(tr, 1);
    else if (action === "delete") deleteRow(tr);
  });
  rowMenu.addEventListener("keydown", e => {
    const items = Array.from(rowMenu.querySelectorAll("button:not(:disabled)"));
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) { e.preventDefault(); items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeRowMenu(true); }
  });
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#rowMenu, .row-btn")) closeRowMenu(); });
  $("gridWrap").addEventListener("scroll", () => {
    // A scroll that ended just before the click still reports here, so check that the row really moved.
    if (menuButton && Math.abs(menuButton.getBoundingClientRect().top - menuTop) > 2) closeRowMenu();
  });

  // ===== PASTE AND IMPORT =====
  // Excel and Google Sheets copy tab-separated text, where a comma is part of the value ("1,500").
  function splitLine(line) {
    if (line.includes("\t")) return line.split("\t").map(normalizeText);
    const cols = [];
    const re = /("(?:[^"]|"")*"|[^,]*)(,|$)/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      cols.push(normalizeText(m[1].startsWith('"') ? m[1].slice(1, -1).replace(/""/g, '"') : m[1]));
      if (!m[2]) break;
    }
    return cols;
  }

  const SHORT_FORM = ["name", "member_no", "prev_date", "kisti_no", "amount"];

  function parsePasteText(text) {
    let lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim()).map(splitLine);
    // Drop a leading serial-number column (from the printed form or our own CSV export).
    if (lines.some(cols => cols.length >= 2 && /^[০-৯0-9]+$/.test(cols[0]))) lines = lines.map(cols => cols.slice(1));
    return lines
      .filter(cols => cols.length >= 2 && !/ক্রমিক|উদ্যোক্তার\s*নাম|সদস্য\s*নং/.test(cols[0]))
      .map(cols => {
        const keys = cols.length <= SHORT_FORM.length ? SHORT_FORM : FIELD_KEYS;
        return Object.fromEntries(keys.slice(0, cols.length).map((key, i) => [key, cols[i]]));
      });
  }

  // Plain block paste: values land in the columns to the right of the focused cell.
  function parseBlock(text, startCol) {
    return text.split(/\r?\n/).map(line =>
      Object.fromEntries(line.split("\t").slice(0, FIELD_KEYS.length - startCol).map((v, i) => [FIELD_KEYS[startCol + i], normalizeText(v)])));
  }

  function checkRows(rows) {
    rows.forEach(tr => tr.querySelectorAll("td").forEach(checkCell));
  }

  tbody.addEventListener("paste", async e => {
    const td = e.target.closest("td");
    if (!td) return;
    const text = e.clipboardData.getData("text").replace(/(\r?\n)+$/, "");
    if (!/[\t\n]/.test(text)) return; // a single value: normal browser paste
    e.preventDefault();

    const startCol = FIELD_KEYS.indexOf(td.dataset.col);
    let rows = startCol === 0 && text.includes("\t") ? parsePasteText(text) : [];
    if (rows.length === 0) rows = parseBlock(text, startCol);

    const existing = dataRows();
    const start = existing.indexOf(td.closest("tr"));
    const changes = [];
    rows.slice(0, existing.length - start).forEach((values, i) => changes.push(...setRowCells(existing[start + i], values)));

    // Rows that do not fit are added at the end instead of being dropped.
    const extra = rows.slice(existing.length - start);
    let added = [];
    if (extra.length > 0) {
      const res = await attempt(() => bulkInsertApi(existing.length, extra));
      if (res) checkRows(added = insertRows(res.rows));
    }
    const action = pushUndo({ changes, addedRowIds: added.map(tr => tr.dataset.rowId) });
    toast(`${bn(rows.length - extra.length + added.length)}টি সারি পেস্ট হয়েছে`, { action: { label: "ফেরত নিন", run: () => undo(action) } });
  });

  const importDialog = $("importDialog");
  const importText = $("importTextarea");
  const importButton = $("importConfirmBtn");
  function showImportCount() {
    const count = parsePasteText(importText.value).length;
    importButton.disabled = count === 0;
    importButton.textContent = count ? `${bn(count)}টি সারি আনুন` : "সারি আনুন";
  }
  importText.addEventListener("input", showImportCount);
  $("importBtn").addEventListener("click", () => {
    importText.value = "";
    showImportCount();
    importDialog.showModal();
    importText.focus();
  });
  importButton.addEventListener("click", async () => {
    const rows = parsePasteText(importText.value);
    if (!(await ensureSaved())) return;
    const existing = dataRows();
    // A new schedule starts with one blank row; importing into it should not leave that row on top.
    const onlyBlank = existing.every(isBlank);
    const replace = onlyBlank || document.querySelector("[name=importMode]:checked").value === "replace";
    if (replace && !onlyBlank && !(await confirm({
      title: "এখনকার সব সারি মুছবেন?",
      body: `${bn(existing.length)}টি সারি মুছে নতুন ${bn(rows.length)}টি সারি বসবে। এটি আর ফেরানো যাবে না।`,
      confirm: "মুছে নতুন সারি বসান",
    }))) return;
    importButton.disabled = true;
    const res = await attempt(() => replace ? send(schedulePath + "/rows", "PUT", { rows }) : bulkInsertApi(existing.length, rows));
    importButton.disabled = false;
    if (!res) return;
    importDialog.close();
    if (replace) {
      existing.forEach(tr => tr.remove());
      undoStack = [];
      redoStack = [];
      updateUndoButtons();
    }
    const inserted = insertRows(res.rows);
    checkRows(inserted);
    const message = `${bn(inserted.length)}টি সারি আনা হয়েছে`;
    if (replace) return toast(message);
    const action = pushUndo({ addedRowIds: inserted.map(tr => tr.dataset.rowId) });
    inserted[0].scrollIntoView({ block: "center" });
    toast(message, { action: { label: "ফেরত নিন", run: () => undo(action) } });
  });

  // ===== TITLE AND HEADER FIELDS =====
  function autosaveMeta(input, field) {
    const key = "meta-" + field;
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      if (field === "title" && !input.value.trim()) { unsavedChanges.delete(key); return; }
      unsavedChanges.add(key);
      setStatus("সংরক্ষণ হচ্ছে…", "saving");
      timer = setTimeout(() => queueSave(key, () => saveScheduleMeta({ [field]: input.value })), DEBOUNCE_MS);
    });
  }
  autosaveMeta(titleInput, "title");
  const metaInputs = Array.from(document.querySelectorAll("[data-meta]"));
  metaInputs.forEach(input => autosaveMeta(input, input.dataset.meta));

  // A schedule must have a name: put the last one back if the field is left empty.
  let lastTitle = titleInput.value;
  titleInput.addEventListener("change", () => {
    if (titleInput.value.trim()) lastTitle = titleInput.value;
    else { titleInput.value = lastTitle; titleInput.dispatchEvent(new Event("input")); }
  });

  function showMetaSummary() {
    $("metaSummary").textContent = metaInputs.map(i => i.value.trim()).filter(Boolean).join(", ");
  }
  metaInputs.forEach(input => input.addEventListener("input", showMetaSummary));

  // ===== TOOLBAR =====
  $("reloadBtn").addEventListener("click", () => {
    unsavedChanges.clear(); // the user chose the newer version
    location.reload();
  });

  $("settingsForm").addEventListener("submit", async e => {
    e.preventDefault();
    const value = Number($("rowsPerPageInput").value);
    await waitForSaves();
    if (!(await attempt(() => saveScheduleMeta({ rows_per_page: value })))) return;
    rowsPerPage = value;
    $("settingsDialog").close();
    refresh();
    toast("সংরক্ষিত হয়েছে");
  });

  // The tab opens at once (later would be blocked as a pop-up) and loads when every edit is saved.
  $("previewBtn").addEventListener("click", async () => {
    const tab = window.open("about:blank", "_blank");
    if (await ensureSaved()) { if (tab) tab.location = "/api" + schedulePath + "/preview"; }
    else tab?.close();
  });

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const pdfBtn = $("pdfBtn");
  pdfBtn.addEventListener("click", async () => {
    const label = pdfBtn.innerHTML;
    pdfBtn.disabled = true;
    pdfBtn.innerHTML = '<span class="spinner"></span>তৈরি হচ্ছে…';
    const res = await ensureSaved() && await attempt(() => send(schedulePath + "/pdf", "POST"));
    if (res) {
      const name = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1];
      download(await res.blob(), name || "schedule.pdf");
      toast("PDF ডাউনলোড হয়েছে");
    }
    pdfBtn.disabled = false;
    pdfBtn.innerHTML = label;
  });

  $("copyBtn").addEventListener("click", async () => {
    if (!(await ensureSaved())) return;
    const title = titleInput.value.slice(0, 112) + " (কপি)"; // keep within the 120-character limit
    const res = await attempt(() => send(schedulePath + "/duplicate", "POST", { title }));
    if (res) location.href = "/schedules/" + res.schedule.id;
  });

  $("exportBtn").addEventListener("click", () => {
    const csvCell = v => '"' + String(v).replace(/"/g, '""') + '"';
    const lines = [["ক্রমিক নং", ...FIELDS.map(f => f.label)], ...dataRows().map((tr, i) => [i + 1, ...FIELD_KEYS.map(col => cellInput(tr, col).value)])];
    const csv = lines.map(line => line.map(csvCell).join(",")).join("\n") + "\n";
    download(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), (titleInput.value || "schedule").replace(/[^a-zA-Z0-9\u0980-\u09FF]/g, "_") + ".csv");
  });

  // ===== START =====
  tbody.innerHTML = data.rows.map(rowHtml).join("");
  refresh();
  checkRows(dataRows());
  showMetaSummary();
  if (window.matchMedia("(max-width:900px)").matches) $("metaPanel").open = !$("metaSummary").textContent;
  else cellInput(dataRows()[0], "name").focus({ preventScroll: true }); // not on phones: it would open the keyboard
})();
