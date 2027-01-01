// Admin-only "+ Add task": adds a new task row to the Unit 3 or F2&F3 Week grid.
// Saves go to the task sheet through the Apps Script web app (actions "addTask" / "deleteTask"),
// which checks on the server that the editor is an admin (Manoranjani, Nanthini, Tharsini).
import { SHEET_ID, ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { LOGIN_ACCOUNTS, sha256Hex, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword, extraStaffNames } from "./login.js?v=vendor1";
import { parseCsv, parseWeek, sheetLooksLikeWeek, candidateWeeks, londonTodayIso, wholeDayHoliday, daysWithSaturday, weekDays, weekButtonLabel, dayIso, noSundayVendor, isVendorTask } from "./parser.js?v=vendor1";
import { canEditRota, editWarnings } from "./edit.js?v=vendor1";
import { applyOffLeaveToWeek } from "./offleave.js?v=vendor1";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const MARK = "\u200B";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function norm(text) {
  return String(text || "").replace(/\u200B/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const ui = {
  open: false,
  mode: "add", // add | delete
  week: null,
  siteId: "u3",
  task: "",
  scope: "week",
  days: {},
  password: "",
  warnings: [],
  stage: "edit", // edit | confirm | saving
  error: "",
  message: "",
  support: null, // addTask supported
  deleteSupport: null,
  deleteTask: "",
  targets: [], // [{tab, week}]
  loadingTargets: false,
};

let rerenderDialog = () => {};
let afterSave = async () => {};
let currentUser = () => null;
let shownWeeks = () => [];

export function bindAddTask({ rerender, reload, user, weeks }) {
  rerenderDialog = rerender;
  afterSave = reload;
  currentUser = user;
  shownWeeks = weeks;
}

export function addTaskBarHtml({ week, siteId, user }) {
  if (!canEditRota(user) || !week || week.notReady) return "";
  const site = (week.sites || []).find((s) => s.id === siteId);
  if (!site) return "";
  return '<div class="addtask-bar"><button type="button" class="addtask-btn" data-action="task-add" data-site="' + esc(siteId) + '">+ Add task</button></div>';
}

// Pick/pack rows drive the timelines, so they cannot be deleted.
export function isPickPackRow(task) {
  return /^(computer\s*1|computer\s*2|packing)$/.test(norm(task));
}

// Admin-only delete control shown in the Task cell of each Week grid row.
export function deleteRowButtonHtml({ week, siteId, task, user }) {
  if (!canEditRota(user) || !week || week.notReady) return "";
  const name = String(task.task || "");
  if (isPickPackRow(name)) {
    return '<span class="row-del is-locked" title="Computer 1, Computer 2 and Packing cannot be deleted, because the pick/pack timelines use them." aria-label="' + esc(name) + ' cannot be deleted">🔒</span>';
  }
  return '<button type="button" class="row-del" data-action="task-delete" data-site="' + esc(siteId) + '" data-task="' + esc(name) + '" title="Delete this task for this week" aria-label="Delete ' + esc(name) + ' for this week">✕</button>';
}

function emptyDays() {
  const out = {};
  DAYS.forEach((d) => { out[d] = []; });
  return out;
}

export function openAddTask({ week, siteId }) {
  Object.assign(ui, {
    open: true, mode: "add", week, siteId, task: "", scope: "week", days: emptyDays(), password: "", askPassword: false,
    warnings: [], stage: "edit", error: "", message: "", deleteTask: "", targets: [],
  });
  checkSupport();
  loadTargets();
  return true;
}

export function openDeleteTask({ week, siteId, task }) {
  Object.assign(ui, {
    open: true, mode: "delete", week, siteId, task, scope: "week", days: emptyDays(), password: "", askPassword: false,
    warnings: [], stage: "edit", error: "", message: "", deleteTask: task, targets: [],
  });
  checkSupport();
  return true;
}

async function checkSupport() {
  try {
    const data = await jsonp({ action: "rotaEditSupport" });
    ui.support = Boolean(data && data.ok && Number(data.addTask) >= 1);
    ui.deleteSupport = Boolean(data && data.ok && Number(data.deleteTask) >= 1);
  } catch {
    ui.support = false;
    ui.deleteSupport = false;
  }
  if (ui.open) rerenderDialog();
}

function jsonp(params) {
  const url = (ISSUES_AUDIO_URL || "").trim();
  return new Promise((resolve, reject) => {
    if (!url) { reject(new Error("no url")); return; }
    const cb = "addTask" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = url + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

async function fetchRows(tab) {
  const url = "https://docs.google.com/spreadsheets/d/" + SHEET_ID + "/gviz/tq?tqx=out:csv&sheet=" + encodeURIComponent(tab) + "&t=" + Date.now();
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("sheet");
  const text = await response.text();
  if (/^\s*</.test(text)) throw new Error("sheet");
  return parseCsv(text);
}

// This week plus later existing week tabs that have not ended.
async function loadTargets() {
  const week = ui.week;
  ui.loadingTargets = true;
  const targets = [{ tab: week.tabName, week }];
  const today = londonTodayIso();
  const later = candidateWeeks(12).filter((c) => c.start > week.startIso && addDays(c.start, 6) >= today);
  for (const c of later) {
    const known = (shownWeeks() || []).find((w) => w && (w.tabName === c.draft || w.tabName === c.plain));
    if (known) { targets.push({ tab: known.tabName, week: known }); continue; }
    for (const tab of [c.draft, c.plain]) {
      try {
        const rows = await fetchRows(tab);
        if (!sheetLooksLikeWeek(rows, tab)) continue;
        const parsed = parseWeek(rows, tab);
        applyOffLeaveToWeek(parsed);
        targets.push({ tab, week: parsed });
        break;
      } catch { /* try next name */ }
    }
  }
  if (ui.week === week) ui.targets = targets;
  ui.loadingTargets = false;
  if (ui.open) rerenderDialog();
}

function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function siteLabel(siteId) {
  return siteId === "u3" ? "Unit 3" : "F2&F3";
}

function dayDisabled(week, day) {
  return day.key === "sat" || wholeDayHoliday(week, day.key) || Boolean(day.holiday);
}

function nameChoices() {
  const names = [];
  const add = (n) => { if (n && !names.some((x) => norm(x) === norm(n))) names.push(n); };
  const weeks = [ui.week, ...ui.targets.map((t) => t.week)];
  extraStaffNames().forEach(add);
  weeks.forEach((week) => {
    (week?.people || []).forEach((p) => add(p.name));
    (week?.sites || []).forEach((site) => site.tasks.forEach((task) => task.days.forEach((d) => (d.names || []).forEach(add))));
  });
  return names.sort((a, b) => a.localeCompare(b));
}

function gridDays() {
  return daysWithSaturday(weekDays(ui.week), ui.week.startIso);
}

export function addTaskDialogHtml() {
  if (!ui.open) return "";
  const disabled = ui.stage === "saving" ? "disabled" : "";
  const blocked = ui.mode === "delete" ? ui.deleteSupport === false : ui.support === false;
  const support = blocked
    ? '<p class="edit-note">Saving is not available yet. It needs a one-time update of the rota\'s Google Apps Script.</p>'
    : "";
  const laterCount = Math.max(0, ui.targets.length - 1);
  const scopeHtml = '<fieldset class="addtask-scope"><legend>Which week</legend>'
    + '<label><input type="radio" name="addtask-scope" data-at-scope="week" ' + (ui.scope === "week" ? "checked" : "") + " " + disabled + "> This week (" + esc(weekButtonLabel(ui.week.tabName)) + ")</label>"
    + '<label><input type="radio" name="addtask-scope" data-at-scope="later" ' + (ui.scope === "later" ? "checked" : "") + " " + disabled + "> This week and all later weeks" + (ui.loadingTargets ? " (checking…)" : laterCount ? " (" + laterCount + " later week" + (laterCount === 1 ? "" : "s") + ")" : "") + "</label>"
    + "</fieldset>";
  const warn = ui.warnings.length
    ? '<div class="edit-warnings"><p><strong>Please check:</strong></p><ul>' + ui.warnings.map((w) => "<li>" + esc(w) + "</li>").join("") + "</ul></div>"
    : "";
  const me = currentUser();
  const password = (me && !ui.askPassword && storedAdminPassword(me.name)) ? "" : '<label class="edit-pass">Your password <input type="password" id="addtask-password" autocomplete="current-password" value="' + esc(ui.password) + '" ' + disabled + "></label>";
  const saveText = ui.stage === "saving" ? "Saving…" : blocked ? (ui.mode === "delete" ? "Delete" : "Save") + " (not available yet)" : ui.stage === "confirm" ? (ui.mode === "delete" ? "Delete anyway" : "Save anyway") : (ui.mode === "delete" ? "Delete" : "Save");
  const actions = '<div class="edit-actions"><button type="button" class="edit-cancel" data-action="task-add-cancel">' + (ui.message ? "Close" : "Cancel") + "</button>"
    + (ui.message ? "" : '<button type="button" class="edit-save" data-action="' + (ui.mode === "delete" ? "task-delete-save" : "task-add-save") + '" ' + (ui.stage === "saving" || blocked ? "disabled" : "") + ">" + saveText + "</button>")
    + "</div>";
  let body = "";
  if (ui.mode === "delete") {
    const site = (ui.week.sites || []).find((s) => s.id === ui.siteId);
    const row = site && site.tasks.find((t) => norm(t.task) === norm(ui.deleteTask));
    const people = [];
    if (row) row.days.forEach((d) => (d.names || []).forEach((n) => { if (!people.some((x) => norm(x) === norm(n))) people.push(n); }));
    body = '<h3>Delete task</h3>'
      + '<p class="edit-where">' + esc(siteLabel(ui.siteId)) + " · " + esc(ui.deleteTask) + "</p>"
      + '<p class="edit-current">This removes the task row from the ' + esc(siteLabel(ui.siteId)) + " grid for <strong>this week only (" + esc(weekButtonLabel(ui.week.tabName)) + ")</strong>. Other weeks keep this task.</p>"
      + '<p class="edit-current">Its lines are also removed from Per person' + (people.length ? " (" + esc(people.join(", ")) + ")" : "") + ", so it no longer shows in My tasks or the timelines for this week.</p>"
      + (isPickPackRow(ui.deleteTask) ? '<p class="edit-error">Computer 1, Computer 2 and Packing cannot be deleted, because the pick/pack timelines use them.</p>' : "")
      + password;
  } else {
    const choices = nameChoices();
    const days = gridDays();
    const dayRows = days.map((day) => {
      const off = dayDisabled(ui.week, day);
      const holiday = day.key === "sat" || wholeDayHoliday(ui.week, day.key);
      const selected = ui.days[day.key] || [];
      const boxes = off
        ? '<span class="hint">' + (holiday ? "Holiday" : "Not available") + "</span>"
        : choices.map((n) => '<label class="edit-name"><input type="checkbox" data-at-day="' + day.key + '" data-at-name="' + esc(n) + '" ' + (selected.some((s) => norm(s) === norm(n)) ? "checked" : "") + " " + disabled + "> " + esc(n) + "</label>").join("");
      return '<div class="addtask-day' + (off ? " is-off" : "") + '"><p class="addtask-day-name">' + esc(day.shortLabel || day.key) + '</p><div class="addtask-names">' + boxes + "</div></div>";
    }).join("");
    body = "<h3>Add task</h3>"
      + '<label class="ol-field">Task name <input type="text" id="addtask-name" maxlength="80" value="' + esc(ui.task) + '" placeholder="e.g. Label stock check" ' + disabled + "></label>"
      + '<label class="ol-field">Site <select id="addtask-site" ' + disabled + '><option value="u3" ' + (ui.siteId === "u3" ? "selected" : "") + '>Unit 3</option><option value="f2" ' + (ui.siteId === "f2" ? "selected" : "") + ">F2&amp;F3</option></select></label>"
      + scopeHtml
      + '<p class="addtask-label">People for each day (optional)</p>'
      + (noSundayVendor(dayIso(ui.week, "sun")) ? '<p class="hint">Vendor tasks are not done on Sundays at Unit 3 or F2&amp;F3.</p>' : "")
      + '<div class="addtask-days">' + dayRows + "</div>"
      + password;
  }
  return '<div class="edit-backdrop" data-addtask-backdrop><div class="edit-dialog addtask-dialog" role="dialog" aria-modal="true" aria-label="' + (ui.mode === "delete" ? "Delete task" : "Add task") + '">'
    + body + warn + support
    + (ui.error ? '<p class="edit-error" role="alert">' + esc(ui.error) + "</p>" : "")
    + (ui.message ? '<p class="edit-ok" role="status">' + esc(ui.message) + "</p>" : "")
    + actions + "</div></div>";
}

function readInputs() {
  const root = document.querySelector(".addtask-dialog");
  if (!root) return;
  const name = root.querySelector("#addtask-name");
  if (name) ui.task = name.value;
  const site = root.querySelector("#addtask-site");
  if (site) ui.siteId = site.value === "f2" ? "f2" : "u3";
  const scope = root.querySelector("[data-at-scope]:checked");
  if (scope) ui.scope = scope.dataset.atScope === "later" ? "later" : "week";
  if (ui.mode === "add" && root.querySelector("[data-at-day]")) {
    const days = emptyDays();
    root.querySelectorAll("[data-at-day]").forEach((box) => { if (box.checked) days[box.dataset.atDay].push(box.dataset.atName); });
    ui.days = days;
  }
  const pass = root.querySelector("#addtask-password");
  if (pass) ui.password = pass.value;
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

function targetList() {
  const list = ui.targets.length ? ui.targets : [{ tab: ui.week.tabName, week: ui.week }];
  return ui.scope === "later" ? list : list.slice(0, 1);
}

function buildWarnings() {
  const out = [];
  const task = ui.task.replace(/\s+/g, " ").trim();
  for (const target of targetList()) {
    const week = target.week;
    const site = (week.sites || []).find((s) => s.id === ui.siteId);
    if (site && site.tasks.some((t) => norm(t.task) === norm(task))) out.push(weekButtonLabel(target.tab) + ": this task is already in the " + siteLabel(ui.siteId) + " grid.");
    for (const day of daysWithSaturday(weekDays(week), week.startIso)) {
      const chosen = ui.days[day.key] || [];
      if (!chosen.length || dayDisabled(week, day)) continue;
      const warnings = editWarnings(week, ui.siteId, task, day.key, chosen);
      warnings.forEach((w) => out.push(weekButtonLabel(target.tab) + " · " + (day.shortLabel || day.key) + ": " + w));
    }
  }
  return out;
}

function siteHasTask(rows, siteId, task) {
  let section = "";
  for (const row of rows.slice(1)) {
    const cells = (row || []).map((v) => String(v ?? "").trim());
    const token = cells[0].toLowerCase().replace(/\s+/g, "");
    if (token === "unit3") { section = "u3"; continue; }
    if (token === "f2&f3" || token === "f2f3") { section = "f2"; continue; }
    if (token === "perperson") { section = "person"; continue; }
    if (section === siteId && norm(cells[0]) === norm(task)) return { found: true, marked: cells[0].includes(MARK) };
  }
  return { found: false, marked: false };
}

async function save() {
  const user = currentUser();
  if (!canEditRota(user)) { ui.error = "Only admins can add tasks."; rerenderDialog(); return; }
  if (ui.mode === "delete" ? ui.deleteSupport === false : ui.support === false) { ui.error = "Saving is not available yet."; rerenderDialog(); return; }
  if (ui.mode === "delete" && isPickPackRow(ui.deleteTask)) { ui.error = "Computer 1, Computer 2 and Packing cannot be deleted, because the pick/pack timelines use them."; rerenderDialog(); return; }
  const task = ui.task.replace(/\s+/g, " ").trim();
  if (ui.mode === "add") {
    if (!task) { ui.error = "Enter a task name."; rerenderDialog(); return; }
    if (/^(off|leave|holiday.*)$/i.test(task)) { ui.error = "That task name cannot be used."; rerenderDialog(); return; }
    if (isVendorTask(task)) {
      const sunday = targetList().some((target) => noSundayVendor(dayIso(target.week, "sun")));
      if (sunday && (ui.days.sun || []).length) {
        ui.error = "Vendor is not done on Sundays. Remove the Sunday names, then save again.";
        ui.stage = "edit";
        ui.warnings = [];
        rerenderDialog();
        return;
      }
    }
  }
  if (ui.stage !== "confirm") {
    ui.warnings = ui.mode === "add" ? buildWarnings() : [];
    if (ui.warnings.length) { ui.stage = "confirm"; ui.error = ""; rerenderDialog(); return; }
    if (ui.mode === "delete") { ui.stage = "confirm"; ui.error = ""; ui.warnings = ["Delete \"" + ui.deleteTask + "\" from " + siteLabel(ui.siteId) + " for this week only (" + weekButtonLabel(ui.week.tabName) + ")?"]; rerenderDialog(); return; }
  }
  let usedStored = !ui.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : ui.password;
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    ui.askPassword = true;
    ui.password = "";
    ui.error = usedStored ? "Your saved password was not accepted. Enter your password again." : "Wrong password.";
    rerenderDialog();
    return;
  }
  if (!usedStored && typed) rememberAdminPassword(user.name, typed);
  ui.stage = "saving";
  ui.error = "";
  rerenderDialog();
  const targets = ui.mode === "delete" ? [{ tab: ui.week.tabName, week: ui.week }] : targetList();
  const body = ui.mode === "delete"
    ? { action: "deleteTask", admin: user.name, auth, tab: ui.week.tabName, site: ui.siteId, task: ui.deleteTask, scope: "week" }
    : { action: "addTask", admin: user.name, auth, tab: ui.week.tabName, site: ui.siteId, task, scope: ui.scope, days: ui.days };
  try {
    await fetch(ISSUES_AUDIO_URL, {
      method: "POST", mode: "no-cors", cache: "no-store",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
  } catch {
    ui.stage = "edit";
    ui.error = "Could not reach the sheet. Check the internet and try again.";
    rerenderDialog();
    return;
  }
  const wantFound = ui.mode === "add";
  const checkTask = ui.mode === "add" ? task : ui.deleteTask;
  let done = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    done = [];
    for (const target of targets) {
      try {
        const rows = await fetchRows(target.tab);
        const state = siteHasTask(rows, ui.siteId, checkTask);
        done.push({ tab: target.tab, ok: wantFound ? state.found : !state.found });
      } catch { done.push({ tab: target.tab, ok: false }); }
    }
    if (done.every((d) => d.ok)) break;
  }
  ui.stage = "edit";
  ui.password = "";
  const okTabs = done.filter((d) => d.ok).map((d) => weekButtonLabel(d.tab));
  const badTabs = done.filter((d) => !d.ok).map((d) => weekButtonLabel(d.tab));
  if (!badTabs.length) {
    ui.message = (ui.mode === "add" ? "Task added" : "Task deleted") + " (" + okTabs.join(", ") + ").";
    ui.warnings = [];
    await afterSave();
  } else if (okTabs.length) {
    ui.message = (ui.mode === "add" ? "Task added" : "Task deleted") + " in " + okTabs.join(", ") + ". Not changed in " + badTabs.join(", ") + (ui.mode === "add" ? " (the task may already be there)." : ".");
    ui.warnings = [];
    await afterSave();
  } else {
    ui.error = ui.support === false ? "Saving is not available yet." : "Not saved. Please try again, or check that the rota's Google Apps Script is up to date.";
    const sup = ui.mode === "delete" ? ui.deleteSupport : ui.support;
    if (usedStored && sup !== false) {
      forgetAdminPassword();
      ui.askPassword = true;
      ui.error = "Not saved. If your password was changed, enter it again and retry.";
    }
  }
  rerenderDialog();
}

export async function handleAddTaskAction(action, button) {
  if (action === "task-add") {
    return true;
  }
  if (!ui.open) return false;
  if (action === "task-add-cancel") {
    const saved = Boolean(ui.message);
    ui.open = false;
    rerenderDialog();
    if (saved) await afterSave();
    return true;
  }
  if (ui.stage === "saving") return true;
  if (action === "task-add-save" || action === "task-delete-save") {
    readInputs();
    await save();
    return true;
  }
  return false;
}

document.addEventListener("input", (event) => {
  if (!ui.open || !event.target.closest || !event.target.closest(".addtask-dialog")) return;
  if (ui.stage === "confirm") { ui.stage = "edit"; ui.warnings = []; }
});

document.addEventListener("change", (event) => {
  if (!ui.open || !event.target.closest || !event.target.closest(".addtask-dialog")) return;
  if (ui.stage === "confirm") { ui.stage = "edit"; ui.warnings = []; }
  if (event.target.matches && event.target.matches("#addtask-site")) {
    readInputs();
    rerenderDialog();
  }
});

// The dialog lives outside #app, so it handles its own button clicks.
document.addEventListener("click", (event) => {
  const button = event.target.closest && event.target.closest("#addtask-root [data-action]");
  if (!button) return;
  handleAddTaskAction(button.dataset.action, button);
});
