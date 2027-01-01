// Admin-only editing of the names in the Week grid cells.
// Saves go to the task sheet through the Apps Script web app (action "rotaEdit"),
// which checks on the server that the editor is an admin (Manoranjani, Nanthini, Tharsini).
import { LOGIN_ACCOUNTS, sha256Hex, extraStaffNames, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword } from "./login.js?v=vendor1";
import { ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { splitNames, dayOffInfo, personDayKind, taskLine, wholeDayHoliday, dayIso, noSundayFba, withoutFbaLine, noSundayVendor, isVendorTask } from "./parser.js?v=vendor1";

export const EDIT_ADMINS = ["Manoranjani", "Nanthini", "Tharsini"];

const edit = {
  open: false,
  week: null,
  siteId: "",
  task: "",
  dayKey: "",
  expected: "",
  selected: [],
  password: "",
  warnings: [],
  stage: "edit", // edit | confirm | saving
  message: "",
  error: "",
  support: null, // null unknown, true, false
  saved: [],
  savedRaw: "",
  status: "",
  dirtyReload: false,
  leaveFlags: [],
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

export function canEditRota(user) {
  return Boolean(user && user.role === "admin" && EDIT_ADMINS.includes(user.name));
}

function norm(text) {
  return String(text || "").replace(/\u200B/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function siteOf(week, siteId) {
  return week?.sites?.find((site) => site.id === siteId) || null;
}

function taskOf(week, siteId, taskName) {
  const site = siteOf(week, siteId);
  return site?.tasks?.find((task) => norm(task.task) === norm(taskName)) || null;
}

function cellOf(task, dayKey) {
  return task?.days?.find((day) => day.key === dayKey) || null;
}

export function editButtonHtml({ week, siteId, task, day, user }) {
  if (!canEditRota(user) || !week || week.notReady) return "";
  if (day.key === "sat" || wholeDayHoliday(week, day.key)) return "";
  const cell = cellOf(task, day.key);
  if (!cell || cell.holiday || /holiday/i.test(cell.raw || "")) return "";
  const names = cell.names || [];
  const label = names.length ? esc(names.join(", ")) : cell.leave ? "Leave" : cell.off ? esc(cell.raw || "") : '<span class="edit-empty">+ Add</span>';
  return `<button type="button" class="edit-cell" data-action="rota-edit" data-site="${esc(siteId)}" data-task="${esc(task.task)}" data-day="${esc(day.key)}" title="Change names">${label}<span class="edit-pencil" aria-hidden="true">✎</span></button>`;
}

function dayLabel(week, dayKey) {
  for (const site of week.sites || []) {
    for (const task of site.tasks || []) {
      const cell = cellOf(task, dayKey);
      if (cell?.shortLabel) return cell.shortLabel;
    }
  }
  return dayKey;
}

// Same matching idea as the Apps Script: which PER PERSON line belongs to this grid task.
const TASK_LINES = [
  [/computer 1/, ["computer 1"]],
  [/^minus\/doubt stock count/, ["minus/doubt stock count"]],
  [/computer 2/, ["computer 2"]],
  [/machine packing/, ["machine packing"]],
  [/^packing$/, ["packing"]],
  [/^others\/fba$/, ["others", "fba"]],
  [/^others$/, ["others"]],
  [/^fba$/, ["fba"]],
  [/vendor picking/, ["vendor picking"]],
  [/vendor helping/, ["vendor helping"]],
  [/^vendor$/, ["vendor"]],
  [/stock transfer/, ["stocks", "stock transfer"]],
  [/cleaning|tea making/, ["cleaning", "kitchen", "tea"]],
  [/unit 4 picking/, ["unit 4 picking"]],
  [/unit 18 to/, ["unit 18", "unit 4 move"]],
  [/location/, ["location"]],
  [/return parcel/, ["return parcel"]],
  [/bin is ready/, ["bin"]],
  [/delivery planning/, ["delivery planning"]],
  [/delivery unloading/, ["delivery unloading"]],
  [/warehouse fitting/, ["warehouse fitting", "fitting"]],
  [/^stocks\/admin$/, ["stocks/admin", "stocks admin"]],
  [/^rota$/, ["rota"]],
  [/maintenance/, ["maintenance"]],
];

function lineInfo(line) {
  const parsed = taskLine(line);
  const sites = String(parsed.sites || "");
  return { sites, text: norm(parsed.text || line) };
}

function lineMatchesTask(line, siteId, task) {
  const info = lineInfo(line);
  const shared = /Unit 3/.test(info.sites) && /F2&F3/.test(info.sites);
  if (info.sites && !shared) {
    const lineSite = /Unit 3/.test(info.sites) ? "u3" : "f2";
    if (lineSite !== siteId) return false;
  }
  const t = norm(task);
  let keys = null;
  for (const [re, list] of TASK_LINES) if (re.test(t)) { keys = list; break; }
  if (!keys) keys = [t];
  const body = info.text;
  for (const key of keys) {
    if (body === key || body.includes(key)) {
      if (key === "vendor" && /helping|picking/.test(body)) continue;
      if (key === "packing" && /machine/.test(body)) continue;
      if (key === "fba" && /^others/.test(body)) continue;
      return true;
    }
  }
  return false;
}

function lineSites(line, fallbackSite) {
  const info = lineInfo(line);
  const out = new Set();
  if (/Unit 3/.test(info.sites)) out.add("u3");
  if (/F2&F3/.test(info.sites)) out.add("f2");
  if (!out.size && fallbackSite) out.add(fallbackSite);
  return out;
}

// Tasks a person has on a day, from the PER PERSON block when present, otherwise from the grids.
function personTasksOnDay(week, personName, dayKey) {
  const person = (week.people || []).find((item) => norm(item.name) === norm(personName));
  const result = [];
  if (person && !week.fromGrid) {
    const day = person.days.find((item) => item.key === dayKey);
    for (const line of day?.lines || []) {
      if (/^(off|leave|holiday)/i.test(line.trim())) continue;
      const shown = noSundayFba(dayIso(week, dayKey)) ? withoutFbaLine(line) : line;
      if (noSundayVendor(dayIso(week, dayKey)) && isVendorTask(shown)) continue;
      if (shown) result.push({ line: shown, sites: lineSites(shown) });
    }
    return { person, day, tasks: result };
  }
  for (const site of week.sites || []) {
    for (const task of site.tasks || []) {
      const cell = cellOf(task, dayKey);
      if (cell && (cell.names || []).some((name) => norm(name) === norm(personName))) {
        result.push({ line: task.task, sites: new Set([site.id]), siteId: site.id, task: task.task });
      }
    }
  }
  return { person, day: person?.days?.find((item) => item.key === dayKey), tasks: result };
}

export function editWarnings(week, siteId, taskName, dayKey, chosen) {
  const warnings = [];
  const task = taskOf(week, siteId, taskName);
  const sundayFba = noSundayFba(dayIso(week, dayKey)) && /\bfba\b/i.test(String(taskName || "")) && !/others/i.test(String(taskName || ""));
  const before = cellOf(task, dayKey)?.names || [];
  const added = chosen.filter((name) => !before.some((b) => norm(b) === norm(name)));
  const siteLabel = siteId === "u3" ? "Unit 3" : "F2&F3";
  for (const name of added) {
    const { person, day, tasks } = personTasksOnDay(week, name, dayKey);
    if (sundayFba) warnings.push(name + ": FBA is not done on Sundays.");
    if (noSundayVendor(dayIso(week, dayKey)) && isVendorTask(taskName)) warnings.push(name + ": Vendor is not done on Sundays.");
    if (person) {
      const offKeys = dayOffInfo(person.dayOff).keys;
      const kind = day ? personDayKind(day, week, offKeys) : (offKeys.has(dayKey) ? "off" : "empty");
      if (day && day.clash === "leave") warnings.push(`${name} is on leave on this day.`);
      else if (day && day.clash === "off") warnings.push(`${name} is OFF on this day.`);
      else if (kind === "off" || (!day && offKeys.has(dayKey))) warnings.push(`${name} is OFF on this day.`);
      else if (kind === "leave") warnings.push(`${name} is on leave on this day.`);
      else if (kind === "holiday") warnings.push(`${name} is on holiday on this day.`);
    }
    const already = tasks.some((item) => item.siteId ? (item.siteId === siteId && norm(item.task) === norm(taskName)) : lineMatchesTask(item.line, siteId, taskName));
    // Suresh's fixed morning count does not count toward the 3-task limit.
    const counted = tasks.filter((item) => !/^minus\/doubt stock count$/i.test(lineInfo(item.line).text));
    const count = counted.length + (already ? 0 : 1);
    if (count > 3) warnings.push(`${name} will have ${count} tasks on this day (more than 3).`);
    const sites = new Set();
    tasks.forEach((item) => item.sites.forEach((s) => sites.add(s)));
    const otherSite = siteId === "u3" ? "f2" : "u3";
    if (sites.has(otherSite)) warnings.push(`${name} will work at both Unit 3 and F2&F3 on this day (already at ${otherSite === "u3" ? "Unit 3" : "F2&F3"}, now also ${siteLabel}).`);
  }
  return warnings;
}

function nameChoices(week, current) {
  const names = (week.people || []).map((person) => person.name).concat(extraStaffNames());
  for (const site of week.sites || []) for (const task of site.tasks || []) for (const day of task.days || []) for (const n of day.names || []) names.push(n);
  const out = [];
  for (const name of [...names, ...current]) if (name && !out.some((x) => norm(x) === norm(name))) out.push(name);
  return out.sort((a, b) => a.localeCompare(b));
}

// Names written in a cell, also when the cell mixes a name with a LEAVE/OFF line.
function cellAssignees(cell) {
  if (!cell) return [];
  const out = [];
  const add = (n) => { if (n && !out.some((x) => norm(x) === norm(n))) out.push(n); };
  (cell.names || []).forEach(add);
  for (const line of String(cell.raw || "").split(/\n+/)) splitNames(line).forEach(add);
  return out;
}

function leaveFlagged(week, dayKey, names) {
  return names.filter((name) => {
    const person = (week.people || []).find((p) => norm(p.name) === norm(name));
    const pd = person && person.days ? person.days.find((d) => d.key === dayKey) : null;
    return Boolean(pd && (pd.clash === "leave" || pd.clash === "off" || pd.leave || pd.off));
  }).map((name) => {
    const person = (week.people || []).find((p) => norm(p.name) === norm(name));
    const pd = person && person.days ? person.days.find((d) => d.key === dayKey) : null;
    const leave = pd && (pd.clash === "leave" || pd.leave);
    return name + (leave ? " is on leave" : " is off") + " on this day";
  });
}
export function openEdit({ week, siteId, task, dayKey }) {
  const taskObj = taskOf(week, siteId, task);
  const cell = cellOf(taskObj, dayKey);
  if (!taskObj || !cell) return false;
  clearTimeout(saveTimer);
  clearAutoClose();
  const current = cellAssignees(cell);
  Object.assign(edit, {
    open: true, week, siteId, task: taskObj.task, dayKey,
    expected: cell.raw || "",
    selected: [...current],
    saved: [...current],
    savedRaw: cell.raw || "",
    password: "", askPassword: false, warnings: [], stage: "edit", message: "", error: "",
    status: "", dirtyReload: false,
    leaveFlags: leaveFlagged(week, dayKey, current),
  });
  checkSupport();
  return true;
}

export function editIsOpen() {
  return edit.open;
}

function finalWeekUnavailable() {
  return edit.support === true && edit.finalWeeks === false && Boolean(edit.week) && !/\(DRAFT\)$/i.test(String(edit.week.tabName || "").trim());
}

async function checkSupport() {
  if (edit.support !== null && !finalWeekUnavailable()) return;
  try {
    const data = await jsonp({ action: "rotaEditSupport" });
    edit.support = Boolean(data && data.ok && Number(data.rotaEdit) >= 1);
    edit.finalWeeks = Boolean(data && data.finalWeeks);
  } catch {
    edit.support = false;
  }
  if (edit.open) rerenderDialog();
}

function jsonp(params) {
  const url = (ISSUES_AUDIO_URL || "").trim();
  return new Promise((resolve, reject) => {
    if (!url) { reject(new Error("no url")); return; }
    const cb = "rotaEdit" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = url + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

let rerenderDialog = () => {};
let afterSave = async () => {};
let currentUser = () => null;

export function bindEdit({ rerender, reload, user }) {
  rerenderDialog = rerender;
  afterSave = reload;
  currentUser = user;
}

export function editDialogHtml() {
  if (!edit.open) return "";
  const week = edit.week;
  const siteLabel = edit.siteId === "u3" ? "Unit 3" : "F2&F3";
  const choices = nameChoices(week, [...edit.selected, ...edit.saved]);
  const boxes = choices.map((name) => {
    const on = edit.selected.some((s) => norm(s) === norm(name));
    const flag = edit.leaveFlags.find((f) => norm(f.split(" is ")[0]) === norm(name));
    return '<label class="edit-name"><input type="checkbox" data-edit-name="' + esc(name) + '" ' + (on ? "checked" : "") + '><span class="edit-name-text">' + esc(name) + (flag ? '<small class="edit-leave-flag">' + (/on leave/.test(flag) ? "On leave" : "Day off") + "</small>" : "") + "</span></label>";
  }).join("");
  const warn = edit.warnings.length
    ? '<div class="edit-warnings"><p><strong>Please check:</strong></p><ul>' + edit.warnings.map((w) => "<li>" + esc(w) + "</li>").join("") + "</ul></div>"
    : "";
  const support = edit.support === false || finalWeekUnavailable()
    ? '<p class="edit-note">Saving is not available yet. The saved changes need a one-time update of the rota\'s Google Apps Script.</p>'
    : "";
  const statusText = edit.status === "pending" || edit.status === "saving" ? "Saving…"
    : edit.status === "saved" ? "Saved"
    : edit.status === "error" ? "" : "Changes save automatically.";
  return '<div class="edit-backdrop" data-edit-backdrop>'
    + '<div class="edit-dialog" role="dialog" aria-modal="true" aria-label="Change names">'
    + "<h3>Change names</h3>"
    + '<p class="edit-where">' + esc(siteLabel) + " · " + esc(edit.task) + " · " + esc(dayLabel(week, edit.dayKey)) + "</p>"
    + '<p class="edit-current">Now: ' + esc(edit.savedRaw || "(empty)") + "</p>"
    + (edit.leaveFlags.length ? '<p class="edit-note edit-leave-note">⚠ ' + esc(edit.leaveFlags.join("; ")) + ". They stay ticked unless you untick them.</p>" : "")
    + '<div class="edit-names edit-names-grid">' + boxes + "</div>"
    + '<p class="hint">Tick everyone who should do this task. Untick all to leave it empty.</p>'
    + passwordFieldHtml()
    + warn
    + support
    + '<p class="edit-status ' + (edit.status === "error" ? "edit-error" : edit.status === "saved" ? "edit-ok" : "") + '" role="status" aria-live="polite">' + esc(statusText) + "</p>"
    + (edit.error ? '<p class="edit-error" role="alert">' + esc(edit.error) + (edit.status === "error" ? ' <button type="button" class="ol-small" data-action="rota-edit-retry">Retry</button>' : "") + "</p>" : "")
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-action="rota-edit-cancel">Close</button></div>'
    + "</div></div>";
}
function passwordFieldHtml() {
  const user = currentUser();
  if (user && !edit.askPassword && storedAdminPassword(user.name)) return "";
  return `<label class="edit-pass">Your password <input type="password" id="edit-password" autocomplete="current-password" value="${esc(edit.password)}" ${edit.stage === "saving" ? "disabled" : ""}></label>`;
}


function sameSelection(a, b) {
  const x = (a || []).map(norm).sort();
  const y = (b || []).map(norm).sort();
  return JSON.stringify(x) === JSON.stringify(y);
}

const AUTOSAVE_MS = 900;
let saveTimer = null;
let saving = false;
let saveAgain = false;
let closeWaiters = [];

let autoCloseTimer = null;
function clearAutoClose() {
  clearTimeout(autoCloseTimer);
  autoCloseTimer = null;
}

function scheduleAutoClose() {
  clearAutoClose();
  if (!edit.open || saving || saveTimer || edit.status === "error" || edit.error) return;
  if (!edit.dirtyReload || !sameSelection(edit.selected, edit.saved)) return;
  autoCloseTimer = setTimeout(async () => {
    autoCloseTimer = null;
    if (!edit.open || saving || saveTimer || edit.status === "error" || edit.error) return;
    readDialogInputs();
    if (!sameSelection(edit.selected, edit.saved)) return;
    edit.open = false;
    await afterSave();
  }, 800);
}

function scheduleAutoSave() {
  if (!edit.open) return;
  clearAutoClose();
  clearTimeout(saveTimer);
  if (sameSelection(edit.selected, edit.saved)) {
    saveTimer = null;
    if (edit.status === "pending" || edit.status === "error") { edit.status = ""; edit.error = ""; }
    if (edit.dirtyReload && !saving) { edit.status = "saved"; scheduleAutoClose(); }
    rerenderDialog();
    return;
  }
  edit.status = "pending";
  if (edit.error && edit.status !== "error") edit.error = "";
  edit.error = "";
  rerenderDialog();
  saveTimer = setTimeout(() => { saveTimer = null; runAutoSave(); }, AUTOSAVE_MS);
}

async function runAutoSave() {
  if (saving) { saveAgain = true; return; }
  if (sameSelection(edit.selected, edit.saved)) { finishWaiters(); return; }
  saving = true;
  try { await saveNow(); } finally { saving = false; }
  if (saveAgain) {
    saveAgain = false;
    if (!sameSelection(edit.selected, edit.saved) && edit.status !== "error") { await runAutoSave(); return; }
  }
  finishWaiters();
  if (!saveTimer && (edit.status === "saved" || (edit.dirtyReload && edit.status !== "error" && sameSelection(edit.selected, edit.saved)))) scheduleAutoClose();
}

function finishWaiters() {
  const list = closeWaiters;
  closeWaiters = [];
  list.forEach((fn) => fn());
}

export function flushEditSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!saving && sameSelection(edit.selected, edit.saved)) return Promise.resolve();
  if (edit.status === "error" && !saving) return Promise.resolve();
  return new Promise((resolve) => {
    closeWaiters.push(resolve);
    runAutoSave();
  });
}

function readDialogInputs() {
  const root = document.querySelector(".edit-dialog");
  if (!root) return;
  edit.selected = [...root.querySelectorAll("[data-edit-name]")].filter((box) => box.checked).map((box) => box.dataset.editName);
  const pass = root.querySelector("#edit-password");
  if (pass) edit.password = pass.value;
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

async function fetchWeekRows(tab) {
  const { SHEET_ID } = await import("./config.js?v=audio");
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(tab)}&t=${Date.now()}`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("sheet");
  const { parseCsv } = await import("./parser.js?v=vendor1");
  return parseCsv(await response.text());
}

// Find the grid cell text in raw sheet rows (same layout rules as the Apps Script).
function rawCellText(rows, siteId, taskName, dayKey) {
  let section = "";
  let header = null;
  for (const row of rows.slice(1)) {
    const cells = (row || []).map((v) => String(v ?? "").trim());
    const token = cells[0].toLowerCase().replace(/\s+/g, "");
    if (token === "unit3") { section = "u3"; header = null; continue; }
    if (token === "f2&f3" || token === "f2f3") { section = "f2"; header = null; continue; }
    if (token === "perperson") { section = "person"; continue; }
    if ((section === "u3" || section === "f2") && /^task\s*\/\s*role$/i.test(cells[0])) {
      header = {};
      cells.slice(1).forEach((value, index) => {
        const m = value.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+\d{1,2}\b/i);
        if (m) header[m[1].slice(0, 3).toLowerCase()] = index + 1;
      });
      continue;
    }
    if (section === siteId && header && norm(cells[0]) === norm(taskName) && header[dayKey] != null) {
      return cells[header[dayKey]] || "";
    }
  }
  return null;
}

function sameNames(a, b) {
  const x = splitNames(a).map(norm).sort();
  const y = splitNames(b).map(norm).sort();
  return JSON.stringify(x) === JSON.stringify(y);
}

export async function handleEditAction(action) {
  if (action === "rota-edit-cancel") {
    clearAutoClose();
    readDialogInputs();
    await flushEditSave();
    if (!sameSelection(edit.selected, edit.saved) && edit.status === "error") { rerenderDialog(); return true; }
    const reload = edit.dirtyReload;
    edit.open = false;
    clearTimeout(saveTimer);
    clearAutoClose();
    if (reload) await afterSave();
    else rerenderDialog();
    return true;
  }
  if (action === "rota-edit-retry") {
    readDialogInputs();
    edit.error = "";
    edit.status = "pending";
    rerenderDialog();
    await runAutoSave();
    return true;
  }
  return false;
}

async function saveNow() {
  const user = currentUser();
  if (!canEditRota(user)) { edit.status = "error"; edit.error = "Only admins can change names."; rerenderDialog(); return; }
  if (edit.support === false || finalWeekUnavailable()) { edit.status = "error"; edit.error = "Saving is not available yet."; rerenderDialog(); return; }
  const target = [...edit.selected];
  if (noSundayVendor(dayIso(edit.week, edit.dayKey)) && isVendorTask(edit.task)) {
    const current = [...(edit.saved || []), ...splitNames(edit.expected || "")].map(norm);
    if (target.some((name) => !current.includes(norm(name)))) {
      edit.status = "error";
      edit.error = "Vendor is not done on Sundays. Remove the added Sunday names.";
      finishWaiters();
      rerenderDialog();
      return;
    }
  }
  edit.warnings = editWarnings(edit.week, edit.siteId, edit.task, edit.dayKey, target);
  const usedStored = !edit.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : edit.password;
  if (!typed) {
    edit.status = "error";
    edit.askPassword = true;
    edit.error = "Enter your password, then tap Retry.";
    rerenderDialog();
    return;
  }
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    edit.askPassword = true;
    edit.password = "";
    edit.status = "error";
    edit.error = usedStored ? "Your saved password was not accepted. Enter your password again, then tap Retry." : "Wrong password.";
    rerenderDialog();
    return;
  }
  if (!usedStored && typed) rememberAdminPassword(user.name, typed);
  edit.status = "saving";
  edit.stage = "saving";
  edit.error = "";
  rerenderDialog();
  const body = {
    action: "rotaEdit", admin: user.name, auth,
    tab: edit.week.tabName, site: edit.siteId, task: edit.task, day: edit.dayKey,
    names: target, expected: edit.expected,
  };
  try {
    await fetch(ISSUES_AUDIO_URL, {
      method: "POST", mode: "no-cors", cache: "no-store",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
  } catch {
    edit.stage = "edit";
    edit.status = "error";
    edit.error = "Could not reach the sheet. Check the internet and tap Retry.";
    rerenderDialog();
    return;
  }
  let after = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const rows = await fetchWeekRows(edit.week.tabName);
      after = rawCellText(rows, edit.siteId, edit.task, edit.dayKey);
      if (after != null && sameNames(after, target.join(", "))) break;
    } catch { /* retry */ }
  }
  edit.stage = "edit";
  if (after != null && sameNames(after, target.join(", "))) {
    edit.expected = after.trim();
    edit.savedRaw = after.trim();
    edit.saved = [...target];
    const shown = cellOf(taskOf(edit.week, edit.siteId, edit.task), edit.dayKey);
    if (shown) {
      shown.raw = after.trim();
      shown.names = [...target];
      shown.leave = false;
      shown.off = false;
    }
    edit.status = sameSelection(edit.selected, edit.saved) ? "saved" : "pending";
    edit.dirtyReload = true;
  } else if (after != null && after.trim() !== String(edit.expected || "").trim()) {
    edit.expected = after.trim();
    edit.savedRaw = after.trim();
    edit.saved = cellAssignees({ raw: after, names: [] });
    edit.status = "error";
    edit.error = "This cell was changed by someone else. Close, refresh and try again.";
    edit.dirtyReload = true;
  } else {
    edit.status = "error";
    edit.error = (edit.support === false || finalWeekUnavailable())
      ? "Saving is not available yet."
      : "Not saved. Tap Retry, or check that the rota's Google Apps Script is up to date.";
    if (usedStored && !(edit.support === false || finalWeekUnavailable())) {
      forgetAdminPassword();
      edit.askPassword = true;
      edit.error = "Not saved. If your password was changed, enter it again and tap Retry.";
    }
  }
  rerenderDialog();
}
export function editDialogChanged() {
  if (!edit.open) return;
  readDialogInputs();
  edit.warnings = editWarnings(edit.week, edit.siteId, edit.task, edit.dayKey, edit.selected);
  scheduleAutoSave();
}

document.addEventListener("change", (event) => {
  if (event.target.closest && event.target.closest(".edit-dialog [data-edit-name]")) editDialogChanged();
});

// The dialog lives outside #app, so it handles its own button clicks.
document.addEventListener("click", (event) => {
  const button = event.target.closest && event.target.closest("#edit-root [data-action]");
  if (!button) return;
  handleEditAction(button.dataset.action);
});
