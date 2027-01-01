import { DEFAULT_TAB, ISSUES_SCRIPT_URL, ISSUES_FORM_URL, ISSUES_FORM_FIELDS, ISSUES_FORM_SOURCE, ISSUES_AUDIO_URL, SHEET_ID } from "./config.js?v=audio";
import { blobToBase64, deleteAudio, extFor, getAudio, isRecording, putAudio, recordingSupported, startRecording, stopRecording } from "./voice.js?v=audio";
import { SNAPSHOT_TABS } from "./snapshot.js";
import {
  DAY_FULL,
  DAY_ORDER,
  candidateWeeks,
  dayOffInfo,
  daysWithSaturday,
  dayClockLines,
  dayTimeline,
  formatSites,
  isHalfDay,
  londonTodayIso,
  morningGridNote,
  workingHoursPlan,
  parseCsv,
  parseWeek,
  personDayKind,
  saturdayDay,
  sheetLooksLikeWeek,
  taskLine,
  weekButtonLabel,
  weekDays,
  weekHeading,
  wholeDayHoliday,
  dayIso, noSundayFba,
  dayKeyForIso,
  packingSites,
  morningCrewNames,
} from "./parser.js?v=orders1";
import { applyTick, checklistHtml, mergeServerTicks, postCourierTick, pullCourierTicks } from "./courier.js";
import { FORECAST_NOTE, expectCardHtml, shareHtml, taskForecastHtml, setActuals } from "./forecast.js?v=orders1";
import { buildWeekPdf, loadPdfLibs, pdfFileName, savePdf } from "./pdf.js";
import { rangeFromTab } from "./parser.js?v=orders1";
import { LOGIN_ACCOUNTS, checkLogin, allAccounts, rememberAdminPassword, forgetAdminPassword, loadCachedExtraAccounts } from "./login.js?v=orders1";
import { bindAddStaff, addStaffButtonHtml, staffDialogHtml, handleAddStaffAction, loadStaffList } from "./staff.js?v=orders1";
import { setStaffButton } from "./offleave.js?v=orders1";
import { canEditRota, editButtonHtml, openEdit, editDialogHtml, handleEditAction, bindEdit } from "./edit.js?v=orders1";
import {
  loadOffLeave, applyOffLeaveToWeek, applyOffLeaveToWeeks, offLeaveButtonHtml, offLeavePanelHtml,
  bindOffLeave, offLeaveIsOpen, gridClashNames, clashNoteHtml, handleOffLeaveAction,
} from "./offleave.js?v=orders1";
import { handleContainersAction, bindContainers, containersButtonHtml, containersPanelHtml, loadContainers, containerBannerHtml, noteWithoutContainers } from "./containers.js?v=orders1";
import { bindHistory, historyButtonHtml, historyPanelHtml, handleHistoryAction } from "./history.js?v=orders1";
import { decorateHeader, setRecordingCheck } from "./header.js?v=orders1";
import { addTaskBarHtml, addTaskDialogHtml, bindAddTask, openAddTask, openDeleteTask, handleAddTaskAction, deleteRowButtonHtml } from "./addtask.js?v=orders1";

const LOGIN_KEY = "ledsone-rota-login";
const login = { user: null, picked: "", error: "" };

function readSavedLogin() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOGIN_KEY) || "null");
    const account = saved && allAccounts().find((item) => item.name === saved.name && item.role === saved.role);
    return account ? { name: account.name, role: account.role, person: account.person } : null;
  } catch {
    return null;
  }
}

function isStaff() {
  return Boolean(login.user && login.user.role === "staff");
}

function isAdmin() {
  return Boolean(login.user && login.user.role === "admin");
}

function applyLogin() {
  if (isStaff()) {
    state.person = login.user.person || login.user.name;
    if (state.view === "day" || state.view === "week" || state.view === "summary") state.view = "tasks";
  }
}

const NAME_KEY = "ledsone-rota-name";
const WEEK_KEY = "ledsone-rota-week";
const GRID_KEY = "ledsone-rota-grid";
const ISSUES_KEY = "ledsone-rota-issues";
const ISSUE_SITES = new Set(["Unit 3", "F2&F3", "Other"]);
const GRIDS = new Set(["u3", "f2", "people"]);
const cache = new Map();
const state = {
  weeks: [],
  tab: DEFAULT_TAB,
  view: "tasks",
  person: "",
  dayKey: "mon",
  weekGrid: savedGrid(),
  hoursOpen: false,
  sample: false,
  message: "",
  refreshing: false,
  issues: [],
  issueError: "",
  issueSaved: false,
};

function savedGrid() {
  const saved = localStorage.getItem(GRID_KEY);
  return GRIDS.has(saved) ? saved : "u3";
}

const app = document.querySelector("#app");

app.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "containers-open" || action === "history-open") {
    if (canEditRota(login.user)) {
      if (action === "history-open") handleHistoryAction(button);
      else handleContainersAction(button);
    }
    return;
  }
  if (action === "offleave-open") {
    if (canEditRota(login.user)) handleOffLeaveAction(button);
    return;
  }
  if (!login.user && !["login-key", "login-clear", "login-back"].includes(action)) return;
  if (action === "login-key") {
    const input = document.querySelector("#login-password");
    if (input && input.value.length < 12) input.value += button.dataset.key;
    return;
  } else if (action === "login-clear") {
    const input = document.querySelector("#login-password");
    if (input) { input.value = input.value.slice(0, -1); input.focus(); }
    return;
  } else if (action === "login-back") {
    login.picked = "";
    login.error = "";
    renderLogin();
    return;
  } else if (action === "logout") {
    localStorage.removeItem(LOGIN_KEY);
    forgetAdminPassword();
    login.user = null;
    login.picked = "";
    login.error = "";
    state.person = "";
    state.view = "tasks";
    renderLogin();
    return;
  }
  if (isStaff()) {
    if (action === "view" && !["tasks", "issues"].includes(button.dataset.view)) return;
    if (["person", "change", "pdf", "grid", "day"].includes(action)) return;
  }
  if (action === "view") {
    stopMic();
    stopRecording().catch(() => {});
    state.view = button.dataset.view;
    if (state.view === "summary") syncTaskTicks();
    if (state.view === "issues") {
      state.issueSaved = false;
      state.issueError = "";
      state.issues = readLocalIssues();
    }
    render();
  } else if (action === "week") {
    selectWeek(button.dataset.tab);
  } else if (action === "person") {
    state.person = button.dataset.name;
    state.view = "tasks";
    localStorage.setItem(NAME_KEY, state.person);
    render();
  } else if (action === "change") {
    state.person = "";
    localStorage.removeItem(NAME_KEY);
    render();
  } else if (action === "day") {
    state.dayKey = button.dataset.day;
    render();
  } else if (action === "tick") {
    const result = applyTick(button.dataset, state.person);
    render({ keepScroll: true });
    postTick(result);
  } else if (action === "task-add" || action === "task-delete") {
    const week = currentWeek();
    if (!canEditRota(login.user) || !week) return;
    if (action === "task-add") openAddTask({ week, siteId: button.dataset.site === "f2" ? "f2" : "u3" });
    else openDeleteTask({ week, siteId: button.dataset.site === "f2" ? "f2" : "u3", task: button.dataset.task });
    renderAddTaskDialog();
    return;
  } else if (action === "task-add-save" || action === "task-delete-save" || action === "task-add-cancel") {
    handleAddTaskAction(action, button);
    return;
  } else if (action === "staff-add-open" || action === "staff-add-save" || action === "staff-add-cancel") {
    handleAddStaffAction(action, button);
    return;
  } else if (action === "rota-edit") {
    const week = currentWeek();
    if (!canEditRota(login.user) || !week) return;
    if (openEdit({ week, siteId: button.dataset.site, task: button.dataset.task, dayKey: button.dataset.day })) renderEditDialog();
    return;
  } else if (action === "rota-edit-save" || action === "rota-edit-cancel" || action === "rota-edit-retry") {
    handleEditAction(action);
    return;
  }
  if (action === "pdf") {
    downloadWeekPdf(button);
  } else if (action === "grid") {
    const grid = button.dataset.grid;
    if (!GRIDS.has(grid)) return;
    state.hoursOpen = Boolean(document.querySelector(".hours-card[open]"));
    state.weekGrid = grid;
    localStorage.setItem(GRID_KEY, grid);
    render();
  } else if (action === "summary-clear-date") {
    state.summaryDate = "";
    render({ keepScroll: true });
  } else if (action === "refresh") {
    syncTaskTicks();
    refresh();
  } else if (action === "save-issue") {
    saveIssue();
  } else if (action === "mic") {
    toggleMic(button);
  } else if (action === "issue-lang") {
    setIssueLang(button.dataset.lang);
  } else if (action === "retake-issue") {
    retakeIssue();
  } else if (action === "retake-live") {
    retakeLive();
  } else if (action === "play-issue") {
    playIssue(button);
  } else if (action === "send-pending") {
    sendPendingIssues();
  } else if (action === "delete-issue") {
    deleteIssue(button.dataset.id);
  } else if (action === "clear-issues") {
    clearIssues();
  }
});

  window.addEventListener("online", () => { retryQueuedFormIssues(); flushTaskQueue().then(() => syncTaskTicks()); });

app.addEventListener("change", (event) => {
  const box = event.target.closest("[data-task-tick]");
  if (box) {
    toggleTaskTick(box.dataset, box.checked);
    return;
  }
  const filter = event.target.closest("[data-summary]");
  if (filter && isAdmin()) {
    if (filter.dataset.summary === "week") state.summaryWeek = filter.value;
    else state.summaryDate = filter.value;
    render({ keepScroll: true });
  }
});

  boot();

async function boot() {
  await loadStaffList();
  login.user = readSavedLogin();
  if (!login.user) {
    renderLogin();
    return;
  }
  await startApp();
}

async function loadActuals() {
  try {
    const response = await fetch(`actuals.json?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return;
    setActuals(await response.json());
  } catch {
    // Actual orders are optional; the forecast cards still show without them.
  }
}

async function startApp() {
  state.person = isStaff() ? (login.user.person || login.user.name) : (localStorage.getItem(NAME_KEY) || "");
  try {
    await Promise.all([loadOffLeave(), loadActuals(), loadContainers()]);
    await loadRollingWeeks(true);
    retryQueuedFormIssues();
    render();
    syncTaskTicks();
  } catch {
    showSnapshot();
  }
}

// Rolling weeks: the current week (UK date, Monday-Sunday) plus the next 2 weeks.
// Past weeks are never shown. A week whose tab does not exist yet is shown greyed "Not ready yet".
function addDaysIso(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mondayOfIso(iso) {
  const d = new Date(iso + "T00:00:00Z");
  const shift = (d.getUTCDay() + 6) % 7;
  return addDaysIso(iso, -shift);
}

function tabDate(iso) {
  const [y, m, d] = iso.split("-");
  return d + "." + m + "." + y;
}

function rollingSlots() {
  const monday = mondayOfIso(londonTodayIso());
  return [0, 1, 2].map((i) => {
    const startIso = addDaysIso(monday, i * 7);
    const endIso = addDaysIso(startIso, 6);
    const base = "Week " + tabDate(startIso) + " - " + tabDate(endIso);
    return { startIso, endIso, base, draft: base + " (DRAFT)", plain: base, week: null };
  });
}

async function loadSlot(slot, fresh) {
  let week = null;
  try {
    week = await loadTab(slot.draft, { fresh });
    if (!week) week = await loadTab(slot.plain, { fresh });
  } catch {
    week = null;
  }
  slot.week = week || null;
  return slot.week;
}

async function loadRollingWeeks(preferCurrent) {
  const previous = state.slotStart;
  const slots = rollingSlots();
  await Promise.all(slots.map((slot) => loadSlot(slot, true)));
  state.slots = slots;
  state.weeks = slots.filter((slot) => slot.week).map((slot) => slot.week);
  let chosen = preferCurrent ? null : slots.find((slot) => slot.startIso === previous);
  if (!chosen || !chosen.week) chosen = slots.find((slot) => slot.week) || slots[0];
  state.slotStart = chosen.startIso;
  state.tab = chosen.week ? chosen.week.tabName : "";
  if (chosen.week) {
    markSource(chosen.week);
    chooseDay(chosen.week);
  } else {
    state.sample = false;
    state.message = "";
  }
  if (state.weeks.length && state.weeks.every((w) => w.fromSnapshot)) {
    state.sample = true;
    state.message = "Sheet not shared yet";
  }
}

function showSnapshot() {
  const weeks = snapshotWeeks();
  const week = weeks.find((item) => item.tabName === DEFAULT_TAB) || weeks[0];
  state.sample = true;
  state.message = "Sheet not shared yet";
  state.weeks = weeks;
  state.tab = week ? week.tabName : DEFAULT_TAB;
  if (week) chooseDay(week);
  render();
  retryQueuedFormIssues();
}

function snapshotWeeks() {
  return Object.entries(SNAPSHOT_TABS)
    .map(([name, csv]) => weekFromCsv(name, csv, true))
    .filter(Boolean)
    .sort((a, b) => a.startIso.localeCompare(b.startIso));
}

function addSnapshotWeeks() {
  for (const extra of snapshotWeeks()) {
    if (!state.weeks.some((item) => item.tabName === extra.tabName)) state.weeks.push(extra);
  }
  state.weeks.sort((a, b) => a.startIso.localeCompare(b.startIso));
}

function weekFromCsv(name, csv, fromSnapshot) {
  const rows = parseCsv(csv);
  if (!sheetLooksLikeWeek(rows, name)) return null;
  const week = parseWeek(rows, name);
  applyOffLeaveToWeek(week);
  week.fromSnapshot = fromSnapshot;
  cache.set(name, week);
  return week;
}

function markSource(week) {
  state.sample = Boolean(week && week.fromSnapshot);
  state.message = state.sample ? "Sheet not shared yet" : "";
}

let discoverGen = 0;

async function discover() {
  const gen = ++discoverGen;
  let misses = 0;
  for (const item of candidateWeeks(8)) {
    if (gen !== discoverGen) return;
    if (state.weeks.some((week) => week.tabName === item.draft || week.tabName === item.plain)) {
      misses = 0;
      continue;
    }
    try {
      let week = await loadTab(item.draft);
      if (!week) week = await loadTab(item.plain);
      if (gen !== discoverGen) return;
      if (!week) {
        misses += 1;
        if (misses >= 2) break;
        continue;
      }
      misses = 0;
      if (!state.weeks.some((itemWeek) => itemWeek.tabName === week.tabName)) {
        state.weeks.push(week);
        state.weeks.sort((a, b) => a.startIso.localeCompare(b.startIso));
        render({ keepScroll: true });
      }
    } catch {
      break;
    }
  }
}

async function selectWeek(tabName) {
  if (state.slots) {
    const slot = state.slots.find((item) => item.draft === tabName || item.plain === tabName || (item.week && item.week.tabName === tabName));
    if (!slot || !slot.week) return;
    state.slotStart = slot.startIso;
    tabName = slot.week.tabName;
  }
  state.tab = tabName;
  localStorage.setItem(WEEK_KEY, tabName);
  render({ keepScroll: true });
  try {
    const week = await loadTab(tabName, { fresh: true });
    if (!week) return;
    markSource(week);
    const index = state.weeks.findIndex((item) => item.tabName === week.tabName);
    if (index >= 0) state.weeks[index] = week;
    else state.weeks.push(week);
  } catch {
    state.sample = true;
    state.message = "Sheet not shared yet";
  }
  render({ keepScroll: true });
}

async function refresh() {
  if (state.refreshing) return;
  state.refreshing = true;
  render({ keepScroll: true });
  cache.clear();
  discoverGen += 1;
  await Promise.all([loadOffLeave(), loadContainers()]);
  if (state.slots) {
    await loadRollingWeeks(false);
    retryQueuedFormIssues();
    state.refreshing = false;
    render({ keepScroll: true });
    return;
  }
  try {
    const week = await loadTab(state.tab, { fresh: true });
    if (!week) throw new Error("missing");
    markSource(week);
    const index = state.weeks.findIndex((item) => item.tabName === week.tabName);
    if (index >= 0) state.weeks[index] = week;
    else state.weeks = [week];
  } catch {
    showSnapshot();
    state.refreshing = false;
    return;
  }
  state.refreshing = false;
  render({ keepScroll: true });
  discover();
}

async function loadTab(name, { fresh = false } = {}) {
  if (!fresh && cache.has(name)) return cache.get(name);
  try {
    const rows = await fetchRows(name);
    if (!sheetLooksLikeWeek(rows, name)) {
      cache.set(name, null);
      return null;
    }
    const week = parseWeek(rows, name);
    applyOffLeaveToWeek(week);
    week.fromSnapshot = false;
    cache.set(name, week);
    return week;
  } catch {
    const csv = SNAPSHOT_TABS[name];
    if (!csv) {
      cache.set(name, null);
      return null;
    }
    return weekFromCsv(name, csv, true);
  }
}

async function fetchRows(name) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}&t=${Date.now()}`;
  try {
    const response = await fetch(url, { cache: "no-store" });
    const text = await response.text();
    if (!response.ok || looksLikeHtml(text)) throw unshared();
    return parseCsv(text);
  } catch (error) {
    if (error.code === "unshared") throw error;
    return jsonpRows(name);
  }
}

function looksLikeHtml(text) {
  const start = text.trim().slice(0, 240).toLowerCase();
  return start.startsWith("<!doctype") || start.startsWith("<html") || start.includes("<head");
}

function unshared() {
  return Object.assign(new Error("Sheet not shared yet"), { code: "unshared" });
}

function jsonpRows(name) {
  const callback = `rotaCb_${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    let done = false;
    const timer = setTimeout(() => finish(new Error("timeout")), 8000);
    function finish(error, rows) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.remove();
      try {
        delete window[callback];
      } catch {
        window[callback] = undefined;
      }
      if (error) reject(unshared());
      else resolve(rows);
    }
    window[callback] = (payload) => {
      if (!payload || payload.status !== "ok" || !payload.table) {
        finish(new Error("bad"));
        return;
      }
      const rows = payload.table.rows.map((row) =>
        (row.c || []).map((cell) => {
          if (!cell || cell.v == null) return "";
          return typeof cell.v === "string" ? cell.v : String(cell.f ?? cell.v);
        }),
      );
      finish(null, rows);
    };
    script.onerror = () => finish(new Error("script"));
    const tqx = `out:json;responseHandler:${callback}`;
    script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=${encodeURIComponent(tqx)}&sheet=${encodeURIComponent(name)}&t=${Date.now()}`;
    document.head.appendChild(script);
  });
}

function currentWeek() {
  if (state.slots) {
    const slot = state.slots.find((item) => item.startIso === state.slotStart) || state.slots[0];
    return slot.week || { tabName: slot.base, startIso: slot.startIso, endIso: slot.endIso, people: [], sites: [], notReady: true };
  }
  return state.weeks.find((week) => week.tabName === state.tab) || state.weeks[0];
}

function chooseDay(week) {
  const today = londonTodayIso();
  const match = weekDays(week).find((day) => day.iso === today);
  state.dayKey = match?.key || "mon";
}


function renderLogin() {
  const names = allAccounts().map((item) => item.name);
  if (!login.picked) {
    app.innerHTML = `
      <main class="wrap login">
        <h1>LEDSone Staff Rota</h1>
        <h2>Log in</h2>
        <p class="hint">Choose your name</p>
        <div class="name-grid login-names">
          ${names.map((name) => `<button type="button" class="login-name" data-login-name="${attr(name)}">${esc(name)}</button>`).join("")}
        </div>
      </main>`;
    return;
  }
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  app.innerHTML = `
    <main class="wrap login">
      <h1>LEDSone Staff Rota</h1>
      <h2>Log in</h2>
      <p class="login-who"><strong>${esc(login.picked)}</strong> <button type="button" class="text-btn" data-action="login-back">Change name</button></p>
      <form class="login-form" data-login-form autocomplete="off">
        <label for="login-password">Password</label>
        <input id="login-password" name="password" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" aria-label="Password">
        <div class="pin-pad" role="group" aria-label="Number pad">
          ${keys.map((key) => `<button type="button" class="pin-key" data-action="login-key" data-key="${key}">${key}</button>`).join("")}
          <button type="button" class="pin-key pin-alt" data-action="login-clear" aria-label="Delete">⌫</button>
          <button type="button" class="pin-key" data-action="login-key" data-key="0">0</button>
          <button type="submit" class="pin-key pin-go">Log in</button>
        </div>
        ${login.error ? `<p class="alert" role="alert">${esc(login.error)}</p>` : ""}
      </form>
    </main>`;
  const input = document.querySelector("#login-password");
  if (input) input.focus();
}

async function submitLogin() {
  const input = document.querySelector("#login-password");
  const password = input ? input.value.trim() : "";
  if (!password) {
    login.error = "Enter your password";
    renderLogin();
    return;
  }
  let user = null;
  try {
    user = await checkLogin(login.picked, password);
  } catch {
    user = null;
  }
  if (!user) {
    login.error = "Wrong password. Try again.";
    renderLogin();
    return;
  }
  login.user = user;
  if (user.role === "admin") rememberAdminPassword(user.name, password);
  login.error = "";
  login.picked = "";
  localStorage.setItem(LOGIN_KEY, JSON.stringify({ name: user.name, role: user.role }));
  app.innerHTML = `<p class="loading">Loading rota…</p>`;
  await startApp();
}

app.addEventListener("click", (event) => {
  const pick = event.target.closest("[data-login-name]");
  if (!pick || login.user) return;
  login.picked = pick.dataset.loginName;
  login.error = "";
  renderLogin();
});

app.addEventListener("submit", (event) => {
  if (!event.target.matches("[data-login-form]")) return;
  event.preventDefault();
  submitLogin();
});

function render({ keepScroll = false } = {}) {
  if (!login.user) {
    renderLogin();
    return;
  }
  applyLogin();
  const y = keepScroll ? window.scrollY : 0;
  const week = currentWeek();
  if (!week) {
    app.innerHTML = `<p class="loading">Loading rota…</p>`;
    return;
  }
  app.innerHTML = `
    <header class="top">
      <div class="wrap bar">
        <h1>LEDSone Staff Rota</h1>
        <div class="bar-actions">
          <button type="button" class="ghost" data-action="view" data-view="issues" aria-pressed="${state.view === "issues"}">Issues</button>
          ${offLeaveButtonHtml(login.user)}
          ${containersButtonHtml(login.user)}
          ${historyButtonHtml(login.user)}
          <button type="button" class="ghost" data-action="refresh">${state.refreshing ? "Loading…" : "Refresh"}</button>
          <button type="button" class="ghost" data-action="logout">Log out</button>
        </div>
      </div>
      <div class="wrap tools">
        <div class="weeks" role="group" aria-label="Week">${weekButtons(week)}</div>
        <div class="switch" role="tablist" aria-label="View">
          ${viewButton("tasks", "My tasks")}
          ${isStaff() ? "" : viewButton("day", "Day")}
          ${isStaff() ? "" : viewButton("week", "Week")}
          ${isAdmin() ? viewButton("summary", "Summary") : ""}
        </div>
      </div>
    </header>
    <main class="wrap content">
      ${state.message ? `<p class="alert" role="alert">${esc(state.message)}. Showing the saved copy of this week.</p>` : `<p class="live">Live from the staff sheet.</p>`}
      <div class="week-head">
        <h2>${esc(weekHeading(week.tabName))}</h2>
        ${week.draft ? `<span class="draft">Draft</span>` : ""}
      </div>
      ${noteWithoutContainers(week.note) ? `<p class="note">${esc(noteWithoutContainers(week.note))}</p>` : ""}
      ${containerBannerHtml(week)}
      ${week.notReady && state.view !== "issues" && !(state.view === "summary" && isAdmin()) ? `<p class="state">Not ready yet</p>` : viewBody(week)}
    </main>
  `;
  window.scrollTo(0, y);
  syncCourierTicks(week);
  renderEditDialog();
  decorateHeader();
}

function weekButtons(selected) {
  if (state.slots) {
    return state.slots
      .map((slot) => {
        const label = weekButtonLabel(slot.base);
        if (!slot.week) {
          return `<button type="button" class="chip not-ready" disabled aria-disabled="true">${esc(label)}<span class="not-ready-note">Not ready yet</span></button>`;
        }
        const pressed = slot.startIso === state.slotStart;
        return `<button type="button" class="chip" data-action="week" data-tab="${attr(slot.week.tabName)}" aria-pressed="${pressed}">${esc(label)}</button>`;
      })
      .join("");
  }
  return state.weeks
    .map((week) => {
      const pressed = week.tabName === selected.tabName;
      return `<button type="button" class="chip" data-action="week" data-tab="${attr(week.tabName)}" aria-pressed="${pressed}">${esc(weekButtonLabel(week.tabName))}</button>`;
    })
    .join("");
}

function viewButton(view, label) {
  const pressed = state.view === view;
  return `<button type="button" role="tab" data-action="view" data-view="${view}" aria-selected="${pressed}" aria-pressed="${pressed}">${label}</button>`;
}

function viewBody(week) {
  if (isStaff() && (state.view === "day" || state.view === "week" || state.view === "summary")) state.view = "tasks";
  if (state.view === "day") return dayView(week);
  if (state.view === "week") return weekView(week);
  if (state.view === "issues") return issuesView(week);
  if (state.view === "summary" && isAdmin()) return summaryView();
  return tasksView(week);
}

function tasksView(week) {
  const person = week.people.find((item) => item.name === state.person);
  if (!person && isStaff()) return '<section class="picker"><h3>' + esc(state.person) + '</h3><p class="hint">You are not on this week.</p></section>';
  if (!person) return namePicker(week);
  const info = dayOffInfo(person.dayOff);
  const cards = personCards(person, week);
  const offNames = DAY_ORDER.filter((key) => key !== "sat" && info.keys.has(key)).map((key) => DAY_FULL[key]);
  return `
    <section class="tasks">
      <div class="person-head">
        <div>
          <h3>${esc(person.name)}</h3>
          <p class="sites">${esc(formatSites(person.sitesText) || "Site not set")}</p>
        </div>
        ${isStaff() ? "" : `<button type="button" class="text-btn" data-action="change">Change name</button>`}
      </div>
      ${offNames.length ? `<p class="summary"><span>Day off</span> ${esc(offNames.join(", "))}</p>` : ""}
      ${info.notes.map((note) => `<p class="summary holiday-note">${esc(note)}</p>`).join("")}
      ${courierStrip(person)}
      ${forecastNoteFor(person, week)}
      <div class="cards">${cards}</div>
    </section>
  `;
}

function namePicker(week) {
  const known = state.person && !week.people.some((person) => person.name === state.person);
  const buttons = week.people
    .map((person) => `<button type="button" data-action="person" data-name="${attr(person.name)}">${esc(person.name)}</button>`)
    .join("");
  return `
    <section class="picker">
      <h3>Tap your name</h3>
      ${known ? `<p class="hint">${esc(state.person)} is not on this week.</p>` : ""}
      <div class="name-grid">${buttons}</div>
    </section>
  `;
}

function personCards(person, week) {
  const info = dayOffInfo(person.dayOff);
  const byKey = new Map(person.days.map((day) => [day.key, day]));
  const saturday = saturdayDay(week.startIso);
  if (saturday) byKey.set("sat", saturday);
  const today = londonTodayIso();
  return DAY_ORDER.filter((key) => byKey.has(key))
    .map((key) => dayCard(byKey.get(key), info.keys, today, week, person.name))
    .join("");
}

function dayCard(day, offKeys, today, week, personName) {
  const kind = personDayKind(day, week, offKeys);
  const todayClass = day.iso === today ? " today" : "";
  const timeline = kind === "holiday" || kind === "off" || kind === "leave"
    ? []
    : dayTimeline(personName, week, day.key);
  const times = timelineHtml(timeline, timelineHeading(day.lines, timeline), { week, day, personName });
  let body = "";
  if (kind === "holiday") body = `<p class="state">Holiday — LEDSone off</p>`;
  else if (kind === "off") body = `<p class="state">Day off</p>`;
  else if (kind === "leave") body = `<p class="state">Leave</p>`;
  else if (kind === "empty" && !times) body = `<p class="state">No task</p>`;
  else if (kind === "empty") body = times;
  else body = `${clashNoteHtml(day)}<ul class="lines">${day.lines.map((line) => lineItem(line, week, day, personName)).join("")}</ul>${times}`;
  const todayMark = day.iso === today ? `<span class="today-mark">Today</span>` : "";
  const half = isHalfDay(day.iso) && kind !== "holiday" && kind !== "off" && kind !== "leave"
    ? `<p class="half-badge">Half day – finish 1 PM</p>`
    : "";
  const share = dayShare(personName, week, day);
  return `<article class="card ${kind}${todayClass}"><p class="when">${esc(day.label)} ${todayMark}</p>${half}${share}${body}</article>`;
}

// The timeline belongs to the person's timed role, which may not be the last task listed above it.
function timelineHeading(lines, rows = []) {
  const timed = rows.filter((row) => row.kind !== "note");
  // A day whose only timed work is kitchen cleaning gets the kitchen heading, whatever else is listed.
  const headingRows = timed.filter((row) => row.label !== "Minus/doubt stock count");
  if (headingRows.length && headingRows.every((row) => /kitchen/i.test(row.label) || row.kind === "break")) {
    const site = (lines || []).map((line) => taskLine(line).sites).find(Boolean);
    return (site ? site + " " : "") + "Kitchen cleaning timeline";
  }
  const roles = [];
  for (const line of lines || []) {
    const item = taskLine(line);
    const text = item.text.trim();
    const low = text.toLowerCase();
    let role = "";
    if (/^computer 1\b/.test(low)) role = "Computer 1";
    else if (/^computer 2\b/.test(low)) role = "Computer 2";
    else if (/^packing\b/.test(low)) role = "Packing";
    else if (/others/.test(low) && /fba/.test(low)) role = "Others + FBA";
    else if (/others/.test(low) && !/lamp/.test(low)) role = "Others";
    else if (/^fba\b/.test(low)) role = "FBA";
    if (!role && /kitchen/.test(low) && rows.some((row) => /kitchen/i.test(row.label))) role = "Kitchen cleaning";
    else if (!role && /vendor/.test(low)) role = "Vendor picking";
    else if (!role && /return parcel/.test(low)) role = "Return parcel";
    if (!role) continue;
    const site = item.sites || "";
    const label = (site ? site + " " : "") + role;
    if (!roles.includes(label)) roles.push(label);
  }
  if (!roles.length) return "";
  const sites = [...new Set(roles.map((role) => (role.match(/^(Unit 3|F2&F3) /) || ["", ""])[1]))];
  if (sites.length === 1 && sites[0]) {
    return `${sites[0]}: ${roles.map((role) => role.replace(/^(Unit 3|F2&F3) /, "")).join(" + ")} timeline`;
  }
  return roles.join(" + ") + " timeline";
}

// Timeline row ticks are stored in the same Task column as task ticks, marked with this prefix:
// "Timeline row | <timeline heading> | <slot time> | <row label>". No web app change is needed.
const ROW_TICK_PREFIX = "Timeline row | ";

function rowTickTask(heading, row) {
  return ROW_TICK_PREFIX + [heading || "Timeline", row.when, row.label].map((part) => String(part || "").replace(/\s+/g, " ").trim()).join(" | ");
}

function timelineRowsFor(person, week, day) {
  const info = dayOffInfo(person.dayOff);
  const kind = personDayKind(day, week, info.keys);
  if (kind === "holiday" || kind === "off" || kind === "leave") return { heading: "", rows: [] };
  const all = dayTimeline(person.name, week, day.key);
  const rows = all.filter((row) => row.kind !== "note" && row.kind !== "break" && !/^break$/i.test(row.label));
  return { heading: timelineHeading(day.lines, all), rows };
}

function timelineHtml(rows, heading = "", ctx = null) {
  if (!rows.length) return "";
  const title = heading ? `<p class="timeline-title">${esc(heading)}</p>` : "";
  const tickable = Boolean(ctx && ctx.week && ctx.day && ctx.personName);
  const items = rows.map((row) => {
    const base = `<span class="t-when">${esc(row.when)}</span><span class="t-what">${esc(row.label)}</span>`;
    if (!tickable || row.kind === "note" || row.kind === "break" || /^break$/i.test(row.label)) return `<li class="${esc(row.kind)}">${base}</li>`;
    const task = rowTickTask(heading, row);
    const done = taskDone(ctx.personName, ctx.day.iso, "", task);
    const editable = canTickFor(ctx.personName);
    const tick = `<label class="task-tick row-tick ${done ? "is-done" : ""}"><input type="checkbox" data-task-tick data-name="${attr(ctx.personName)}" data-date="${attr(ctx.day.iso)}" data-week="${attr(weekLabelOf(ctx.week))}" data-site="" data-task="${attr(task)}" ${done ? "checked" : ""} ${editable ? "" : "disabled"} aria-label="Done"><span>Done</span></label>`;
    return `<li class="${esc(row.kind)} ${done ? "done" : ""}">${base}${tick}</li>`;
  }).join("");
  return `${title}<ul class="timeline">${items}</ul>`;
}

function lineItem(line, week, day, personName) {
  const item = taskLine(line);
  const tone = item.sites.includes("Unit 3") && item.sites.includes("F2&F3") ? "both" : item.sites.includes("F2") ? "f2" : "u3";
  const label = (item.sites ? `<span class="badge ${tone}">${esc(item.sites)}</span> ` : "") + esc(item.text);
  if (!week || !day || !personName || !item.text || /^(LEAVE|HOLIDAY|OFF)$/i.test(item.text)) return `<li>${label}</li>`;
  const done = taskDone(personName, day.iso, item.sites || "", item.text);
  const editable = canTickFor(personName);
  const tick = `<label class="task-tick ${done ? "is-done" : ""}"><input type="checkbox" data-task-tick data-name="${attr(personName)}" data-date="${attr(day.iso)}" data-week="${attr(weekLabelOf(week))}" data-site="${attr(item.sites || "")}" data-task="${attr(item.text)}" ${done ? "checked" : ""} ${editable ? "" : "disabled"}><span>Done</span></label>`;
  return `<li class="task-line ${done ? "done" : ""}"><span class="task-text">${label}</span>${tick}</li>`;
}

function dayView(week) {
  const days = daysWithSaturday(weekDays(week), week.startIso);
  const selected = days.find((day) => day.key === state.dayKey) || days[0];
  if (!selected) return `<p class="hint">No days on this week.</p>`;
  const holiday = wholeDayHoliday(week, selected.key);
  const chips = days
    .map((day) => dayChip(day, selected.key, week))
    .join("");
  const half = isHalfDay(selected.iso) && !holiday ? `<p class="half-badge">Half day – finish 1 PM</p>` : "";
  const note = `<p class="expect-note">${esc(FORECAST_NOTE)}</p>`;
  const sites = holiday
    ? `<section class="banner"><h3>${esc(selected.label)}</h3><p>Holiday — LEDSone off</p></section>${note}${expectSitesHtml(week, selected.key, ["u3", "f2", "u4"])}`
    : `<h3 class="day-title">${esc(selected.label)}</h3>${half}${note}${dayHoursNote(selected)}<div class="day-layout">${week.sites.map((site) => siteBlock(site, selected.key, week)).join("")}</div>${expectSitesHtml(week, selected.key, ["u4"])}`;
  return `<section class="day-view"><div class="day-chips">${chips}</div>${sites}</section>`;
}

function dayChip(day, selectedKey, week) {
  const holiday = wholeDayHoliday(week, day.key);
  const half = isHalfDay(day.iso) && !holiday;
  const pressed = day.key === selectedKey;
  const mark = holiday ? `<small>Holiday</small>` : half ? `<small>Half day</small>` : "";
  const tone = holiday ? " holiday" : half ? " half" : "";
  return `<button type="button" class="day-chip${tone}" data-action="day" data-day="${day.key}" aria-pressed="${pressed}">${esc(day.shortLabel)}${mark}</button>`;
}

function siteBlock(site, key, week) {
  const rows = [];
  for (const task of site.tasks) {
    const day = task.days.find((item) => item.key === key);
    if (!day || !day.raw || day.holiday) continue;
    if (day.leave && !day.names.length) {
      rows.push(`<li><p class="task">${esc(noSundayFba(dayIso(week, key)) && /others/i.test(task.task) && /fba/i.test(task.task) ? 'Others' : task.task)}</p><p class="who">Leave</p></li>`);
      continue;
    }
    if (day.off || !day.names.length) continue;
    rows.push(`<li><p class="task">${esc(noSundayFba(dayIso(week, key)) && /others/i.test(task.task) && /fba/i.test(task.task) ? 'Others' : task.task)}</p><p class="who">${day.names.map((name) => esc(name)).join(", ")}</p></li>`);
  }
  const body = rows.length ? `<ul class="grid-list">${rows.join("")}</ul>` : `<p class="state">No task</p>`;
  const iso = dayIso(week, key);
  const ticks = iso && !wholeDayHoliday(week, key)
    ? checklistHtml({ iso, siteId: site.id, siteLabel: site.label, compact: true })
    : "";
  const expected = expectCardHtml({ iso, siteId: site.id, dayKey: key, people: crewCount(week, site.id, key), actualsToday: londonTodayIso() });
  const taskForecast = iso ? taskForecastHtml(iso, site.id) : "";
  return `<section class="site ${site.id}"><h3>${esc(site.label)}</h3>${expected}${taskForecast}${ticks}${body}</section>`;
}

function crewCount(week, siteId, dayKey) {
  if (siteId === "u4") return unit4Names(week, dayKey).length;
  const names = morningCrewNames(week, siteId, dayKey);
  return names.length;
}

function unit4Names(week, dayKey) {
  if (wholeDayHoliday(week, dayKey)) return [];
  const names = [];
  for (const site of week?.sites || []) {
    for (const task of site.tasks) {
      if (!/^unit\s*4\s*picking/i.test(task.task)) continue;
      const day = task.days.find((item) => item.key === dayKey);
      if (!day || day.holiday || day.off || day.leave) continue;
      for (const name of day.names || []) {
        if (name && !names.includes(name)) names.push(name);
      }
    }
  }
  return names;
}

function dayShare(personName, week, day) {
  if (!day?.iso) return "";
  return packingSites(personName, week, day.key)
    .map((site) => shareHtml({
      iso: day.iso,
      siteId: site.id,
      siteLabel: site.label,
      people: crewCount(week, site.id, day.key),
    }))
    .join("");
}

function forecastNoteFor(person, week) {
  const working = weekDays(week).some((day) => packingSites(person.name, week, day.key).length);
  return working ? `<p class="expect-note">${esc(FORECAST_NOTE)}</p>` : "";
}

function expectSitesHtml(week, dayKey, siteIds) {
  const iso = dayKey === "sat" ? saturdayDay(week.startIso)?.iso : dayIso(week, dayKey);
  return siteIds.map((siteId) => expectCardHtml({
    iso,
    siteId,
    dayKey,
    people: crewCount(week, siteId, dayKey),
    actualsToday: londonTodayIso(),
  })).join("");
}

function expectWeekHtml(week, days, siteIds) {
  const blocks = siteIds.map((siteId) => {
    const cards = days.map((day) => expectCardHtml({
      iso: day.iso,
      siteId,
      dayKey: day.key,
      people: crewCount(week, siteId, day.key),
      compact: true,
    })).join("");
    if (!cards) return "";
    const label = siteId === "u3" ? "Unit 3" : siteId === "f2" ? "F2&F3" : "Unit 4";
    return `<div class="expect-block"><h3>${esc(label)} expected orders</h3><div class="expect-row">${cards}</div></div>`;
  }).join("");
  if (!blocks) return "";
  return `<div class="expect-week"><p class="expect-note">${esc(FORECAST_NOTE)}</p>${blocks}</div>`;
}

function courierStrip(person) {
  const today = londonTodayIso();
  const home = state.weeks.find((week) => week.startIso && today >= week.startIso && today <= week.endIso);
  if (!home) return "";
  const key = dayKeyForIso(home, today);
  if (!key || wholeDayHoliday(home, key)) return "";
  return packingSites(person.name, home, key)
    .map((site) => checklistHtml({ iso: today, siteId: site.id, siteLabel: site.label }))
    .join("");
}

function syncCourierTicks(week) {
  const script = (ISSUES_SCRIPT_URL || "").trim();
  if (!script || !week) return;
  const dates = new Set();
  const today = londonTodayIso();
  if (week.startIso && today >= week.startIso && today <= week.endIso) dates.add(today);
  if (state.view === "day") {
    const iso = dayIso(week, state.dayKey);
    if (iso) dates.add(iso);
  }
  syncCourierTicks.seen = syncCourierTicks.seen || new Set();
  for (const iso of dates) {
    const token = `${script}|${iso}`;
    if (syncCourierTicks.seen.has(token)) continue;
    syncCourierTicks.seen.add(token);
    pullCourierTicks(script, iso).then((rows) => {
      if (mergeServerTicks(iso, rows) && state.view !== "issues") render({ keepScroll: true });
    });
  }
}

function postTick(result) {
  postCourierTick(ISSUES_SCRIPT_URL, {
    timestamp: sriLankaStamp(),
    date: result.iso,
    siteId: result.siteId,
    site: result.site,
    courier: result.courier,
    name: result.name,
    tickedAt: result.at || "",
    status: result.status,
  }).catch(() => {});
}

function dayHoursNote(day) {
  const lines = dayClockLines(day.key, day.iso);
  if (!lines.length) return "";
  const who = isHalfDay(day.iso)
    ? "Computer 1, Computer 2 and Packing only. Half day – finish 1 PM. No 12:00 break. 2nd picking 11:30–12:00, DPD first. Picking and packing done by 12:30. Then manifest, counting, hold orders and a quick tidy."
    : "Computer 1, Computer 2 and Packing only. Break 12:00–12:30. 2nd round at 12:30. Picking and packing finished by 15:00. Box filling 15:00–16:00.";
  return `<details class="hours-card">
    <summary>Working hours</summary>
    <ul class="hours-list">
      <li><span>Who</span> ${who}</li>
      ${lines.map((line) => `<li><span>${esc(line.label)}</span> ${esc(line.text)}</li>`).join("")}
    </ul>
  </details>`;
}

function weekView(week) {
  const days = daysWithSaturday(weekDays(week), week.startIso);
  const grid = GRIDS.has(state.weekGrid) ? state.weekGrid : "u3";
  let body = `<p class="hint">No tasks on this week.</p>`;
  if (grid === "people") {
    body = personTable(week, days) || `<p class="hint">No people on this week.</p>`;
  } else {
    const site = week.sites.find((item) => item.id === grid);
    if (site) body = weekTable(site, days, week);
  }
  const expectSites = grid === "people" ? ["u3", "f2", "u4"] : grid === "u3" ? ["u3", "u4"] : [grid];
  return `<section class="week-view">
    <div class="grid-switch" role="tablist" aria-label="Week grid">
      ${gridButton("u3", "Unit 3")}
      ${gridButton("f2", "F2&F3")}
      ${gridButton("people", "Per person")}
    </div>
    ${grid === "u3" || grid === "f2" ? pdfButtonHtml() : ""}
    ${expectWeekHtml(week, days, expectSites)}
    ${hoursCard()}
    ${body}
  </section>`;
}

function pdfButtonHtml() {
  return `<div class="pdf-row"><button type="button" class="pdf-btn" data-action="pdf">⬇ Download PDF</button><span class="pdf-status" data-pdf-status role="status"></span></div>`;
}

function pdfCell(task, day, week) {
  if (day.key === "sat" || wholeDayHoliday(week, day.key)) return { text: "Holiday", tone: "holiday" };
  const cell = task.days.find((item) => item.key === day.key);
  if (!cell || !cell.raw) return { text: "", tone: "" };
  if (cell.holiday) return { text: "Holiday", tone: "holiday" };
  if (cell.leave && !cell.names.length) return { text: "Leave", tone: "leave" };
  if (cell.off || !cell.names.length) return { text: "", tone: "" };
  return { text: cell.names.join(", "), tone: "" };
}

function weekPdfModel(week, site, days) {
  const tasks = site.tasks.filter((task) => task.added || task.days.some((day) => day.raw));
  const head = days.map((day) => {
    const holiday = wholeDayHoliday(week, day.key);
    const half = isHalfDay(day.iso) && !holiday;
    return {
      text: day.shortLabel,
      sub: holiday ? "Holiday – LEDSone off" : half ? "Half day – finish 1 PM" : "",
      tone: holiday ? "holiday" : half ? "half" : "",
    };
  });
  const rows = tasks.map((task) => [{ text: task.task, tone: "" }, ...days.map((day) => pdfCell(task, day, week))]);
  const notes = [week.note].filter(Boolean);
  return { title: weekHeading(week.tabName), draft: Boolean(week.draft), notes, siteLabel: site.label, head, rows };
}

async function downloadWeekPdf(button) {
  const week = currentWeek();
  const grid = GRIDS.has(state.weekGrid) ? state.weekGrid : "u3";
  const site = week && (grid === "u3" || grid === "f2") ? week.sites.find((item) => item.id === grid) : null;
  const status = document.querySelector("[data-pdf-status]");
  if (!week || !site) return;
  button.disabled = true;
  if (status) status.textContent = "Preparing PDF…";
  try {
    const JsPDF = await loadPdfLibs();
    const days = daysWithSaturday(weekDays(week), week.startIso);
    const doc = buildWeekPdf(JsPDF, weekPdfModel(week, site, days));
    savePdf(doc, pdfFileName(site, rangeFromTab(week.tabName), week.tabName));
    if (status) status.textContent = "";
  } catch (error) {
    if (status) status.textContent = "Could not make the PDF. Check the internet and try again.";
  } finally {
    button.disabled = false;
  }
}

function gridButton(grid, label) {
  const pressed = state.weekGrid === grid;
  return `<button type="button" role="tab" data-action="grid" data-grid="${grid}" aria-selected="${pressed}" aria-pressed="${pressed}">${esc(label)}</button>`;
}

function hoursCard() {
  const plans = workingHoursPlan().map((line) => `<li><span>${esc(line.label)}</span> ${esc(line.text)}</li>`).join("");
  return `<details class="hours-card"${state.hoursOpen ? " open" : ""}>
    <summary>Working hours</summary>
    <ul class="hours-list">
      <li><span>Who</span> Computer 1 is the main PC: labels and couriers. Computer 2 does packlists 2 to 4, then 5 to 15, then Except. Packing does the Single packlist. F2&amp;F3 uses the same site plan for all three rows.</li>
      <li><span>How many people</span> Two of those rows for one person are merged. Several people on one row share that row. An empty row goes to the closest person: Single to Computer 2, the 2 to 4 packlists to Packing, the main PC to Computer 2.</li>
      <li><span>Every working day</span> Break 12:00–12:30. 2nd round at 12:30. Picking and packing finished by 15:00. 15:00–16:00 box filling and tidying. Not on Saturday. Not on a holiday.</li>
      <li><span>Half days</span> Thu 24 Dec and Thu 31 Dec finish at 1 PM. No 12:00 break. The morning picking, packlists and couriers keep their usual clocks. 2nd picking is 11:30–12:00, DPD first. Picking and packing are done by 12:30. 12:30–13:00 is the manifest, counting, hold orders and a quick tidy.</li>
      <li><span>Couriers</span> DHL pack by 9:00, collection 10:00. UPS pack by 11:00, collection 12:00. DPD pack by 13:00, collection 14:00. Amazon pack by 14:00, collection 15:00. Royal Mail pack by 14:30, collection 15:30. Evri pack by 14:45, collection 15:45.</li>
      ${plans}
    </ul>
  </details>`;
}

function weekTable(site, days, week) {
  const tasks = site.tasks.filter((task) => task.added || task.days.some((day) => day.raw));
  const head = days.map((day) => {
    const holiday = wholeDayHoliday(week, day.key);
    const half = isHalfDay(day.iso) && !holiday;
    const mark = holiday ? `<small>Holiday — LEDSone off</small>` : half ? `<small>Half day – finish 1 PM</small>` : "";
    const tone = holiday ? "holiday" : half ? "half" : "";
    return `<th class="${tone}">${esc(day.shortLabel)}${mark}</th>`;
  }).join("");
  const rows = tasks.map((task) => {
    const cells = days.map((day) => weekCell(task, day, week, site.id)).join("");
    return `<tr><th><span class="task-name">${esc(task.task)}</span>${deleteRowButtonHtml({ week, siteId: site.id, task, user: login.user })}</th>${cells}</tr>`;
  }).join("");
  return `<section class="site-table ${site.id}"><h3>${esc(site.label)}</h3><div class="week-scroll"><table class="grid-table week-grid"><thead><tr><th>Task</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>${addTaskBarHtml({ week, siteId: site.id, user: login.user })}</section>`;
}

function weekCell(task, day, week, siteId = "") {
  if (day.key === "sat" || wholeDayHoliday(week, day.key)) {
    return `<td class="holiday">Holiday</td>`;
  }
  const cell = task.days.find((item) => item.key === day.key);
  if (cell && cell.holiday) return `<td class="holiday">Holiday</td>`;
  const editBtn = siteId && cell ? editButtonHtml({ week, siteId, task, day, user: login.user }) : "";
  const clashNames = cell && cell.names && cell.names.length ? gridClashNames(week, day.key, cell.names) : [];
  const clashMark = clashNames.length ? `<small class="clash-note">⚠ ${esc(clashNames.join(", "))}: off/leave</small>` : "";
  if (editBtn) {
    const tone = cell.leave && !cell.names.length ? " leave" : "";
    return `<td class="editable${tone}${clashNames.length ? " clash" : ""}">${editBtn}${clashMark}</td>`;
  }
  if (!cell || !cell.raw) return `<td></td>`;
  if (cell.leave && !cell.names.length) return `<td class="leave">Leave</td>`;
  if (cell.off || !cell.names.length) return `<td></td>`;
  return `<td class="${clashNames.length ? "clash" : ""}">${esc(cell.names.join(", "))}${clashMark}</td>`;
}

function renderEditDialog() {
  let root = document.querySelector("#edit-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "edit-root";
    document.body.appendChild(root);
  }
  root.innerHTML = editDialogHtml();
}

bindEdit({
  rerender: renderEditDialog,
  reload: async () => { renderEditDialog(); await refresh(); },
  user: () => login.user,
});

function personTable(week, days) {
  if (!week.people.length) return "";
  const head = days.map((day) => {
    const holiday = wholeDayHoliday(week, day.key);
    const half = isHalfDay(day.iso) && !holiday;
    const mark = half ? `<small>Half day – finish 1 PM</small>` : "";
    return `<th class="${holiday ? "holiday" : half ? "half" : ""}">${esc(day.shortLabel)}${mark}</th>`;
  }).join("");
  const rows = week.people.map((person) => {
    const info = dayOffInfo(person.dayOff);
    const cells = days.map((day) => personGridCell(person, day, week, info.keys)).join("");
    const offs = DAY_ORDER.filter((key) => key !== "sat" && info.keys.has(key)).map((key) => DAY_FULL[key]);
    const notes = info.notes.join(". ");
    const offText = [offs.join(", "), notes].filter(Boolean).join(". ");
    return `<tr><th>${esc(person.name)}</th>${cells}<td>${esc(offText)}</td></tr>`;
  }).join("");
  return `<section class="site-table people"><h3>Per person</h3><div class="week-scroll"><table class="grid-table"><thead><tr><th>Name</th>${head}<th>Day off</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function personGridCell(person, day, week, offKeys) {
  if (day.key === "sat") return `<td class="holiday">Holiday</td>`;
  const cell = person.days.find((item) => item.key === day.key);
  if (!cell) return `<td></td>`;
  const kind = personDayKind(cell, week, offKeys);
  if (kind === "holiday") return `<td class="holiday">Holiday</td>`;
  if (kind === "off") return `<td class="off">Day off</td>`;
  if (kind === "leave") return `<td class="leave">Leave</td>`;
  if (kind === "empty") return `<td></td>`;
  const text = cell.lines.map((line) => taskLine(line).text).join(", ");
  if (cell.clash) {
    const note0 = morningGridNote(person.name, cell.lines, week, day.key);
    const time0 = note0 ? `<small class="cell-time">${note0.split("\n").map((line) => esc(line)).join("<br>")}</small>` : "";
    return `<td class="clash">${esc(text)}${time0}${clashNoteHtml(cell)}</td>`;
  }
  const note = morningGridNote(person.name, cell.lines, week, day.key);
  const time = note
    ? `<small class="cell-time">${note.split("\n").map((line) => esc(line)).join("<br>")}</small>`
    : "";
  const half = isHalfDay(day.iso) ? `<span class="half-badge">Half day – finish 1 PM</span>` : "";
  return `<td>${half}${esc(text)}${time}</td>`;
}


const ISSUE_LANGS = { "ta-IN": "Tamil", "en-GB": "English" };
const ISSUE_LANG_KEY = "ledsone-rota-issue-lang";

function issueLang() {
  const saved = localStorage.getItem(ISSUE_LANG_KEY);
  return ISSUE_LANGS[saved] ? saved : "ta-IN";
}

function langLabel(code) {
  if (code === "ta-IN" || code === "ta") return "Tamil";
  if (code === "en-GB" || code === "en") return "English";
  return code ? String(code) : "Typed";
}

// Value sent to the office form stays as before (Tamil in Tamil script).
function formLangLabel(code) {
  if (code === "ta-IN" || code === "ta") return "தமிழ்";
  return langLabel(code);
}

function setIssueLang(lang) {
  if (!ISSUE_LANGS[lang]) return;
  const fields = readIssueForm();
  localStorage.setItem(ISSUE_LANG_KEY, lang);
  stopMic();
  render({ keepScroll: true });
  fillIssueForm(fields);
}

function readIssueForm() {
  return {
    name: document.querySelector("#issue-name")?.value || "",
    date: document.querySelector("#issue-date")?.value || "",
    site: document.querySelector("#issue-site")?.value || "",
    issue: document.querySelector("#issue-text")?.value || "",
  };
}

function issuesView(week) {
  const names = week.people.map((person) => person.name);
  const selected = names.includes(state.person) ? state.person : "";
  const options = ['<option value="">Choose name</option>']
    .concat(names.map((name) => '<option value="' + attr(name) + '"' + (name === selected ? " selected" : "") + '>' + esc(name) + '</option>'))
    .join("");
  const lang = issueLang();
  const canSpeak = speechSupported() || recordingSupported();
  const mic = canSpeak ? '<div class="mic-row"><button type="button" class="mic" data-action="mic">🎤 Speak</button><button type="button" class="retake live-retake" data-action="retake-live" hidden>↺ Retake</button></div>' : "";
  const langButtons = Object.entries(ISSUE_LANGS).map(([code, label]) =>
    '<button type="button" class="lang" data-action="issue-lang" data-lang="' + code + '" aria-pressed="' + (lang === code) + '">' + label + '</button>').join("");
  const central = issuesCentral();
  const pending = readLocalIssues().filter((item) => central && (item.sent === false || (item.audioQueued && item.audioSent === false))).length;
  let storeNote = central
    ? (pending ? '<p class="hint">' + pending + ' issue' + (pending === 1 ? "" : "s") + ' not sent yet. <button type="button" class="link-btn" data-action="send-pending">Send now</button></p>' : "")
    : '<p class="hint">Kept on this phone only.</p>';
  if (issuesFormActive()) {
    storeNote = issuesAudioActive()
      ? '<p class="hint">Sent to the office with the recording.</p>' + storeNote
      : '<p class="hint">Sent to the office. Voice recording stays on this phone.</p>' + storeNote;
  }
  return '<section class="issues">'
    + '<h3>Report a problem</h3>'
    + storeNote
    + '<label for="issue-name">Name</label>'
    + (isStaff()
      ? '<input id="issue-name" type="text" value="' + attr(login.user.person || login.user.name) + '" readonly aria-readonly="true">'
      : '<select id="issue-name">' + options + '</select>')
    + '<label for="issue-date">Date</label>'
    + '<input id="issue-date" type="date" value="' + attr(londonTodayIso()) + '">'
    + '<label for="issue-site">Site</label>'
    + '<select id="issue-site">'
    + '<option value="">Choose site</option>'
    + '<option>Unit 3</option>'
    + '<option>F2&amp;F3</option>'
    + '<option>Other</option>'
    + '</select>'
    + '<p class="lang-label" id="issue-lang-label">Speaking language:</p>'
    + '<div class="lang-switch" role="group" aria-labelledby="issue-lang-label">' + langButtons + '</div>'
    + '<label for="issue-text">What is wrong?</label>'
    + '<div class="issue-box">'
    + '<textarea id="issue-text" rows="4" lang="' + (lang === "ta-IN" ? "ta" : "en") + '" placeholder="Speak or type the problem"></textarea>'
    + mic
    + '<div class="take-review" data-take-review hidden></div>'
    + (canSpeak ? '<p class="hint mic-after">After Stop you can listen and check</p>' : "")
    + '<p class="hint mic-hint" data-mic-hint>' + (canSpeak ? (speechSupported() ? "Tap Speak, talk, then tap Stop. You can also type." : "Tap Speak to record your voice, then type the problem.") : "Voice is not supported in this browser. Please type.") + '</p>'
    + '</div>'
    + (state.issueError ? '<p class="alert" role="alert">' + esc(state.issueError) + '</p>' : "")
    + (state.issueSaved ? '<p class="saved" role="status">' + esc(state.issueSaved) + '</p>' : "")
    + '<button type="button" class="save" data-action="save-issue">Send</button>'
    + '<div class="history-head"><h3>Issue history</h3>'
    + (visibleIssues().length ? '<button type="button" class="clear-all" data-action="clear-issues">Clear all</button>' : "")
    + '</div>'
    + '<div data-issue-list>' + issueListHtml() + '</div>'
    + '</section>';
}

function visibleIssues() {
  if (!isStaff()) return state.issues;
  const me = login.user.person || login.user.name;
  return state.issues.filter((issue) => issue.name === me);
}

function issueListHtml() {
  return visibleIssues().length
    ? '<ul class="issue-list">' + visibleIssues().map(issueItem).join("") + '</ul>'
    : '<p class="hint">No issues yet.</p>';
}

function issueItem(issue) {
  const when = issue.timestampUk || issue.timestamp || "";
  const zone = issue.timestampUk ? " UK" : " Sri Lanka";
  const lang = issue.language ? langLabel(issue.language) : "Typed";
  const central = issuesCentral();
  const where = central ? (issue.sent === false ? (issue.formQueued ? "Saved, will send" : "Not sent yet") : (issue.audioQueued && issue.audioSent === false ? "Sent · Recording not sent, will retry" : (issue.audioSent ? "Sent with recording" : "Sent"))) : "On this phone";
  const play = issue.hasAudio || issue.audioUrl
    ? '<button type="button" class="play" data-action="play-issue" data-id="' + attr(issue.id) + '"' + (issue.audioUrl ? ' data-url="' + attr(issue.audioUrl) + '"' : "") + '>▶ Play</button>'
    : '<span class="meta">No recording</span>';
  return '<li>'
    + '<p class="when">' + esc(when) + zone + ' · ' + esc(issue.name) + ' · ' + esc(lang) + '</p>'
    + '<p class="issue-text" lang="' + (issue.language === "ta-IN" ? "ta" : "en") + '">' + esc(issue.issue) + '</p>'
    + '<p class="meta">' + esc(issue.site || "") + (issue.date ? ' · for ' + esc(issue.date) : "") + ' · ' + esc(where) + '</p>'
    + '<div class="play-row">' + play
    + '<button type="button" class="delete-issue" data-action="delete-issue" data-id="' + attr(issue.id) + '">🗑 Delete</button>'
    + '</div>'
    + '</li>';
}

const QUEUE_NOTE = " It is not sent yet; it will also be removed from the send queue.";
const PHONE_NOTE = " This removes it only from this phone's history.";

function isQueued(issue) {
  return Boolean(issue && ((issue.sent === false && (issue.formQueued || issuesCentral())) || (issue.audioQueued && issue.audioSent === false)));
}

function refreshIssueList() {
  state.issues = readLocalIssues();
  render({ keepScroll: true });
}

// Deletes only from this phone (local history + saved audio). Nothing already sent to the office is removed.
async function deleteIssue(id) {
  const issues = readLocalIssues();
  const item = issues.find((issue) => issue.id === id);
  if (!item) return;
  const text = "Delete this?" + PHONE_NOTE + (isQueued(item) ? QUEUE_NOTE : "");
  if (!window.confirm(text)) return;
  writeLocalIssues(issues.filter((issue) => issue.id !== id));
  if (item.hasAudio) { try { await deleteAudio(id); } catch { /* ignore */ } }
  refreshIssueList();
}

async function clearIssues() {
  const all = readLocalIssues();
  const me = isStaff() ? (login.user.person || login.user.name) : "";
  const issues = isStaff() ? all.filter((item) => item.name === me) : all;
  const keep = isStaff() ? all.filter((item) => item.name !== me) : [];
  if (!issues.length) return;
  const queued = issues.some(isQueued);
  const text = "Delete all?" + PHONE_NOTE + (queued ? QUEUE_NOTE : "");
  if (!window.confirm(text)) return;
  writeLocalIssues(keep);
  for (const item of issues) {
    if (item.hasAudio) { try { await deleteAudio(item.id); } catch { /* ignore */ } }
  }
  refreshIssueList();
}

async function playIssue(button) {
  const row = button.closest("li") || button.parentElement;
  let audio = row.querySelector("audio");
  if (!audio) {
    let src = "";
    try {
      const blob = await getAudio(button.dataset.id);
      if (blob) src = URL.createObjectURL(blob);
    } catch { /* fall back to the Drive link */ }
    if (!src && button.dataset.url) src = button.dataset.url;
    if (!src) {
      button.textContent = "Recording not on this phone";
      return;
    }
    audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "auto";
    audio.src = src;
    row.querySelector(".play-row").appendChild(audio);
  }
  audio.play().catch(() => {});
}

function speechSupported() {
  return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
}

let recognition = null;
let pendingAudio = null;
let pendingStop = null;
let takeBaseText = "";
let reviewUrl = "";

function hideTakeReview() {
  const box = document.querySelector("[data-take-review]");
  if (box) { box.hidden = true; box.innerHTML = ""; }
  if (reviewUrl) { URL.revokeObjectURL(reviewUrl); reviewUrl = ""; }
  document.querySelectorAll('[data-action="mic"]').forEach((item) => { item.hidden = false; });
}

function showTakeReview(blob) {
  const box = document.querySelector("[data-take-review]");
  if (!box) return;
  if (reviewUrl) { URL.revokeObjectURL(reviewUrl); reviewUrl = ""; }
  let player = "";
  if (blob) {
    reviewUrl = URL.createObjectURL(blob);
    player = '<audio controls preload="auto" src="' + reviewUrl + '"></audio>';
  }
  box.innerHTML = '<p class="take-title">Check your recording</p>'
    + player
    + '<p class="hint">Wrong words? Fix them by typing in the box above.</p>'
    + '<div class="take-actions">'
    + (speechSupported() || recordingSupported() ? '<button type="button" class="mic" data-action="mic" data-review-mic>🎤 Record</button>' : "")
    + '<button type="button" class="retake" data-action="retake-issue">↺ Retake</button>'
    + '<button type="button" class="save" data-action="save-issue">✓ Send</button>'
    + '</div>';
  box.hidden = false;
  document.querySelectorAll('.mic-row [data-action="mic"]').forEach((item) => { item.hidden = true; });
  setMicHint("");
}

async function retakeIssue() {
  await restartTake();
}

let retakeBusy = false;

// Retake (during recording or after Stop): throw away this take and its words, then record again straight away.
async function restartTake() {
  if (retakeBusy) return;
  retakeBusy = true;
  try {
    if (pendingStop) { try { await pendingStop; } catch { /* ignore */ } pendingStop = null; }
    const base = takeBaseText;
    await discardVoice();
    pendingAudio = null;
    hideTakeReview();
    const field = document.querySelector("#issue-text");
    if (field) field.value = base;
    takeBaseText = base;
    setMicIdle();
    const mic = document.querySelector('.mic-row [data-action="mic"]');
    if (mic) {
      mic.hidden = false;
      await startTake(mic, { keepBase: true });
    }
  } finally {
    retakeBusy = false;
  }
}
let micLive = false;

function setLiveRetake(show) {
  document.querySelectorAll('[data-action="retake-live"]').forEach((item) => { item.hidden = !show; });
}

// Retake while still recording: throw away this take and the words heard so far, then record again straight away.
async function retakeLive() {
  await restartTake();
}

// Stop recognition and recorder, and wait until the old recognition has really ended,
// so a new SpeechRecognition can start without InvalidStateError.
async function discardVoice() {
  micLive = false;
  const old = recognition;
  recognition = null;
  if (old) {
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      old.onresult = null;
      old.onerror = null;
      old.onend = finish;
      try { old.abort(); } catch {
        try { old.stop(); } catch { finish(); }
      }
      setTimeout(finish, 1500);
    });
    old.onend = null;
  }
  try { await stopRecording(); } catch { /* nothing recorded */ }
}

function stopMic() {
  if (recognition) {
    recognition.onend = null;
    recognition.onresult = null;
    try { recognition.abort(); } catch {
      try { recognition.stop(); } catch { /* already stopped */ }
    }
    recognition = null;
  }
}

function toggleMic(button) {
  const field = document.querySelector("#issue-text");
  if (!field) return;
  const fromReview = button.hasAttribute("data-review-mic");
  const mainMic = document.querySelector('.mic-row [data-action="mic"]') || button;
  if (!speechSupported()) {
    toggleRecordOnly(mainMic, fromReview);
    return;
  }
  if (!fromReview && (micLive || recognition || isRecording())) {
    pendingStop = finishVoice().then((blob) => { if (blob) pendingAudio = blob; showTakeReview(blob); });
    button.textContent = "🎤 Speak";
    button.classList.remove("live");
    return;
  }
  if (fromReview) {
    // Record more after Stop: keep the checked take and its words, add to them.
    pendingStop = null;
  } else {
    pendingAudio = null;
  }
  hideTakeReview();
  startTake(mainMic, { keepBase: false, append: fromReview });
}

async function startTake(button, { keepBase = false, append = false } = {}) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const field = document.querySelector("#issue-text");
  if (!field) return;
  if (!Rec) {
    await toggleRecordOnly(button, append, true);
    return;
  }
  if (recognition || isRecording()) await discardVoice();
  const base = keepBase ? takeBaseText : field.value.trim();
  takeBaseText = base;
  if (!append) pendingAudio = null;
  state.issueSpoken = issueLang();
  beginRecording();
  const handlers = {
    onresult: (event) => {
      const said = [...event.results].map((result) => result[0].transcript).join("").trim();
      field.value = base && said ? base + " " + said : said || base;
    },
    onerror: (event) => {
      const code = event && event.error;
      if (code && code !== "no-speech" && code !== "aborted") {
        setMicHint(code === "not-allowed" ? "Microphone blocked. Allow the microphone, or type." : "Speech-to-text stopped. Your voice is still recorded; you can type the problem.");
      }
    },
    onend: () => {
      if (recognition && recognition !== this) return;
      recognition = null;
      if (micLive && state.micRestarts < 20) {
        state.micRestarts += 1;
        try {
          recognition = new Rec();
          recognition.lang = issueLang();
          recognition.interimResults = true;
          Object.assign(recognition, handlers);
          recognition.start();
        } catch { recognition = null; }
      }
    },
  };
  micLive = true;
  state.micRestarts = 0;
  button.textContent = "■ Stop";
  button.classList.add("live");
  setLiveRetake(true);
  const launch = () => {
    const rec = new Rec();
    rec.lang = issueLang();
    rec.interimResults = true;
    Object.assign(rec, handlers);
    recognition = rec;
    rec.start();
  };
  try {
    launch();
  } catch {
    recognition = null;
    // Old recognition may still be closing: try once more shortly.
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (micLive && !recognition) {
      try { launch(); } catch { recognition = null; }
    }
  }
}

function setMicHint(text) {
  const hint = document.querySelector("[data-mic-hint]");
  if (hint) hint.textContent = text;
}

function setMicIdle() {
  micLive = false;
  document.querySelectorAll('[data-action="mic"]').forEach((item) => {
    item.textContent = "🎤 Speak";
    item.classList.remove("live");
  });
  setLiveRetake(false);
}

async function beginRecording() {
  if (!recordingSupported()) return;
  try {
    await startRecording();
    setMicHint("Listening and recording… tap Stop when finished.");
  } catch {
    setMicHint("Microphone not available. Please type the problem.");
  }
}

async function finishVoice() {
  micLive = false;
  stopMic();
  let blob = null;
  try { blob = await stopRecording(); } catch { blob = null; }
  setMicIdle();
  return blob;
}

async function toggleRecordOnly(button, append = false, forceStart = false) {
  if (!forceStart && isRecording()) {
    const blob = await stopRecording();
    if (blob) pendingAudio = blob;
    button.textContent = "🎤 Speak";
    button.classList.remove("live");
    setLiveRetake(false);
    showTakeReview(blob);
    return;
  }
  if (isRecording()) { try { await stopRecording(); } catch { /* ignore */ } }
  if (!append) pendingAudio = null;
  hideTakeReview();
  if (!forceStart || !append) takeBaseText = (document.querySelector("#issue-text")?.value || "").trim();
  state.issueSpoken = issueLang();
  try {
    await startRecording();
    button.textContent = "■ Stop";
    button.classList.add("live");
    setLiveRetake(true);
    setMicHint("Recording… tap Stop when finished, then type the problem.");
  } catch {
    setMicHint("Microphone not available. Please type the problem.");
  }
}

function readLocalIssues() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ISSUES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalIssues(issues) {
  localStorage.setItem(ISSUES_KEY, JSON.stringify(issues.slice(0, 40)));
}

function cleanIssue(fields) {
  const name = String(fields.name || "").trim();
  const date = String(fields.date || "").trim();
  const site = String(fields.site || "").trim();
  const issue = String(fields.issue || "").trim();
  if (!name || name.length > 80) throw new Error("Choose your name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose a date");
  if (!ISSUE_SITES.has(site)) throw new Error("Choose a site");
  if (!issue || issue.length > 2000) throw new Error("Write the problem");
  return { name, date, site, issue };
}

function sriLankaStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}


function ukStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "";
  return pick("year") + "-" + pick("month") + "-" + pick("day") + " " + pick("hour") + ":" + pick("minute");
}

async function postIssue(saved, blob) {
  const script = (ISSUES_SCRIPT_URL || "").trim();
  if (!script) return { sent: false, audioUrl: "" };
  const body = {
    kind: "voice-issue",
    id: saved.id,
    timestamp: saved.timestamp,
    timestampUk: saved.timestampUk,
    name: saved.name,
    date: saved.date,
    site: saved.site,
    language: saved.language,
    transcript: saved.issue,
    issue: saved.issue,
    status: "",
  };
  if (blob) {
    body.audioBase64 = await blobToBase64(blob);
    body.audioMime = blob.type || "audio/webm";
    body.audioExt = extFor(blob.type);
  }
  const response = await fetch(script, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
  let result = null;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || (result && result.ok === false)) throw new Error("send failed");
  return { sent: true, audioUrl: (result && result.audioUrl) || "" };
}

async function saveIssue() {
  const fields = readIssueForm();
  state.issueError = "";
  state.issueSaved = "";
  if (pendingStop) { await pendingStop; pendingStop = null; }
  const recorded = await finishVoice();
  const blob = recorded || pendingAudio;
  let cleaned;
  try {
    if (blob && !String(fields.issue || "").trim()) fields.issue = "(Voice recording, no transcript)";
    cleaned = cleanIssue(fields);
  } catch (error) {
    state.issueError = error.message || "Could not save";
    render({ keepScroll: true });
    fillIssueForm(fields);
    return;
  }
  const saved = {
    id: newIssueId(),
    timestamp: sriLankaStamp(),
    timestampUk: ukStamp(),
    name: cleaned.name,
    date: cleaned.date,
    site: cleaned.site,
    issue: cleaned.issue,
    language: state.issueSpoken || "",
    hasAudio: Boolean(blob),
    audioUrl: "",
    sent: false,
    status: "",
  };
  if (blob) {
    try { await putAudio(saved.id, blob); } catch { saved.hasAudio = false; }
  }
  pendingAudio = null;
  takeBaseText = "";
  state.issueSpoken = "";
  if (issuesFormActive()) {
    saved.formQueued = true;
    saved.sent = false;
    try {
      await postIssueToForm(saved);
      saved.sent = true;
      saved.formQueued = false;
      state.issueSaved = "Sent";
    } catch {
      state.issueSaved = "Saved, will send";
    }
    if (blob && issuesAudioActive()) {
      saved.audioQueued = true;
      saved.audioSent = false;
      try {
        await postAudioToScript(saved, blob);
        saved.audioSent = true;
        saved.audioQueued = false;
        if (saved.sent) state.issueSaved = "Sent with recording";
      } catch {
        if (saved.sent) state.issueSaved = "Sent. Recording not sent, will retry";
      }
    }
  } else if (Boolean((ISSUES_SCRIPT_URL || "").trim())) {
    try {
      const result = await postIssue(saved, blob);
      saved.sent = result.sent;
      saved.audioUrl = result.audioUrl;
      state.issueSaved = "Saved and sent";
    } catch {
      state.issueError = "Could not send. Kept on this phone; use Send now later.";
    }
  } else {
    state.issueSaved = "Saved on this phone";
  }
  state.issues = [saved, ...readLocalIssues().filter((item) => item.id !== saved.id)];
  writeLocalIssues(state.issues);
  render({ keepScroll: true });
}

function issuesFormActive() {
  return Boolean((ISSUES_FORM_URL || "").trim());
}

function issuesAudioActive() {
  return Boolean((ISSUES_AUDIO_URL || "").trim());
}

function issuesCentral() {
  return issuesFormActive() || Boolean((ISSUES_SCRIPT_URL || "").trim());
}

function newIssueId() {
  const stamp = sriLankaStamp().replace(/[-: ]/g, "");
  let rand = "";
  try {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    rand = Math.random().toString(36).slice(2, 10);
  }
  return "ISS-" + stamp + "-" + rand;
}

async function postIssueToForm(item) {
  if (navigator.onLine === false) throw new Error("offline");
  const f = ISSUES_FORM_FIELDS;
  const body = new URLSearchParams();
  body.set(f.name, item.name || "");
  body.set(f.date, item.date || "");
  body.set(f.site, item.site || "");
  body.set(f.language, item.language ? formLangLabel(item.language) : "Typed");

  body.set(f.transcript, item.issue || "");
  body.set(f.issueId, item.id || "");
  body.set(f.timestampLk, item.timestamp || "");
  body.set(f.timestampUk, item.timestampUk || "");
  body.set(f.source, ISSUES_FORM_SOURCE);
  // Google Forms answers cross-origin posts with an opaque response; no error means sent.
  await fetch(ISSUES_FORM_URL, { method: "POST", mode: "no-cors", body });
}

async function postAudioToScript(item, blob) {
  if (navigator.onLine === false) throw new Error("offline");
  const audioUrl = (ISSUES_AUDIO_URL || "").trim();
  if (!audioUrl) throw new Error("no audio endpoint");
  const audioBase64 = await blobToBase64(blob);
  if (!audioBase64) throw new Error("empty audio");
  const mime = String(blob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
  const payload = {
    issueId: item.id || "",
    audioBase64,
    audioMime: mime,
    audioExt: extFor(mime),
    name: item.name || "",
    date: item.date || "",
    site: item.site || "",
    timestampUk: item.timestampUk || "",
  };
  // Simple text/plain POST with mode "no-cors" avoids CORS preflight and Apps Script 302 redirect blocks on mobile Safari/Chrome.
  await fetch(audioUrl, {
    method: "POST",
    mode: "no-cors",
    cache: "no-store",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  });
}

let formRetryRunning = false;
async function retryQueuedFormIssues() {
  if (!issuesFormActive() || formRetryRunning || navigator.onLine === false) return;
  const list = readLocalIssues();
  const queuedText = list.filter((item) => item.formQueued && item.sent === false);
  const queuedAudio = issuesAudioActive()
    ? list.filter((item) => item.audioQueued && item.audioSent === false && item.hasAudio)
    : [];
  if (!queuedText.length && !queuedAudio.length) return;
  formRetryRunning = true;
  const textDone = new Set();
  const audioDone = new Set();
  try {
    for (const item of queuedText) {
      try { await postIssueToForm(item); textDone.add(item.id); } catch { /* stay queued */ }
    }
    for (const item of queuedAudio) {
      try {
        const blob = await getAudio(item.id);
        if (!blob) continue;
        await postAudioToScript(item, blob);
        audioDone.add(item.id);
      } catch { /* stay queued */ }
    }
  } finally {
    formRetryRunning = false;
  }
  if (!textDone.size && !audioDone.size) return;
  const issues = readLocalIssues();
  for (const item of issues) {
    if (textDone.has(item.id)) { item.sent = true; item.formQueued = false; }
    if (audioDone.has(item.id)) { item.audioSent = true; item.audioQueued = false; }
  }
  writeLocalIssues(issues);
  state.issues = issues;
  if (state.view === "issues") render({ keepScroll: true });
}

async function sendPendingIssues() {
  const issues = readLocalIssues();
  for (const item of issues) {
    const needText = item.sent === false;
    const needAudio = issuesAudioActive() && item.audioQueued && item.audioSent === false && item.hasAudio;
    if (!needText && !needAudio) continue;
    if (issuesFormActive()) {
      if (needText) {
        try {
          await postIssueToForm(item);
          item.sent = true;
          item.formQueued = false;
        } catch { /* keep queued */ }
      }
      if (needAudio) {
        try {
          const blob = await getAudio(item.id);
          if (blob) {
            await postAudioToScript(item, blob);
            item.audioSent = true;
            item.audioQueued = false;
          }
        } catch { /* keep queued */ }
      }
      continue;
    }
    let blob = null;
    if (item.hasAudio) { try { blob = await getAudio(item.id); } catch { blob = null; } }
    try {
      const result = await postIssue({ ...item, timestampUk: item.timestampUk || item.timestamp }, blob);
      item.sent = result.sent;
      item.audioUrl = result.audioUrl;
    } catch { /* keep pending */ }
  }
  writeLocalIssues(issues);
  state.issues = issues;
  render({ keepScroll: true });
}

function fillIssueForm(fields) {
  const name = document.querySelector("#issue-name");
  if (!name) return;
  name.value = fields.name;
  const date = document.querySelector("#issue-date");
  if (date) date.value = fields.date;
  const site = document.querySelector("#issue-site");
  if (site) site.value = fields.site;
  const text = document.querySelector("#issue-text");
  if (text) text.value = fields.issue;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function attr(value) {
  return esc(value);
}


// ---- Task ticks ("Done") -------------------------------------------------
const TASK_TICKS_KEY = "ledsone-rota-task-ticks";
const TASK_TICK_QUEUE_KEY = "ledsone-rota-task-tick-queue";
const TASK_TEST_KEY = "ledsone-rota-task-test";
let taskTickSyncing = false;

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

function taskKey(name, iso, site, task) {
  return [name, iso, site || "", task].map((part) => String(part || "").trim()).join("|");
}

function readTaskTicks() {
  const value = readJson(TASK_TICKS_KEY, {});
  return value && typeof value === "object" ? value : {};
}

function taskDone(name, iso, site, task) {
  const entry = readTaskTicks()[taskKey(name, iso, site, task)];
  return Boolean(entry && entry.done);
}

function readTaskQueue() {
  const value = readJson(TASK_TICK_QUEUE_KEY, []);
  return Array.isArray(value) ? value : [];
}

function stampIn(zone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (type) => (parts.find((part) => part.type === type) || {}).value || "";
  return get("year") + "-" + get("month") + "-" + get("day") + " " + get("hour") + ":" + get("minute");
}

function weekLabelOf(week) {
  return String(week.tabName || "").replace(/^Week\s*/i, "").replace(/\s*\(DRAFT\)\s*$/i, "").trim();
}

function loginPerson() {
  return login.user ? (login.user.person || login.user.name) : "";
}

function canTickFor(personName) {
  return Boolean(login.user) && loginPerson() === personName;
}

function toggleTaskTick(data, done) {
  const name = data.name || "";
  if (!canTickFor(name)) return;
  const ticks = readTaskTicks();
  const key = taskKey(name, data.date, data.site, data.task);
  ticks[key] = { done, at: Date.now() };
  localStorage.setItem(TASK_TICKS_KEY, JSON.stringify(ticks));
  const queue = readTaskQueue().filter((item) => item.key !== key);
  queue.push({
    key,
    action: "taskTick",
    name,
    // Leading apostrophe keeps these as plain text in the sheet (its time zone is Sri Lanka,
    // and the web app reads date cells back shifted to the day before).
    date: data.date ? "'" + data.date : "",
    week: data.week || "",
    site: data.site || "",
    task: data.task || "",
    done,
    tickedAtLk: "'" + stampIn("Asia/Colombo"),
    tickedAtUk: "'" + stampIn("Europe/London"),
    test: localStorage.getItem(TASK_TEST_KEY) === "1" ? "TEST" : "",
  });
  localStorage.setItem(TASK_TICK_QUEUE_KEY, JSON.stringify(queue));
  render({ keepScroll: true });
  flushTaskQueue();
}

async function flushTaskQueue() {
  const url = (ISSUES_AUDIO_URL || "").trim();
  if (!url || navigator.onLine === false) return;
  let queue = readTaskQueue();
  while (queue.length) {
    const item = queue[0];
    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(item),
      });
    } catch {
      return;
    }
    queue = readTaskQueue();
    const index = queue.findIndex((entry) => entry.key === item.key && entry.tickedAtLk === item.tickedAtLk && entry.done === item.done);
    if (index >= 0) queue.splice(index, 1);
    localStorage.setItem(TASK_TICK_QUEUE_KEY, JSON.stringify(queue));
  }
}

function fetchJsonp(params) {
  const url = (ISSUES_AUDIO_URL || "").trim();
  if (!url) return Promise.reject(new Error("no url"));
  return new Promise((resolve, reject) => {
    const cb = "rotaTicks" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 20000);
    function cleanup() {
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    const query = new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) });
    script.src = url + "?" + query.toString();
    document.head.appendChild(script);
  });
}

// Latest state per task from the sheet. Pending local changes win until they are sent.
async function syncTaskTicks() {
  if (taskTickSyncing || !(ISSUES_AUDIO_URL || "").trim()) return;
  taskTickSyncing = true;
  try {
    await flushTaskQueue();
    const data = await fetchJsonp({ action: "taskTicks" });
    if (!data || !data.ok || !Array.isArray(data.ticks)) return;
    const pending = new Set(readTaskQueue().map((item) => item.key));
    const ticks = readTaskTicks();
    const before = JSON.stringify(ticks);
    const seen = new Set();
    for (const row of data.ticks) {
      const key = taskKey(row.name, row.date, row.site, row.task);
      seen.add(key);
      if (pending.has(key)) continue;
      ticks[key] = { done: row.status !== "Unticked", at: 0, name: row.name, date: row.date, week: row.week, site: row.site, task: row.task };
    }
    for (const key of Object.keys(ticks)) {
      if (!seen.has(key) && !pending.has(key) && ticks[key].at === 0) delete ticks[key];
    }
    const after = JSON.stringify(ticks);
    if (after !== before) {
      localStorage.setItem(TASK_TICKS_KEY, after);
      if (state.view === "tasks" || state.view === "summary") render({ keepScroll: true });
    }
    state.taskTicksLoaded = true;
  } catch {
    /* offline or web app not updated yet: keep device ticks */
  } finally {
    taskTickSyncing = false;
  }
}

function assignedTasks(week, person, onlyIso) {
  const info = dayOffInfo(person.dayOff);
  const byKey = new Map(person.days.map((day) => [day.key, day]));
  const saturday = saturdayDay(week.startIso);
  if (saturday) byKey.set("sat", saturday);
  const out = [];
  for (const key of DAY_ORDER) {
    if (!byKey.has(key)) continue;
    const day = byKey.get(key);
    const kind = personDayKind(day, week, info.keys);
    if (kind === "holiday" || kind === "off" || kind === "leave" || kind === "empty") continue;
    if (onlyIso && day.iso !== onlyIso) continue;
    for (const line of day.lines || []) {
      const item = taskLine(line);
      if (!item.text || /^(LEAVE|HOLIDAY|OFF)$/i.test(item.text)) continue;
      out.push({ name: person.name, iso: day.iso, label: day.label, site: item.sites || "", task: item.text });
    }
  }
  return out;
}

// ---- Admin Summary --------------------------------------------------------
function summarySlots() {
  return (state.slots || []).filter((slot) => slot.week);
}

function summaryView() {
  if (!isAdmin()) return "";
  const slots = summarySlots();
  if (!state.summaryWeek || !slots.some((slot) => slot.startIso === state.summaryWeek)) {
    const current = slots.find((slot) => slot.startIso === state.slotStart) || slots[0];
    state.summaryWeek = current ? current.startIso : "";
  }
  const slot = slots.find((item) => item.startIso === state.summaryWeek);
  const date = state.summaryDate || "";
  const weekOptions = slots.map((item) => `<option value="${attr(item.startIso)}" ${item.startIso === state.summaryWeek ? "selected" : ""}>${esc(weekButtonLabel(item.base))}</option>`).join("");
  const minDate = slots.length ? slots[0].startIso : "";
  const maxDate = slots.length ? slots[slots.length - 1].endIso : "";
  let body = `<p class="hint">No week is ready yet.</p>`;
  if (slot) {
    const week = slot.week;
    const outside = date && (date < slot.startIso || date > slot.endIso);
    if (outside) body = `<p class="hint">That date is not in the selected week.</p>`;
    else {
      const people = [...week.people].sort((a, b) => a.name.localeCompare(b.name));
      let totalAll = 0;
      let doneAll = 0;
      let rowTotalAll = 0;
      let rowDoneAll = 0;
      const rows = people.map((person) => {
        const tasks = assignedTasks(week, person, date || "");
        const info = dayOffInfo(person.dayOff);
        const byKey = new Map(person.days.map((day) => [day.key, day]));
        const saturday = saturdayDay(week.startIso);
        if (saturday) byKey.set("sat", saturday);
        const days = DAY_ORDER.filter((key) => byKey.has(key)).map((key) => byKey.get(key)).filter((day) => !date || day.iso === date);
        const groups = [];
        for (const day of days) {
          const dayTasks = tasks.filter((task) => task.iso === day.iso);
          const tl = timelineRowsFor(person, week, day);
          if (!dayTasks.length && !tl.rows.length) continue;
          groups.push({ day, tasks: dayTasks, heading: tl.heading, rows: tl.rows.map((row) => ({ ...row, tickTask: rowTickTask(tl.heading, row) })) });
        }
        if (!groups.length) return "";
        let done = 0, total = 0, rowDone = 0, rowTotal = 0, missingAny = false;
        const dayHtml = groups.map((g) => {
          const missTasks = g.tasks.filter((task) => !taskDone(task.name, task.iso, task.site, task.task));
          const missRows = g.rows.filter((row) => !taskDone(person.name, g.day.iso, "", row.tickTask));
          done += g.tasks.length - missTasks.length; total += g.tasks.length;
          rowDone += g.rows.length - missRows.length; rowTotal += g.rows.length;
          if (missTasks.length || missRows.length) missingAny = true;
          if (!missTasks.length && !missRows.length) return "";
          const taskList = missTasks.length
            ? `<ul class="missing-list">${missTasks.map((task) => `<li>${task.site ? `<span class="badge">${esc(task.site)}</span> ` : ""}${esc(task.task)}</li>`).join("")}</ul>`
            : (g.tasks.length ? `<p class="all-done small">Tasks all done</p>` : "");
          const rowList = missRows.length
            ? `<p class="missing-sub">${esc(g.heading || "Timeline")} – rows not ticked</p><ul class="missing-list rows">${missRows.map((row) => `<li><span class="t-when">${esc(row.when)}</span> ${esc(row.label)}</li>`).join("")}</ul>`
            : "";
          return `<div class="missing-day-block"><p class="missing-day-title">${esc(g.day.label)}</p>${taskList}${rowList}</div>`;
        }).join("");
        totalAll += total; doneAll += done; rowTotalAll += rowTotal; rowDoneAll += rowDone;
        return `<article class="summary-person ${missingAny ? "" : "complete"}"><div class="summary-person-head"><h4>${esc(person.name)}</h4><span class="done-count">${done} / ${total} tasks done${rowTotal ? `<br>${rowDone} / ${rowTotal} timeline rows done` : ""}</span></div>${missingAny ? `<p class="missing-title">Not ticked</p>${dayHtml}` : `<p class="all-done">All done</p>`}</article>`;
      }).join("");
      body = `<p class="summary-total">${doneAll} / ${totalAll} tasks done${date ? " on " + esc(date) : " this week"}${rowTotalAll ? `<br>${rowDoneAll} / ${rowTotalAll} timeline rows done` : ""}</p>${rows || `<p class="hint">No tasks assigned.</p>`}`;
    }
  }
  const queued = readTaskQueue().length;
  return `<section class="summary-view">
    <h3>Summary</h3>
    <div class="summary-filters">
      <label for="summary-week">Week</label>
      <select id="summary-week" data-summary="week">${weekOptions}</select>
      <label for="summary-date">Date</label>
      <input id="summary-date" type="date" data-summary="date" value="${attr(date)}" min="${attr(minDate)}" max="${attr(maxDate)}">
      ${date ? `<button type="button" class="text-btn" data-action="summary-clear-date">Show whole week</button>` : ""}
    </div>
    ${state.taskTicksLoaded ? "" : `<p class="hint">Loading ticks…</p>`}
    ${queued ? `<p class="hint">${queued} tick change(s) on this device not sent yet.</p>` : ""}
    ${body}
  </section>`;
}

function renderOffLeavePanel() {
  let root = document.querySelector("#offleave-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "offleave-root";
    document.body.appendChild(root);
  }
  root.innerHTML = offLeavePanelHtml();
}

bindOffLeave({
  rerender: renderOffLeavePanel,
  reload: async () => { await refresh(); renderOffLeavePanel(); },
  user: () => login.user,
  weeks: () => state.weeks || [],
  today: () => londonTodayIso(),
});

function renderAddTaskDialog() {
  let root = document.querySelector("#addtask-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "addtask-root";
    document.body.appendChild(root);
  }
  root.innerHTML = addTaskDialogHtml();
}

function renderStaffDialog() {
  let root = document.querySelector("#staff-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "staff-root";
    document.body.appendChild(root);
  }
  root.innerHTML = staffDialogHtml();
}

setStaffButton(addStaffButtonHtml);
bindAddStaff({
  rerender: renderStaffDialog,
  reload: async () => { await refresh(); renderOffLeavePanel(); renderStaffDialog(); },
  user: () => login.user,
  today: () => londonTodayIso(),
});

bindAddTask({
  rerender: renderAddTaskDialog,
  reload: async () => { await refresh(); renderAddTaskDialog(); },
  user: () => login.user,
  weeks: () => state.weeks || [],
});

function renderContainersPanel() {
  let root = document.querySelector("#containers-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "containers-root";
    document.body.appendChild(root);
  }
  root.innerHTML = containersPanelHtml();
}

function renderHistoryPanel() {
  let root = document.querySelector("#history-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "history-root";
    document.body.appendChild(root);
  }
  root.innerHTML = historyPanelHtml();
}

bindContainers({
  rerender: renderContainersPanel,
  reload: async () => { await refresh(); renderContainersPanel(); },
  user: () => login.user,
  today: () => londonTodayIso(),
});

bindHistory({
  rerender: renderHistoryPanel,
  user: () => login.user,
});

setRecordingCheck(() => Boolean(micLive || recognition || isRecording()));
