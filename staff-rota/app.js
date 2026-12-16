import { DEFAULT_TAB, ISSUES_SCRIPT_URL, SHEET_ID } from "./config.js";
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
  dayIso,
  dayKeyForIso,
  packingSites,
  morningCrewNames,
} from "./parser.js";
import { applyTick, checklistHtml, mergeServerTicks, postCourierTick, pullCourierTicks } from "./courier.js";
import { FORECAST_NOTE, expectCardHtml, shareHtml } from "./forecast.js";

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
  if (action === "view") {
    stopMic();
    state.view = button.dataset.view;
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
  } else if (action === "grid") {
    const grid = button.dataset.grid;
    if (!GRIDS.has(grid)) return;
    state.hoursOpen = Boolean(document.querySelector(".hours-card[open]"));
    state.weekGrid = grid;
    localStorage.setItem(GRID_KEY, grid);
    render();
  } else if (action === "refresh") {
    refresh();
  } else if (action === "save-issue") {
    saveIssue();
  } else if (action === "mic") {
    toggleMic(button);
  }
});

boot();

async function boot() {
  state.person = localStorage.getItem(NAME_KEY) || "";
  const saved = localStorage.getItem(WEEK_KEY);
  try {
    let week = saved ? await loadTab(saved, { fresh: true }) : null;
    if (!week) week = await loadTab(DEFAULT_TAB, { fresh: true });
    if (!week) {
      showSnapshot();
      return;
    }
    markSource(week);
    state.weeks = [week];
    if (week.fromSnapshot) addSnapshotWeeks();
    state.tab = week.tabName;
    chooseDay(week);
    render();
    discover();
  } catch {
    showSnapshot();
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
  return state.weeks.find((week) => week.tabName === state.tab) || state.weeks[0];
}

function chooseDay(week) {
  const today = londonTodayIso();
  const match = weekDays(week).find((day) => day.iso === today);
  state.dayKey = match?.key || "mon";
}

function render({ keepScroll = false } = {}) {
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
          <button type="button" class="ghost" data-action="refresh">${state.refreshing ? "Loading…" : "Refresh"}</button>
        </div>
      </div>
      <div class="wrap tools">
        <div class="weeks" role="group" aria-label="Week">${weekButtons(week)}</div>
        <div class="switch" role="tablist" aria-label="View">
          ${viewButton("tasks", "My tasks")}
          ${viewButton("day", "Day")}
          ${viewButton("week", "Week")}
        </div>
      </div>
    </header>
    <main class="wrap content">
      ${state.message ? `<p class="alert" role="alert">${esc(state.message)}. Showing the saved copy of this week.</p>` : `<p class="live">Live from the staff sheet.</p>`}
      <div class="week-head">
        <h2>${esc(weekHeading(week.tabName))}</h2>
        ${week.draft ? `<span class="draft">Draft</span>` : ""}
      </div>
      ${week.note ? `<p class="note">${esc(week.note)}</p>` : ""}
      ${viewBody(week)}
    </main>
  `;
  window.scrollTo(0, y);
  syncCourierTicks(week);
}

function weekButtons(selected) {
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
  if (state.view === "day") return dayView(week);
  if (state.view === "week") return weekView(week);
  if (state.view === "issues") return issuesView(week);
  return tasksView(week);
}

function tasksView(week) {
  const person = week.people.find((item) => item.name === state.person);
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
        <button type="button" class="text-btn" data-action="change">Change name</button>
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
  const times = timelineHtml(timeline);
  let body = "";
  if (kind === "holiday") body = `<p class="state">Holiday — LEDSone off</p>`;
  else if (kind === "off") body = `<p class="state">Day off</p>`;
  else if (kind === "leave") body = `<p class="state">Leave</p>`;
  else if (kind === "empty" && !times) body = `<p class="state">No task</p>`;
  else if (kind === "empty") body = times;
  else body = `<ul class="lines">${day.lines.map((line) => lineItem(line)).join("")}</ul>${times}`;
  const todayMark = day.iso === today ? `<span class="today-mark">Today</span>` : "";
  const half = isHalfDay(day.iso) && kind !== "holiday" && kind !== "off" && kind !== "leave"
    ? `<p class="half-badge">Half day – finish 1 PM</p>`
    : "";
  const share = dayShare(personName, week, day);
  return `<article class="card ${kind}${todayClass}"><p class="when">${esc(day.label)} ${todayMark}</p>${half}${share}${body}</article>`;
}

function timelineHtml(rows) {
  if (!rows.length) return "";
  return `<ul class="timeline">${rows.map((row) => `<li class="${esc(row.kind)}"><span class="t-when">${esc(row.when)}</span><span class="t-what">${esc(row.label)}</span></li>`).join("")}</ul>`;
}

function lineItem(line) {
  const item = taskLine(line);
  if (!item.sites) return `<li>${esc(item.text)}</li>`;
  const tone = item.sites.includes("Unit 3") && item.sites.includes("F2&F3") ? "both" : item.sites.includes("F2") ? "f2" : "u3";
  return `<li><span class="badge ${tone}">${esc(item.sites)}</span> ${esc(item.text)}</li>`;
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
      rows.push(`<li><p class="task">${esc(task.task)}</p><p class="who">Leave</p></li>`);
      continue;
    }
    if (day.off || !day.names.length) continue;
    rows.push(`<li><p class="task">${esc(task.task)}</p><p class="who">${day.names.map((name) => esc(name)).join(", ")}</p></li>`);
  }
  const body = rows.length ? `<ul class="grid-list">${rows.join("")}</ul>` : `<p class="state">No task</p>`;
  const iso = dayIso(week, key);
  const ticks = iso && !wholeDayHoliday(week, key)
    ? checklistHtml({ iso, siteId: site.id, siteLabel: site.label, compact: true })
    : "";
  const expected = expectCardHtml({ iso, siteId: site.id, dayKey: key, people: crewCount(week, site.id, key) });
  return `<section class="site ${site.id}"><h3>${esc(site.label)}</h3>${expected}${ticks}${body}</section>`;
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
    ${expectWeekHtml(week, days, expectSites)}
    ${hoursCard()}
    ${body}
  </section>`;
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
  const tasks = site.tasks.filter((task) => task.days.some((day) => day.raw));
  const head = days.map((day) => {
    const holiday = wholeDayHoliday(week, day.key);
    const half = isHalfDay(day.iso) && !holiday;
    const mark = holiday ? `<small>Holiday — LEDSone off</small>` : half ? `<small>Half day – finish 1 PM</small>` : "";
    const tone = holiday ? "holiday" : half ? "half" : "";
    return `<th class="${tone}">${esc(day.shortLabel)}${mark}</th>`;
  }).join("");
  const rows = tasks.map((task) => {
    const cells = days.map((day) => weekCell(task, day, week)).join("");
    return `<tr><th>${esc(task.task)}</th>${cells}</tr>`;
  }).join("");
  return `<section class="site-table ${site.id}"><h3>${esc(site.label)}</h3><div class="week-scroll"><table class="grid-table"><thead><tr><th>Task</th>${head}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function weekCell(task, day, week) {
  if (day.key === "sat" || wholeDayHoliday(week, day.key)) {
    return `<td class="holiday">Holiday</td>`;
  }
  const cell = task.days.find((item) => item.key === day.key);
  if (!cell || !cell.raw) return `<td></td>`;
  if (cell.holiday) return `<td class="holiday">Holiday</td>`;
  if (cell.leave && !cell.names.length) return `<td class="leave">Leave</td>`;
  if (cell.off || !cell.names.length) return `<td></td>`;
  return `<td>${esc(cell.names.join(", "))}</td>`;
}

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
  const note = morningGridNote(person.name, cell.lines, week, day.key);
  const time = note
    ? `<small class="cell-time">${note.split("\n").map((line) => esc(line)).join("<br>")}</small>`
    : "";
  const half = isHalfDay(day.iso) ? `<span class="half-badge">Half day – finish 1 PM</span>` : "";
  return `<td>${half}${esc(text)}${time}</td>`;
}

function issuesView(week) {
  const names = week.people.map((person) => person.name);
  const selected = names.includes(state.person) ? state.person : "";
  const options = [`<option value="">Choose name</option>`]
    .concat(names.map((name) => `<option value="${attr(name)}"${name === selected ? " selected" : ""}>${esc(name)}</option>`))
    .join("");
  const mic = speechSupported() ? `<button type="button" class="mic" data-action="mic">Mic</button>` : "";
  const storeNote = (ISSUES_SCRIPT_URL || "").trim()
    ? ""
    : `<p class="hint">Kept on this phone only.</p>`;
  return `<section class="issues">
    <h3>Report a problem</h3>
    ${storeNote}
    <label for="issue-name">Name</label>
    <select id="issue-name">${options}</select>
    <label for="issue-date">Date</label>
    <input id="issue-date" type="date" value="${attr(londonTodayIso())}">
    <label for="issue-site">Site</label>
    <select id="issue-site">
      <option value="">Choose site</option>
      <option>Unit 3</option>
      <option>F2&amp;F3</option>
      <option>Other</option>
    </select>
    <label for="issue-text">What is wrong?</label>
    <div class="issue-box">
      <textarea id="issue-text" rows="4" placeholder="Type the problem"></textarea>
      ${mic}
    </div>
    ${state.issueError ? `<p class="alert" role="alert">${esc(state.issueError)}</p>` : ""}
    ${state.issueSaved ? `<p class="saved" role="status">Saved</p>` : ""}
    <button type="button" class="save" data-action="save-issue">Send</button>
    <h3>Recent issues</h3>
    <div data-issue-list>${issueListHtml()}</div>
  </section>`;
}

function issueListHtml() {
  return state.issues.length
    ? `<ul class="issue-list">${state.issues.map(issueItem).join("")}</ul>`
    : `<p class="hint">No issues yet.</p>`;
}

function issueItem(issue) {
  return `<li>
    <p class="when">${esc(issue.name)} · ${esc(issue.site)} · ${esc(issue.date)}</p>
    <p>${esc(issue.issue)}</p>
    <p class="meta">${esc(issue.timestamp)} Sri Lanka · ${esc(issue.status)}</p>
  </li>`;
}

function speechSupported() {
  return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
}

let recognition = null;

function stopMic() {
  if (recognition) {
    recognition.onend = null;
    try { recognition.stop(); } catch { /* already stopped */ }
    recognition = null;
  }
}

function toggleMic(button) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const field = document.querySelector("#issue-text");
  if (!Rec || !field) return;
  if (recognition) {
    stopMic();
    button.textContent = "Mic";
    button.classList.remove("live");
    return;
  }
  const base = field.value.trim();
  recognition = new Rec();
  recognition.lang = "en-GB";
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    const said = [...event.results].map((result) => result[0].transcript).join("").trim();
    field.value = base && said ? `${base} ${said}` : said || base;
  };
  recognition.onerror = () => {
    stopMic();
    button.textContent = "Mic";
    button.classList.remove("live");
  };
  recognition.onend = () => {
    recognition = null;
    button.textContent = "Mic";
    button.classList.remove("live");
  };
  button.textContent = "Stop";
  button.classList.add("live");
  recognition.start();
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

async function saveIssue() {
  const fields = {
    name: document.querySelector("#issue-name")?.value || "",
    date: document.querySelector("#issue-date")?.value || "",
    site: document.querySelector("#issue-site")?.value || "",
    issue: document.querySelector("#issue-text")?.value || "",
  };
  state.issueError = "";
  state.issueSaved = false;
  stopMic();
  let cleaned;
  try {
    cleaned = cleanIssue(fields);
  } catch (error) {
    state.issueError = error.message || "Could not save";
    render({ keepScroll: true });
    fillIssueForm(fields);
    return;
  }
  const saved = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: sriLankaStamp(),
    name: cleaned.name,
    date: cleaned.date,
    site: cleaned.site,
    issue: cleaned.issue,
    status: "Open",
  };
  const script = (ISSUES_SCRIPT_URL || "").trim();
  if (script) {
    try {
      await fetch(script, {
        method: "POST",
        mode: "no-cors",
        cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(saved),
      });
    } catch {
      state.issues = [saved, ...readLocalIssues().filter((item) => item.id !== saved.id)];
      writeLocalIssues(state.issues);
      state.issueError = "Could not send. Kept on this phone only.";
      render({ keepScroll: true });
      return;
    }
  }
  state.issues = [saved, ...readLocalIssues().filter((item) => item.id !== saved.id)];
  writeLocalIssues(state.issues);
  state.issueSaved = true;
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
