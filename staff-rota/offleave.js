// Staff offs & leave: the "Staff offs & leave" tab is the single source of truth for weekly day offs
// and leave. This module reads it, applies it to the loaded weeks for display, and (admins only)
// shows the "Staff off & leave" editor. Saves go through the Apps Script web app (action "offLeaveSave").
import { SHEET_ID, ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { LOGIN_ACCOUNTS, sha256Hex, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword, extraStaffNames } from "./login.js?v=vendor1";
import { parseCsv, canonicalName, splitNames, wholeDayHoliday } from "./parser.js?v=vendor1";

export const OFF_LEAVE_TAB = "Staff offs & leave";
export const OFF_LEAVE_ADMINS = ["Manoranjani", "Nanthini", "Tharsini"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const SHORT = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const FULL = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const PICK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

export function canEditOffLeave(user) {
  return Boolean(user && user.role === "admin" && OFF_LEAVE_ADMINS.includes(user.name));
}

export function addDaysIso(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextMondayIso(todayIso) {
  const dow = (new Date(todayIso + "T00:00:00Z").getUTCDay() + 6) % 7; // Mon = 0
  return addDaysIso(todayIso, 7 - dow);
}

function isoOf(value) {
  const text = String(value ?? "").trim().replace(/^'/, "");
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = text.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return "";
}

function dayKeys(text) {
  const out = [];
  String(text || "").split(/\s*,\s*|\s*\/\s*|\s+and\s+|\s+/i).forEach((part) => {
    const k = part.trim().slice(0, 3).toLowerCase();
    if (DAYS.includes(k) && k !== "sat" && !out.includes(k)) out.push(k);
  });
  return DAYS.filter((k) => out.includes(k));
}

export function daysText(keys, full = false) {
  return (keys || []).map((k) => (full ? FULL[k] : SHORT[k])).join(", ");
}

export function shortDate(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y) return "";
  return d + " " + MONTHS[m - 1] + " " + y;
}

function leaveLabel(l) {
  const a = shortDate(l.from).replace(/ \d{4}$/, "");
  const b = shortDate(l.to || l.from).replace(/ \d{4}$/, "");
  if (l.from === (l.to || l.from)) return "Leave " + a;
  const sameMonth = l.from.slice(0, 7) === (l.to || "").slice(0, 7);
  return "Leave " + (sameMonth ? String(Number(l.from.slice(8))) : a) + " – " + b;
}

// rows: CSV rows of the tab. Returns null when the rows are not this tab (gviz falls back to the first tab).
export function parseOffLeaveRows(rows) {
  if (!rows || !rows.length || String(rows[0]?.[0] || "").trim().toLowerCase() !== "staff offs & leave") return null;
  const weekly = [];
  const leave = [];
  let block = "";
  rows.forEach((row, index) => {
    const cells = (row || []).map((v) => String(v ?? "").trim());
    const a = cells[0].toLowerCase().replace(/\s+/g, " ");
    if (a === "weekly off") { block = "weekly"; return; }
    if (a === "leave") { block = "leave"; return; }
    if (!a || a === "name") return;
    const name = canonicalName(cells[0]) || cells[0];
    if (block === "weekly") weekly.push({ row: index + 1, name, days: dayKeys(cells[1]), from: isoOf(cells[2]), note: cells[3] || "" });
    else if (block === "leave") leave.push({ row: index + 1, name, from: isoOf(cells[1]), to: isoOf(cells[2]) || isoOf(cells[1]), note: cells[3] || "" });
  });
  return { weekly, leave };
}

let data = null; // {weekly, leave} or null when the tab is missing / unreadable

export function offLeaveData() {
  return data;
}

export function setOffLeaveData(next) {
  data = next;
}

export async function loadOffLeave() {
  const url = "https://docs.google.com/spreadsheets/d/" + SHEET_ID + "/gviz/tq?tqx=out:csv&headers=0&sheet=" + encodeURIComponent(OFF_LEAVE_TAB) + "&t=" + Date.now();
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return data;
    const parsed = parseOffLeaveRows(parseCsv(await response.text()));
    if (parsed) data = parsed;
  } catch { /* keep the last copy */ }
  return data;
}

function sameName(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

// Weekly off days in force for a person on a date, or null if the person has no row.
export function weeklyOffOn(name, iso, source = data) {
  if (!source) return null;
  let best = null;
  for (const row of source.weekly) {
    if (!sameName(row.name, name)) continue;
    if (row.from && iso && row.from > iso) continue;
    if (!best || (row.from || "") > (best.from || "") || ((row.from || "") === (best.from || "") && row.row > best.row)) best = row;
  }
  return best ? best.days : null;
}

export function leaveOn(name, iso, source = data) {
  if (!source || !iso) return null;
  return source.leave.find((l) => sameName(l.name, name) && l.from && iso >= l.from && iso <= (l.to || l.from)) || null;
}

function isStatusLine(line) {
  return /^(off|leave|holiday.*)$/i.test(String(line || "").trim());
}

function taskLines(day) {
  return (day?.lines || []).filter((line) => !isStatusLine(line));
}

// Grid tasks a person has on a day (site grids), used for clashes when PER PERSON is blank.
function gridTasksFor(week, name, dayKey) {
  const out = [];
  for (const site of week.sites || []) {
    for (const task of site.tasks || []) {
      const cell = task.days.find((d) => d.key === dayKey);
      if (!cell || cell.holiday || cell.off || cell.leave) continue;
      if ((cell.names || []).some((n) => sameName(canonicalName(n) || n, name))) out.push({ site: site.label, task: task.task });
    }
  }
  return out;
}

function lineLabel(line) {
  return String(line || "").trim();
}

// Apply the tab to one parsed week (display only; the sheet is changed by the Apps Script on save).
export function applyOffLeaveToWeek(week, source = data) {
  if (!week || !source || week.notReady) return week;
  if (!week.olBase) {
    week.olBase = {
      people: (week.people || []).map((p) => ({ dayOff: p.dayOff, days: p.days.map((d) => ({ raw: d.raw, off: d.off, leave: d.leave, lines: [...(d.lines || [])] })) })),
    };
  }
  (week.people || []).forEach((person, pi) => {
    const base = week.olBase.people[pi];
    if (!base) return;
    person.dayOff = base.dayOff;
    person.days.forEach((day, di) => {
      const b = base.days[di];
      if (!b) return;
      day.raw = b.raw; day.off = b.off; day.leave = b.leave; day.lines = [...b.lines];
      day.clash = "";
    });
    const known = source.weekly.some((w) => sameName(w.name, person.name)) || source.leave.some((l) => sameName(l.name, person.name));
    if (!known) return;
    const offKeys = new Set();
    const leaves = [];
    for (const day of person.days) {
      if (day.key === "sat" || !day.iso) continue;
      const holiday = day.holiday || /^holiday/i.test(day.raw || "") || wholeDayHoliday(week, day.key);
      const leave = leaveOn(person.name, day.iso, source);
      const offs = weeklyOffOn(person.name, day.iso, source);
      const isOff = Boolean(offs && offs.includes(day.key));
      if (isOff) offKeys.add(day.key);
      if (leave && !leaves.some((l) => l.from === leave.from && l.to === leave.to)) leaves.push(leave);
      if (holiday) continue;
      const tasks = taskLines(day);
      if (tasks.length) {
        if (leave || isOff) {
          day.clash = leave ? "leave" : "off";
          day.clashTasks = tasks.map(lineLabel);
        }
        continue;
      }
      const grid = gridTasksFor(week, person.name, day.key);
      if (grid.length && !day.off && !day.leave) {
        if (leave || isOff) {
          day.clash = leave ? "leave" : "off";
          day.clashTasks = grid.map((g) => g.site + " " + g.task);
        }
        continue;
      }
      if (leave) {
        day.leave = true; day.off = false; day.lines = ["LEAVE"]; day.raw = "LEAVE";
      } else if (isOff) {
        day.off = true; day.leave = false; day.lines = []; day.raw = "OFF";
      } else if (day.off || day.leave) {
        day.off = false; day.leave = false; day.lines = []; day.raw = "";
      }
    }
    // Day off column: Sat + weekly offs in this week + holiday notes from the sheet + leave notes.
    const holidayNotes = String(base.dayOff || "").split(/\n+/).map((l) => l.trim()).filter((l) => /holiday/i.test(l));
    person.dayOff = ["Sat", ...DAYS.filter((k) => offKeys.has(k)).map((k) => SHORT[k]), ...holidayNotes, ...leaves.map(leaveLabel)].join("\n");
  });
  return week;
}

export function applyOffLeaveToWeeks(weeks) {
  (weeks || []).forEach((week) => applyOffLeaveToWeek(week));
}

// Clash flags for the site Week grids: names shown on a day the person is off or on leave.
export function gridClashNames(week, dayKey, names) {
  if (!data || !week) return [];
  const day = (week.people || []).flatMap((p) => p.days).find((d) => d.key === dayKey);
  const iso = day?.iso || "";
  if (!iso || dayKey === "sat" || wholeDayHoliday(week, dayKey)) return [];
  return (names || []).filter((n) => {
    const name = canonicalName(n) || n;
    if (leaveOn(name, iso)) return true;
    const offs = weeklyOffOn(name, iso);
    return Boolean(offs && offs.includes(dayKey));
  });
}

export function clashNoteHtml(day) {
  if (!day || !day.clash) return "";
  return '<small class="clash-note">⚠ ' + (day.clash === "leave" ? "On leave" : "Day off") + " – reassign</small>";
}

// ---- Admin editor -----------------------------------------------------------
const ui = {
  open: false,
  support: null, // null unknown, true, false
  mode: "", // "" | weekly | leave
  person: "",
  days: [],
  from: "",
  leaveOriginal: null,
  leaveName: "",
  leaveFrom: "",
  leaveTo: "",
  leaveNote: "",
  confirmDelete: false,
  password: "",
  stage: "edit", // edit | saving
  error: "",
  message: "",
  weeklyStatus: "",
  savedDays: [],
  savedFrom: "",
  clashes: null,
  weeks: [],
};

let rerenderPanel = () => {};
let reloadPage = async () => {};
let currentUser = () => null;
let loadedWeeks = () => [];
let todayIso = () => new Date().toISOString().slice(0, 10);

export function bindOffLeave({ rerender, reload, user, weeks, today }) {
  rerenderPanel = rerender;
  reloadPage = reload;
  currentUser = user;
  loadedWeeks = weeks;
  todayIso = today;
}

export function offLeaveButtonHtml(user) {
  if (!canEditOffLeave(user)) return "";
  return '<button type="button" class="ghost" data-action="offleave-open">Staff off &amp; leave</button>';
}

export function offLeaveIsOpen() {
  return ui.open;
}

function staffNames() {
  const names = [];
  const add = (n) => { if (n && !names.some((x) => sameName(x, n))) names.push(n); };
  (data?.weekly || []).forEach((w) => add(w.name));
  (data?.leave || []).forEach((l) => add(l.name));
  (loadedWeeks() || []).forEach((week) => (week.people || []).forEach((p) => add(p.name)));
  extraStaffNames().forEach(add);
  return names.sort((a, b) => a.localeCompare(b));
}

function openPanel() {
  if (!canEditOffLeave(currentUser())) return;
  Object.assign(ui, { open: true, mode: "", error: "", message: "", clashes: null, password: "", askPassword: false, stage: "edit", confirmDelete: false });
  checkSupport();
  rerenderPanel();
}

async function checkSupport() {
  try {
    const res = await jsonp({ action: "rotaEditSupport" });
    ui.support = Boolean(res && res.ok && Number(res.offLeave) >= 1);
  } catch {
    ui.support = false;
  }
  if (ui.open) rerenderPanel();
}

function jsonp(params) {
  const url = (ISSUES_AUDIO_URL || "").trim();
  return new Promise((resolve, reject) => {
    if (!url) { reject(new Error("no url")); return; }
    const cb = "offLeave" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (payload) => { cleanup(); resolve(payload); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = url + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

function currentOffText(name) {
  const days = weeklyOffOn(name, todayIso());
  return days ? (daysText(days, true) || "No weekly off") : "Not set";
}

function upcomingChanges(name) {
  if (!data) return [];
  return data.weekly.filter((w) => sameName(w.name, name) && w.from && w.from > todayIso())
    .sort((a, b) => a.from.localeCompare(b.from));
}

let staffButton = () => "";
export function setStaffButton(fn) { staffButton = fn; }

export function offLeavePanelHtml() {
  if (!ui.open) return "";
  const names = staffNames();
  const disabled = ui.stage === "saving" ? "disabled" : "";
  const weeklyRows = names.map((name) => {
    const future = upcomingChanges(name).map((w) => '<small class="ol-future">From ' + esc(shortDate(w.from)) + ": " + esc(daysText(w.days) || "No weekly off") + "</small>").join("");
    const editing = ui.mode === "weekly" && sameName(ui.person, name);
    return '<tr class="' + (editing ? "ol-editing" : "") + '"><th>' + esc(name) + "</th><td>" + esc(currentOffText(name)) + future + '</td><td><button type="button" class="ol-small" data-ol="weekly" data-name="' + esc(name) + '" ' + disabled + ">Change</button></td></tr>";
  }).join("");
  const leaveRows = (data?.leave || []).slice().sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name)).map((l) => {
    const ended = (l.to || l.from) < todayIso();
    return '<tr class="' + (ended ? "ol-ended" : "") + '"><th>' + esc(l.name) + "</th><td>" + esc(shortDate(l.from)) + " – " + esc(shortDate(l.to || l.from)) + (l.note ? '<small class="ol-future">' + esc(l.note) + "</small>" : "") + (ended ? '<small class="ol-future">Ended</small>' : "") + '</td><td><button type="button" class="ol-small" data-ol="leave-edit" data-row="' + l.row + '" ' + disabled + '>Edit</button> <button type="button" class="ol-small ol-danger" data-ol="leave-delete" data-row="' + l.row + '" ' + disabled + ">Delete</button></td></tr>";
  }).join("");
  const support = ui.support === false
    ? '<p class="edit-note">Saving is not available yet. It needs a one-time update of the rota\'s Google Apps Script.</p>'
    : "";
  const missing = !data ? '<p class="edit-note">The "Staff offs &amp; leave" tab could not be read. Refresh and try again.</p>' : "";
  return '<div class="edit-backdrop ol-backdrop" data-ol-backdrop>'
    + '<div class="edit-dialog ol-dialog" role="dialog" aria-modal="true" aria-label="Staff off &amp; leave">'
    + "<h3>Staff off &amp; leave</h3>"
    + '<p class="edit-note">Saturday is off for everyone. Changes show on the page for every week shown, and the week tabs\' Per person cells are updated. Tasks are not moved; clashes are listed after saving.</p>'
    + missing
    + "<h4>Weekly off</h4>"
    + '<div class="week-scroll"><table class="grid-table ol-table"><thead><tr><th>Name</th><th>Weekly off</th><th></th></tr></thead><tbody>' + weeklyRows + "</tbody></table></div>"
    + (ui.mode === "weekly" ? weeklyFormHtml(disabled) : "")
    + '<h4>Leave</h4>'
    + (leaveRows ? '<div class="week-scroll"><table class="grid-table ol-table"><thead><tr><th>Name</th><th>Dates</th><th></th></tr></thead><tbody>' + leaveRows + "</tbody></table></div>" : '<p class="hint">No leave entered.</p>')
    + (ui.mode === "leave" || ui.mode === "leave-delete" ? "" : '<p><button type="button" class="ol-small" data-ol="leave-add" ' + disabled + ">+ Add leave</button></p>")
    + (ui.mode === "leave" ? leaveFormHtml(disabled) : "")
    + (ui.mode === "leave-delete" ? deleteFormHtml(disabled) : "")
    + staffButton()
    + support
    + (ui.error ? '<p class="edit-error" role="alert">' + esc(ui.error) + "</p>" : "")
    + (ui.message ? '<p class="edit-ok" role="status">' + esc(ui.message) + "</p>" : "")
    + clashHtml()
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-ol="close">Close</button></div>'
    + "</div></div>";
}

function clashHtml() {
  if (!ui.clashes) return "";
  if (!ui.clashes.length) return '<p class="hint">No clashes: nobody has tasks on the new off or leave days.</p>';
  return '<div class="edit-warnings ol-clashes"><p><strong>Clashes – these tasks are on a day off or leave. Reassign them with the edit option on the Week grid:</strong></p><ul>'
    + ui.clashes.map((c) => "<li>" + esc(c.person) + " · " + esc(c.weekLabel || c.week) + " · " + esc(c.day) + " · " + esc(c.reason) + " · " + esc(c.task) + "</li>").join("")
    + "</ul></div>";
}

function passwordHtml(disabled) {
  const me = currentUser();
  if (me && !ui.askPassword && storedAdminPassword(me.name)) return "";
  return '<label class="edit-pass">Your password <input type="password" id="ol-password" autocomplete="current-password" value="' + esc(ui.password) + '" ' + disabled + "></label>";
}

function saveButtonsHtml(disabled, action) {
  const blocked = ui.support === false;
  return '<div class="edit-actions"><button type="button" class="edit-cancel" data-ol="form-cancel" ' + disabled + '>Cancel</button>'
    + '<button type="button" class="edit-save" data-ol="' + action + '" ' + (disabled || blocked ? "disabled" : "") + ">" + (ui.stage === "saving" ? "Saving…" : blocked ? "Save (not available yet)" : "Save") + "</button></div>";
}

function weeklyStatusHtml() {
  const st = ui.weeklyStatus;
  const text = st === "pending" || st === "saving" ? "Saving…" : st === "saved" ? "Saved" : st === "error" ? "" : "Changes save automatically.";
  return '<p class="edit-status ' + (st === "saved" ? "edit-ok" : "") + '" role="status" aria-live="polite">' + esc(text) + "</p>"
    + (st === "error" ? '<p><button type="button" class="ol-small" data-ol="weekly-retry">Retry</button></p>' : "");
}

function weeklyFormHtml(disabled) {
  const boxes = PICK_DAYS.map((k) => '<label class="edit-name"><input type="checkbox" data-ol-day="' + k + '" ' + (ui.days.includes(k) ? "checked" : "") + " " + disabled + "> " + FULL[k] + "</label>").join("");
  return '<div class="ol-form"><h4>Change weekly off: ' + esc(ui.person) + "</h4>"
    + '<p class="edit-current">Now: ' + esc(currentOffText(ui.person)) + "</p>"
    + '<div class="edit-names">' + boxes + "</div>"
    + '<p class="hint">Tick every weekly day off. Leave all unticked for no weekly off (Saturday stays off).</p>'
    + '<label class="ol-field">From date <input type="date" id="ol-from" value="' + esc(ui.from) + '" ' + disabled + "></label>"
    + passwordHtml(disabled)
    + weeklyStatusHtml()
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-ol="form-cancel">Done</button></div>'
    + "</div>";
}

function leaveFormHtml(disabled) {
  const options = staffNames().map((n) => '<option value="' + esc(n) + '" ' + (sameName(n, ui.leaveName) ? "selected" : "") + ">" + esc(n) + "</option>").join("");
  return '<div class="ol-form"><h4>' + (ui.leaveOriginal ? "Edit leave" : "Add leave") + "</h4>"
    + '<label class="ol-field">Name <select id="ol-leave-name" ' + disabled + ">" + options + "</select></label>"
    + '<label class="ol-field">From <input type="date" id="ol-leave-from" value="' + esc(ui.leaveFrom) + '" ' + disabled + "></label>"
    + '<label class="ol-field">To <input type="date" id="ol-leave-to" value="' + esc(ui.leaveTo) + '" ' + disabled + "></label>"
    + '<label class="ol-field">Note (optional) <input type="text" id="ol-leave-note" maxlength="200" value="' + esc(ui.leaveNote) + '" ' + disabled + "></label>"
    + passwordHtml(disabled)
    + saveButtonsHtml(disabled, "leave-save")
    + "</div>";
}

function deleteFormHtml(disabled) {
  const l = ui.leaveOriginal;
  if (!l) return "";
  return '<div class="ol-form"><h4>Delete leave</h4>'
    + '<p class="edit-current">' + esc(l.name) + ": " + esc(shortDate(l.from)) + " – " + esc(shortDate(l.to || l.from)) + "</p>"
    + passwordHtml(disabled)
    + saveButtonsHtml(disabled, "leave-delete-save")
    + "</div>";
}

function readForm() {
  const root = document.querySelector(".ol-dialog");
  if (!root) return;
  if (ui.mode === "weekly") {
    ui.days = [...root.querySelectorAll("[data-ol-day]")].filter((b) => b.checked).map((b) => b.dataset.olDay);
    const from = root.querySelector("#ol-from");
    if (from) ui.from = from.value;
  }
  if (ui.mode === "leave") {
    const n = root.querySelector("#ol-leave-name");
    const f = root.querySelector("#ol-leave-from");
    const t = root.querySelector("#ol-leave-to");
    const note = root.querySelector("#ol-leave-note");
    if (n) ui.leaveName = n.value;
    if (f) ui.leaveFrom = f.value;
    if (t) ui.leaveTo = t.value;
    if (note) ui.leaveNote = note.value;
  }
  const pass = root.querySelector("#ol-password");
  if (pass) ui.password = pass.value;
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

function weekLabelOf(tab) {
  const m = String(tab || "").match(/(\d{2})\.(\d{2})\.(\d{4})\s*-\s*(\d{2})\.(\d{2})/);
  if (!m) return tab;
  return Number(m[1]) + " " + MONTHS[Number(m[2]) - 1] + " – " + Number(m[4]) + " " + MONTHS[Number(m[5]) - 1];
}

// Clashes computed on the page from the loaded weeks (the POST reply cannot be read by the browser).
function computeClashes(names, notBefore) {
  const out = [];
  for (const week of loadedWeeks() || []) {
    if (!week || week.notReady) continue;
    for (const person of week.people || []) {
      if (!names.some((n) => sameName(n, person.name))) continue;
      for (const day of person.days || []) {
        if (!day.clash || !day.iso) continue;
        if (notBefore && day.iso < notBefore) continue;
        out.push({ person: person.name, week: week.tabName, weekLabel: weekLabelOf(week.tabName), day: day.shortLabel || day.label, reason: day.clash === "leave" ? "Leave" : "Day off", task: (day.clashTasks || taskLines(day)).join("; ") });
      }
    }
  }
  return out;
}

function signature() {
  if (!data) return "";
  return JSON.stringify([data.weekly.map((w) => [w.name, w.days.join(","), w.from]), data.leave.map((l) => [l.name, l.from, l.to, l.note])]);
}


const WEEKLY_AUTOSAVE_MS = 900;
let weeklyTimer = null;
let weeklySaving = false;
let weeklyWasSaved = false;
let weeklyAgain = false;
let weeklyWaiters = [];

function weeklyKey(days, from) {
  return DAYS.filter((k) => (days || []).includes(k)).join(",") + "|" + String(from || "");
}

function weeklyChanged() {
  return ui.mode === "weekly" && weeklyKey(ui.days, ui.from) !== weeklyKey(ui.savedDays, ui.savedFrom);
}

let weeklyCloseTimer = null;
function clearWeeklyClose() {
  clearTimeout(weeklyCloseTimer);
  weeklyCloseTimer = null;
}

function scheduleWeeklyClose() {
  clearWeeklyClose();
  if (!ui.open || ui.mode !== "weekly" || weeklySaving || weeklyTimer || ui.weeklyStatus !== "saved" || ui.error || weeklyChanged()) return;
  weeklyCloseTimer = setTimeout(() => {
    weeklyCloseTimer = null;
    if (!ui.open || ui.mode !== "weekly" || weeklySaving || weeklyTimer || ui.weeklyStatus !== "saved" || ui.error) return;
    readForm();
    if (weeklyChanged()) return;
    ui.mode = "";
    ui.weeklyStatus = "";
    ui.message = "Saved to the task sheet.";
    rerenderPanel();
  }, 800);
}

function scheduleWeeklySave() {
  if (ui.mode !== "weekly") return;
  clearWeeklyClose();
  clearTimeout(weeklyTimer);
  if (!weeklyChanged()) {
    weeklyTimer = null;
    if (ui.weeklyStatus === "pending") ui.weeklyStatus = "";
    if (weeklyWasSaved && !weeklySaving) { ui.weeklyStatus = "saved"; scheduleWeeklyClose(); }
    rerenderPanel();
    finishWeeklyWaiters();
    return;
  }
  ui.weeklyStatus = "pending";
  ui.error = "";
  rerenderPanel();
  weeklyTimer = setTimeout(() => { weeklyTimer = null; runWeeklySave(); }, WEEKLY_AUTOSAVE_MS);
}

async function runWeeklySave() {
  if (weeklySaving) { weeklyAgain = true; return; }
  if (!weeklyChanged()) { finishWeeklyWaiters(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ui.from)) {
    ui.weeklyStatus = "error";
    ui.error = "Choose a from date.";
    rerenderPanel();
    finishWeeklyWaiters();
    return;
  }
  weeklySaving = true;
  const days = DAYS.filter((k) => ui.days.includes(k));
  const person = ui.person;
  const from = ui.from;
  ui.weeklyStatus = "saving";
  try {
    await save({ op: "weeklyOff", name: person, days, from },
      () => { const d = weeklyOffOn(person, from); return Boolean(d) && d.join(",") === days.join(","); },
      [person], from, true);
  } finally {
    weeklySaving = false;
  }
  if (ui.weeklyStatus === "saved") {
    ui.savedDays = [...days];
    ui.savedFrom = from;
    weeklyWasSaved = true;
  }
  if (weeklyAgain) {
    weeklyAgain = false;
    if (weeklyChanged() && ui.weeklyStatus !== "error") { await runWeeklySave(); return; }
  }
  finishWeeklyWaiters();
  scheduleWeeklyClose();
}

function finishWeeklyWaiters() {
  const list = weeklyWaiters;
  weeklyWaiters = [];
  list.forEach((fn) => fn());
}

function flushWeeklySave() {
  clearTimeout(weeklyTimer);
  weeklyTimer = null;
  if (!weeklySaving && !weeklyChanged()) return Promise.resolve();
  if (ui.weeklyStatus === "error" && !weeklySaving) return Promise.resolve();
  return new Promise((resolve) => {
    weeklyWaiters.push(resolve);
    runWeeklySave();
  });
}

if (typeof document !== "undefined") {
  const onWeeklyInput = (event) => {
    const el = event.target;
    if (!el || ui.mode !== "weekly") return;
    if (!(el.matches && (el.matches("[data-ol-day]") || el.id === "ol-from"))) return;
    if (event.type === "change" && el.id === "ol-from" && !el.value) return;
    readForm();
    scheduleWeeklySave();
  };
  document.addEventListener("change", onWeeklyInput);
}

async function save(body, expect, names, notBefore, keepOpen = false) {
  const user = currentUser();
  if (!canEditOffLeave(user)) { ui.error = "Only admins can change offs and leave."; if (keepOpen) ui.weeklyStatus = "error"; rerenderPanel(); return; }
  if (ui.support === false) { ui.error = "Saving is not available yet."; if (keepOpen) ui.weeklyStatus = "error"; rerenderPanel(); return; }
  let usedStored = !ui.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : ui.password;
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    ui.askPassword = true;
    ui.password = "";
    ui.error = usedStored ? "Your saved password was not accepted. Enter your password again." : (typed ? "Wrong password." : "Enter your password, then tap Retry.");
    if (keepOpen) ui.weeklyStatus = "error";
    rerenderPanel();
    return;
  }
  if (!usedStored && typed) rememberAdminPassword(user.name, typed);
  ui.stage = "saving";
  ui.error = "";
  ui.message = "";
  ui.clashes = null;
  rerenderPanel();
  const before = signature();
  try {
    await fetch(ISSUES_AUDIO_URL, {
      method: "POST",
      mode: "no-cors",
      cache: "no-store",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...body, action: "offLeaveSave", admin: user.name, auth }),
    });
  } catch {
    ui.stage = "edit";
    ui.error = "Could not reach the sheet. Check the internet and try again.";
    if (keepOpen) ui.weeklyStatus = "error";
    rerenderPanel();
    return;
  }
  let ok = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await loadOffLeave();
    if (expect()) { ok = true; break; }
  }
  ui.stage = "edit";
  ui.password = "";
  if (ok) {
    if (!keepOpen) ui.mode = "";
    ui.message = keepOpen ? "" : "Saved to the task sheet.";
    if (keepOpen) ui.weeklyStatus = "saved";
    await reloadPage();
    ui.clashes = computeClashes(names, notBefore);
  } else {
    if (keepOpen) ui.weeklyStatus = "error";
    ui.error = ui.support === false ? "Saving is not available yet." : "Not saved. Please try again, or check that the rota's Google Apps Script is up to date.";
    if (usedStored && ui.support !== false) {
      forgetAdminPassword();
      ui.askPassword = true;
      ui.error = "Not saved. If your password was changed, enter it again and retry.";
    }
  }
  rerenderPanel();
}

export async function handleOffLeaveAction(button) {
  const action = button.dataset.ol || button.dataset.action;
  if (action === "offleave-open") { openPanel(); return true; }
  if (!ui.open) return false;
  if (action === "close") {
    readForm();
    await flushWeeklySave();
    if (weeklyChanged() && ui.weeklyStatus === "error") { rerenderPanel(); return true; }
    const saved = Boolean(ui.message);
    ui.open = false;
    rerenderPanel();
    if (saved) await reloadPage();
    return true;
  }
  if (ui.stage === "saving") return true;
  if (["leave-add", "leave-edit", "leave-delete"].includes(action)) {
    clearWeeklyClose();
    readForm();
    if (weeklyChanged()) {
      await flushWeeklySave();
      if (weeklyChanged()) { rerenderPanel(); return true; }
    }
  }
  readForm();
  const rowOf = () => (data?.leave || []).find((l) => String(l.row) === String(button.dataset.row)) || null;
  if (action === "weekly") {
    clearWeeklyClose();
    if (weeklyChanged()) { await flushWeeklySave(); if (weeklyChanged()) { rerenderPanel(); return true; } }
    weeklyWasSaved = false;
    ui.mode = "weekly";
    ui.weeklyStatus = "";
    ui.person = button.dataset.name;
    const from = nextMondayIso(todayIso());
    ui.from = from;
    ui.days = [...(weeklyOffOn(ui.person, from) || [])];
    ui.savedDays = [...ui.days];
    ui.savedFrom = from;
    ui.error = ""; ui.message = ""; ui.clashes = null;
  } else if (action === "leave-add") {
    Object.assign(ui, { mode: "leave", leaveOriginal: null, leaveName: staffNames()[0] || "", leaveFrom: "", leaveTo: "", leaveNote: "", error: "", message: "", clashes: null });
  } else if (action === "leave-edit") {
    const l = rowOf();
    if (!l) return true;
    Object.assign(ui, { mode: "leave", leaveOriginal: { name: l.name, from: l.from, to: l.to }, leaveName: l.name, leaveFrom: l.from, leaveTo: l.to, leaveNote: l.note, error: "", message: "", clashes: null });
  } else if (action === "leave-delete") {
    const l = rowOf();
    if (!l) return true;
    Object.assign(ui, { mode: "leave-delete", leaveOriginal: { name: l.name, from: l.from, to: l.to }, error: "", message: "", clashes: null });
  } else if (action === "form-cancel") {
    clearWeeklyClose();
    await flushWeeklySave();
    if (weeklyChanged() && ui.weeklyStatus === "error") { rerenderPanel(); return true; }
    ui.mode = "";
    ui.error = "";
    ui.weeklyStatus = "";
  } else if (action === "weekly-retry") {
    ui.error = "";
    ui.weeklyStatus = "pending";
    await runWeeklySave();
    return true;
  } else if (action === "weekly-save") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ui.from)) { ui.error = "Choose a from date."; rerenderPanel(); return true; }
    const days = DAYS.filter((k) => ui.days.includes(k));
    const person = ui.person;
    const from = ui.from;
    await save({ op: "weeklyOff", name: person, days, from },
      () => { const d = weeklyOffOn(person, from); return Boolean(d) && d.join(",") === days.join(","); },
      [person], from);
    return true;
  } else if (action === "leave-save") {
    if (!ui.leaveName || !ui.leaveFrom) { ui.error = "Choose a name and a from date."; rerenderPanel(); return true; }
    const to = ui.leaveTo || ui.leaveFrom;
    if (to < ui.leaveFrom) { ui.error = "The leave end date is before the start date."; rerenderPanel(); return true; }
    const original = ui.leaveOriginal;
    const name = ui.leaveName, from = ui.leaveFrom, note = ui.leaveNote;
    const names = [name, ...(original ? [original.name] : [])];
    await save({ op: "leaveSave", name, from, to, note, original },
      () => (data?.leave || []).some((l) => sameName(l.name, name) && l.from === from && (l.to || l.from) === to),
      names, "");
    return true;
  } else if (action === "leave-delete-save") {
    const original = ui.leaveOriginal;
    if (!original) return true;
    await save({ op: "leaveDelete", original },
      () => !(data?.leave || []).some((l) => sameName(l.name, original.name) && l.from === original.from && (l.to || l.from) === original.to),
      [original.name], "");
    return true;
  } else {
    return false;
  }
  rerenderPanel();
  return true;
}

if (typeof document !== "undefined") document.addEventListener("click", (event) => {
  const button = event.target.closest && event.target.closest("[data-ol]");
  if (!button) return;
  handleOffLeaveAction(button);
});
