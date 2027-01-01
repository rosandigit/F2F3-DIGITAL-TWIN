import { TASK_FORECAST } from "./forecast.js";
import { applyHalfDay, assignRoles, blocksForRoles, coalesceTimeline, compactRange, courierSentence, hoursPlan, sitePlanText } from "./timetable.js";

const DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_FULL = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};
const DAY_SHORT = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_WORDS = {
  mon: "mon",
  monday: "mon",
  tue: "tue",
  tues: "tue",
  tuesday: "tue",
  wed: "wed",
  wednesday: "wed",
  thu: "thu",
  thur: "thu",
  thurs: "thu",
  thursday: "thu",
  fri: "fri",
  friday: "fri",
  sat: "sat",
  saturday: "sat",
  sun: "sun",
  sunday: "sun",
};
const ALIASES = {
  chandra: "Chandra",
  chandira: "Chandra",
  laxshan: "Laxshan",
  luxshan: "Laxshan",
  laxan: "Laxshan",
  roger: "Roger",
  rojar: "Roger",
  tharsan: "Tharsan",
  tharshan: "Tharsan",
};
const GRID_OFF = {
  chandra: ["thu"],
  nanthu: ["thu"],
  nanthini: ["sun"],
  vasu: ["sun"],
  jeyanthan: ["fri"],
  tharsini: ["fri"],
};

export function parseCsv(text) {
  let rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else if (ch !== "\r") {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function rangeFromTab(tabName) {
  const match = String(tabName || "").match(/(\d{2})\.(\d{2})\.(\d{4})\s*-\s*(\d{2})\.(\d{2})\.(\d{4})/);
  if (!match) return null;
  const start = new Date(Date.UTC(+match[3], +match[2] - 1, +match[1]));
  const end = new Date(Date.UTC(+match[6], +match[5] - 1, +match[4]));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

export function candidateWeeks(count = 10) {
  const first = Date.UTC(2026, 11, 21);
  const weeks = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(first + i * 7 * 86400000);
    const end = new Date(start.getTime() + 6 * 86400000);
    const fmt = (date) => {
      const dd = String(date.getUTCDate()).padStart(2, "0");
      const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
      return `${dd}.${mm}.${date.getUTCFullYear()}`;
    };
    const base = `Week ${fmt(start)} - ${fmt(end)}`;
    weeks.push({
      draft: `${base} (DRAFT)`,
      plain: base,
      start: start.toISOString().slice(0, 10),
    });
  }
  return weeks;
}

export function sheetLooksLikeWeek(rows, tabName) {
  const range = rangeFromTab(tabName);
  if (!range) return false;
  const head = rows.slice(0, 8).map((row) => (row || []).join(" ")).join("\n");
  const slash = (date) => {
    const dd = String(date.getUTCDate()).padStart(2, "0");
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getUTCFullYear()}`;
  };
  if (head.includes(slash(range.start)) && head.includes(slash(range.end))) return true;
  const label = (date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return head.includes(label(range.start)) && head.includes(label(range.end));
}

export function isHoliday(value) {
  return /^holiday\b/i.test(String(value || "").trim());
}

export function isDayOffCell(value) {
  return /^off$/i.test(String(value || "").trim());
}

export function isLeave(value) {
  return /^leave$/i.test(String(value || "").trim());
}

export function canonicalName(name) {
  const cleaned = String(name || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return ALIASES[cleaned.toLowerCase()] || cleaned;
}

export function splitNames(text) {
  const out = [];
  for (const part of String(text || "").split(/\s*,\s*|\s*\/\s*|\s+\band\b\s+/i)) {
    const name = canonicalName(part);
    if (!name || isDayOffCell(name) || isLeave(name) || /^holiday$/i.test(name)) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export function formatSites(text) {
  const labels = [];
  for (const part of String(text || "").split(/\s*,\s*|\s*\/\s*|\s+\band\s+/i)) {
    const token = part.trim();
    if (!token) continue;
    const key = token.toLowerCase().replace(/\s+/g, "");
    let label = token;
    if (key === "u3" || key === "unit3") label = "Unit 3";
    else if (key === "f2f3" || key === "f2&f3") label = "F2&F3";
    if (!labels.includes(label)) labels.push(label);
  }
  return labels.join(" · ");
}

export function taskLine(line) {
  const trimmed = String(line || "").trim();
  const match = trimmed.match(/^(U3\/F2F3|F2F3\/U3|U3|F2F3|Unit 3|F2&F3)\s+(.+)$/i);
  if (!match) return { sites: "", text: trimmed };
  return { sites: formatSites(match[1]), text: match[2].trim() };
}

export function dayOffInfo(text) {
  const keys = new Set();
  const notes = [];
  for (const line of String(text || "").split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const chunks = trimmed.split(/\s*,\s*|\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
    if (chunks.length && chunks.every((chunk) => DAY_WORDS[chunk.toLowerCase()])) {
      chunks.forEach((chunk) => keys.add(DAY_WORDS[chunk.toLowerCase()]));
    } else {
      notes.push(trimmed);
    }
  }
  return { keys, notes };
}

export function weekHeading(tabName) {
  const range = rangeFromTab(tabName);
  if (!range) return String(tabName || "").replace(/\(draft\)/i, "").trim();
  const start = range.start;
  const end = range.end;
  if (start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth()) {
    return `${start.getUTCDate()}–${end.getUTCDate()} ${MONTHS_FULL[start.getUTCMonth()]} ${start.getUTCFullYear()}`;
  }
  const bit = (date) => `${date.getUTCDate()} ${MONTHS_FULL[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  return `${bit(start)} – ${bit(end)}`;
}

export function weekButtonLabel(tabName) {
  const range = rangeFromTab(tabName);
  if (!range) return tabName;
  const start = range.start;
  const end = range.end;
  if (start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${start.getUTCDate()}–${end.getUTCDate()} ${MONTHS[start.getUTCMonth()]}`;
  }
  return `${start.getUTCDate()} ${MONTHS[start.getUTCMonth()]} – ${end.getUTCDate()} ${MONTHS[end.getUTCMonth()]}`;
}

export function formatDay(iso, style = "long") {
  const [year, month, day] = String(iso || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  const index = date.getUTCDay();
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const short = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (style === "short") return `${short[index]} ${date.getUTCDate()}`;
  return `${names[index]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function londonTodayIso(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function weekDays(week) {
  const seen = new Map();
  for (const site of week?.sites || []) {
    for (const task of site.tasks) {
      for (const day of task.days) {
        if (day?.key && !seen.has(day.key)) seen.set(day.key, day);
      }
    }
  }
  return DAY_ORDER.filter((key) => seen.has(key)).map((key) => seen.get(key));
}

export function personDayKind(day, week, offKeys) {
  const lines = day.lines || [];
  if (day.key === "sat") return "holiday";
  if (day.off) return "off";
  if (day.holiday || wholeDayHoliday(week, day.key)) return "holiday";
  if (day.leave || (lines.length > 0 && lines.every((line) => isLeave(line)))) return "leave";
  if (!lines.length && offKeys?.has(day.key)) return "off";
  if (!lines.length) return "empty";
  return "tasks";
}

export function wholeDayHoliday(week, key) {
  if (key === "sat") return true;
  const cells = [];
  for (const site of week?.sites || []) {
    for (const task of site.tasks) {
      const day = task.days.find((item) => item.key === key);
      if (day && String(day.raw || "").trim()) cells.push(day);
    }
  }
  return cells.length > 0 && cells.every((day) => day.holiday);
}

export function saturdayDay(startIso) {
  if (!startIso) return null;
  const iso = shiftIso(startIso, 5);
  return {
    key: "sat",
    iso,
    label: formatDay(iso, "long"),
    shortLabel: formatDay(iso, "short"),
    header: "Saturday",
    raw: "HOLIDAY - LEDSone OFF",
    holiday: true,
    off: false,
    lines: [],
    names: [],
  };
}

export function daysWithSaturday(days, startIso) {
  const list = (days || []).filter((day) => day.key !== "sat");
  const saturday = saturdayDay(startIso);
  if (!saturday) return list;
  const sunday = list.findIndex((day) => day.key === "sun");
  if (sunday >= 0) list.splice(sunday, 0, saturday);
  else list.push(saturday);
  return list;
}

const MORNING_TASKS = new Set(["computer 1", "computer 2", "packing"]);
const ROLE_KEYS = { "computer 1": "c1", "computer 2": "c2", packing: "pack" };

export function packingSites(personName, week, dayKey) {
  const found = [];
  for (const site of week?.sites || []) {
    if (morningCrewNames(week, site.id, dayKey).includes(personName)) found.push({ id: site.id, label: site.label });
  }
  return found;
}

export function dayKeyForIso(week, iso) {
  if (!week?.startIso || !iso) return "";
  for (let index = 0; index < DAY_ORDER.length; index += 1) {
    if (shiftIso(week.startIso, index) === iso) return DAY_ORDER[index];
  }
  return "";
}

export function morningCrewNames(week, siteId, dayKey) {
  if (wholeDayHoliday(week, dayKey)) return [];
  const site = (week?.sites || []).find((item) => item.id === siteId);
  if (!site) return [];
  const names = [];
  for (const task of site.tasks) {
    if (!MORNING_TASKS.has(String(task.task || "").trim().toLowerCase())) continue;
    const day = task.days.find((item) => item.key === dayKey);
    if (!day || day.holiday || day.off || day.leave) continue;
    for (const name of day.names || []) {
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return names;
}

function crewByRole(week, siteId, dayKey) {
  const grouped = { c1: [], c2: [], pack: [] };
  const site = (week?.sites || []).find((item) => item.id === siteId);
  if (!site || wholeDayHoliday(week, dayKey)) return grouped;
  for (const task of site.tasks) {
    const key = ROLE_KEYS[String(task.task || "").trim().toLowerCase()];
    if (!key) continue;
    const day = task.days.find((item) => item.key === dayKey);
    if (!day || day.holiday || day.off || day.leave) continue;
    for (const name of day.names || []) {
      if (name && !grouped[key].includes(name)) grouped[key].push(name);
    }
  }
  return grouped;
}

export function isHalfDay(iso) {
  return iso === "2026-12-24" || iso === "2026-12-31";
}

export function dayIso(week, dayKey) {
  if (!week?.startIso || !DAY_ORDER.includes(dayKey)) return "";
  return shiftIso(week.startIso, DAY_ORDER.indexOf(dayKey));
}

function personBlocks(personName, week, dayKey) {
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey)) return [];
  const half = isHalfDay(dayIso(week, dayKey));
  const parts = [];
  for (const site of week?.sites || []) {
    const roles = assignRoles(crewByRole(week, site.id, dayKey)).get(personName);
    if (!roles || !roles.size) continue;
    const blocks = blocksForRoles(site.id, dayKey, roles);
    const timed = half ? coalesceTimeline(applyHalfDay(blocks), { finishBy: 13 * 60 }) : blocks;
    if (timed.length) parts.push({ site, blocks: timed });
  }
  return parts;
}



function hasVasuFba(personName, week, dayKey) {
  if (noSundayFba(dayIso(week, dayKey))) return false;
  if (personName !== "Vasu" || dayKey === "sat" || wholeDayHoliday(week, dayKey)) return false;
  const site = (week?.sites || []).find((item) => item.id === "f2");
  if (!site) return false;
  for (const task of site.tasks) {
    if (String(task.task || "").trim().toLowerCase() !== "fba") continue;
    const cell = task.days.find((item) => item.key === dayKey);
    if (!cell || cell.holiday || cell.off || cell.leave) continue;
    if ((cell.names || []).includes("Vasu")) return true;
  }
  return false;
}

const VASU_FBA_LABEL = "FBA picking & packing at F2F3";

// Vasu's FBA is 10:30-11:35 (from the FBA log), on full days and half days alike.
function withVasuFba(rows) {
  const start = 10 * 60 + 30;
  const end = 11 * 60 + 35;
  const out = [];
  for (const row of rows) {
    if (row.kind === "note" || row.end <= start || row.start >= end) {
      out.push({ ...row });
      continue;
    }
    if (row.start < start) out.push({ ...row, end: start });
    if (row.end > end) out.push({ ...row, start: end });
  }
  out.push({ start, end, kind: "work", label: VASU_FBA_LABEL });
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const row of out) {
    const last = merged[merged.length - 1];
    if (last && last.kind === row.kind && last.label === row.label && last.end === row.start) {
      last.end = row.end;
      continue;
    }
    merged.push(row);
  }
  return merged;
}

function hasKitchenTask(personName, week, dayKey) {
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey)) return false;
  const person = (week?.people || []).find((item) => item.name === personName);
  const day = person?.days.find((item) => item.key === dayKey);
  if (day && (day.off || day.leave || day.holiday)) return false;
  if (day && (day.lines || []).some((line) => /kitchen|clean/i.test(taskLine(line).text))) return true;
  for (const site of week?.sites || []) {
    for (const task of site.tasks) {
      if (!/kitchen|clean/i.test(String(task.task || ""))) continue;
      const cell = task.days.find((item) => item.key === dayKey);
      if (!cell || cell.holiday || cell.off || cell.leave) continue;
      if ((cell.names || []).includes(personName)) return true;
    }
  }
  return false;
}

// Kitchen cleaning goes after picking/packing: 15:00-16:00 on full days, 12:30-13:00 on half days.
function withKitchenCleaning(rows, half) {
  const start = half ? 12 * 60 + 30 : 15 * 60;
  const end = half ? 13 * 60 : 16 * 60;
  const out = [];
  const displaced = [];
  for (const row of rows) {
    if (row.kind === "note" || row.end <= start || row.start >= end) {
      out.push({ ...row });
      continue;
    }
    if (row.start < start) out.push({ ...row, end: start });
    if (row.end > end) out.push({ ...row, start: end });
    if (row.start >= start) displaced.push(row);
  }
  if (displaced.length) {
    const before = out.filter((row) => row.kind !== "note" && row.end <= start).sort((a, b) => a.end - b.end);
    const prev = before[before.length - 1];
    const text = displaced.map((row) => row.label).join(", ");
    if (prev && prev.kind !== "break") {
      prev.label = prev.label + ", then " + text;
    } else {
      out.push({ start: prev ? prev.end : start - 30, end: start, kind: "work", label: text });
    }
  }
  out.push({ start, end, kind: "work", label: "Kitchen cleaning" });
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const row of out) {
    const last = merged[merged.length - 1];
    if (last && last.kind === row.kind && last.label === row.label && last.end === row.start) {
      last.end = row.end;
      continue;
    }
    merged.push(row);
  }
  return merged;
}

function personOffThatDay(personName, week, dayKey) {
  const person = (week?.people || []).find((item) => item.name === personName);
  const day = person?.days.find((item) => item.key === dayKey);
  return Boolean(day && (day.off || day.leave || day.holiday));
}

// True when the person's PER PERSON lines, or a grid row whose label matches, name this task that day.
function hasTaskNamed(personName, week, dayKey, lineTest, gridTest, siteOnly = "") {
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey)) return false;
  if (personOffThatDay(personName, week, dayKey)) return false;
  const person = (week?.people || []).find((item) => item.name === personName);
  const day = person?.days.find((item) => item.key === dayKey);
  if (day && (day.lines || []).some((line) => {
    const item = taskLine(line);
    if (!lineTest(item.text)) return false;
    if (siteOnly === "u3" && item.sites && !item.sites.includes("Unit 3")) return false;
    return true;
  })) return true;
  for (const site of week?.sites || []) {
    if (siteOnly && site.id !== siteOnly) continue;
    for (const task of site.tasks) {
      if (!gridTest(String(task.task || ""))) continue;
      const cell = task.days.find((item) => item.key === dayKey);
      if (!cell || cell.holiday || cell.off || cell.leave) continue;
      if ((cell.names || []).includes(personName)) return true;
    }
  }
  return false;
}

// Return parcel is not scheduled on Fridays, from Jan 2027.
export function noFridayReturnParcel(iso) {
  if (!iso || iso < "2027-01-01") return false;
  return new Date(iso + "T00:00:00Z").getUTCDay() === 5;
}

function hasReturnParcel(personName, week, dayKey) {
  if (noFridayReturnParcel(dayIso(week, dayKey))) return false;
  return hasTaskNamed(personName, week, dayKey, (t) => /return\s*parcel/i.test(t), (t) => /return\s*parcel/i.test(t));
}

// Unit 3 Vendor picking (weekly Monday task): grid row "Vendor picking" in Unit 3, or a PER PERSON line "U3 Vendor picking".
function hasVendorPicking(personName, week, dayKey) {
  if (noSundayVendor(dayIso(week, dayKey))) return false;
  return hasTaskNamed(personName, week, dayKey, (t) => /vendor\s*picking/i.test(t), (t) => /vendor\s*picking/i.test(t), "u3");
}

const VENDOR_PICKING_LABEL = "Vendor picking at Unit 3";
const RETURN_PARCEL_LABEL = "Return parcel";

function isPackingWork(row) {
  if (row.kind === "note" || row.kind === "break") return false;
  return !/manifest|box filling|tidying|kitchen|return parcel|vendor picking/i.test(String(row.label || ""));
}

// Put a fixed block in [start, end). Work that overlaps is trimmed; packing work that starts inside
// the window is handed to the day's other Unit 3 pick/pack people when there are any.
function placeFixedBlock(rows, start, end, label) {
  const out = [];
  for (const row of rows) {
    if (row.kind === "note" || row.end <= start || row.start >= end) {
      out.push({ ...row });
      continue;
    }
    if (row.start < start) out.push({ ...row, end: start });
    if (row.end > end) out.push({ ...row, start: end });
  }
  if (!out.some((row) => row.label === label && row.start === start && row.end === end)) {
    out.push({ start, end, kind: "work", label });
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const row of out) {
    const last = merged[merged.length - 1];
    if (last && last.kind === row.kind && last.label === row.label && Math.abs(last.end - row.start) < 0.01) {
      last.end = row.end;
      continue;
    }
    merged.push(row);
  }
  return merged;
}

// Return parcel: 14:30-15:00 on full days, 12:30-13:00 on half days. Packing finishes by the start of that slot.
function withReturnParcel(rows, half) {
  const start = half ? 12 * 60 + 30 : 14 * 60 + 30;
  const end = half ? 13 * 60 : 15 * 60;
  return placeFixedBlock(rows, start, end, RETURN_PARCEL_LABEL);
}

// Unit 3 Vendor picking: 11:00-11:45.
function withVendorPicking(rows) {
  return placeFixedBlock(rows, 11 * 60, 11 * 60 + 45, VENDOR_PICKING_LABEL);
}



// ---- Separate "FBA picking" / "FBA packing" rows, and Others rows on combined days ----
// Rates from the U3 FBA.Vendor 2026 log (Sep-Dec 2026): picking about 0.365 min/order,
// FBA doing + packing about 1.113 min/order. Rounded to 5 minutes.
const FBA_PICK_RATE = 0.3653;
const FBA_PACK_RATE = 1.1125;
const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
const isProtectedRow = (r) => r.kind === "break" || /kitchen|return parcel|vendor picking|manifest|count parcels|check hold orders|fill boxes|tidy|print labels|print remaining shipping labels|^pick orders$|break/i.test(String(r.label || ""));

function layPieces(rows, pieces, from, finish, half) {
  const timed = rows.filter((r) => r.kind !== "note");
  const notes = rows.filter((r) => r.kind === "note");
  const blocked = [];
  if (!half) blocked.push([M(12), M(12, 30)]);
  for (const r of timed) if (isProtectedRow(r)) blocked.push([r.start, r.end]);
  const segs = [];
  const cuts = [...new Set(blocked.flat())].filter((x) => x > from && x < finish).sort((a, b) => a - b);
  const bounds = [from, ...cuts, finish];
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i], b = bounds[i + 1];
    if (b - a < 1e-6) continue;
    if (blocked.some(([s, e]) => s <= a + 1e-6 && e >= b - 1e-6)) continue;
    segs.push([a, b]);
  }
  const placed = [];
  let si = 0, pos = segs.length ? segs[0][0] : finish;
  const queue = pieces.map((p) => ({ ...p }));
  for (const piece of queue) {
    let left = piece.mins;
    while (left > 1e-6 && si < segs.length) {
      const [a, b] = segs[si];
      if (pos < a) pos = a;
      const take = Math.min(left, b - pos);
      if (take > 1e-6) { placed.push({ start: pos, end: pos + take, label: piece.label }); pos += take; left -= take; }
      if (pos >= b - 1e-6) { si++; if (si < segs.length) pos = segs[si][0]; }
    }
    piece.short = left;
  }
  const merged = [];
  for (const p of placed) {
    const last = merged[merged.length - 1];
    if (last && last.label === p.label && Math.abs(last.end - p.start) < 1e-6) last.end = p.end;
    else merged.push({ ...p });
  }
  let out = timed.map((r) => ({ ...r }));
  for (const p of merged) {
    const next = [];
    for (const r of out) {
      if (r.kind === "break" || r.end <= p.start + 1e-6 || r.start >= p.end - 1e-6) { next.push(r); continue; }
      if (r.start < p.start - 1e-6) next.push({ ...r, end: p.start });
      if (r.end > p.end + 1e-6) next.push({ ...r, start: p.end });
    }
    out = next;
  }
  for (const p of merged) out.push({ start: p.start, end: p.end, kind: "work", label: p.label });
  out = out.filter((r) => r.kind === "note" || r.end - r.start > 0.5);
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const short = queue.reduce((s, p) => s + (p.short || 0), 0);
  // Keep each note right after the timed row it followed.
  const withNotes = [...out];
  for (const n of notes) {
    const idx = rows.indexOf(n);
    let at = 0;
    for (let k = idx - 1; k >= 0; k--) {
      const prev = rows[k];
      if (prev.kind === "note") continue;
      const j = withNotes.findIndex((r) => r.label === prev.label && r.start <= prev.start + 1e-6 && r.end >= prev.end - 1e-6);
      const j2 = j >= 0 ? j : withNotes.map((r) => r.label).lastIndexOf(prev.label);
      at = j2 >= 0 ? j2 + 1 : withNotes.length;
      break;
    }
    while (at < withNotes.length && withNotes[at].kind === "note" && rows.indexOf(withNotes[at]) < idx) at++;
    withNotes.splice(at, 0, n);
  }
  return { rows: withNotes, short, placed: merged };
}

function splitExistingFba(rows, iso, half) {
  const fc = TASK_FORECAST[iso];
  const fbaRows = rows.filter((r) => /FBA/.test(r.label) && /Unit 3/.test(r.label));
  if (!fbaRows.length || !fc || !fc.fba) return { rows, applied: false };
  const pick = round5(fc.fba * FBA_PICK_RATE), pack = round5(fc.fba * FBA_PACK_RATE);
  const start = Math.min(...fbaRows.map((r) => r.start));
  const rest = rows.filter((r) => !fbaRows.includes(r));
  const finish = half ? M(13) : M(15);
  const pieces = [{ mins: pick, label: "FBA picking" }, { mins: pack, label: "FBA packing" }];
  let st = start;
  // If the FBA work would spill past the break, start a little earlier when the time before is free.
  if (!half && start + pick + pack > M(12) && start + pick + pack <= M(12, 30) + (start + pick + pack - M(12))) {
    const want = start - (start + pick + pack - M(12));
    const busy = rest.some((r) => r.kind !== "note" && isProtectedRow(r) && r.start < start - 1e-6 && r.end > want + 1e-6);
    if (!busy && want >= M(9, 30)) st = want;
  }
  const res = layPieces(rest, pieces, st, finish, half);
  return { rows: res.rows, applied: true };
}

function addMissingFbaOthers(rows, personName, week, dayKey) {
  const flags = othersFbaFlags(personName, week, dayKey);
  const sunday = noSundayFba(dayIso(week, dayKey));
  if (!flags.fba && !(sunday && flags.others)) return rows;
  if (!rows.some((r) => r.kind !== "note")) return rows;
  const iso = dayIso(week, dayKey);
  const half = isHalfDay(iso);
  const finish = half ? M(13) : M(15);
  const hasFba = rows.some((r) => /FBA/i.test(r.label));
  const hasOthers = rows.some((r) => /Others orders/.test(r.label));
  if (hasFba) return rows;
  const pieces = [];
  let from = M(10, 30);
  const dayLines = (((week?.people || []).find((x) => x.name === personName) || {}).days || []).find((d) => d.key === dayKey);
  const lineOthers = Boolean(dayLines && (dayLines.lines || []).some((l) => /others/i.test(l) && !/lamp/i.test(l)));
  const gridOthers = gridHasTask(personName, week, dayKey, "u3", (t) => /others/.test(t) && !/lamp/.test(t) && !/fba/.test(t));
  const addOthers = (lineOthers || gridOthers || (sunday && flags.others)) && !hasOthers;
  if (sunday) {
    // FBA is not done on Sundays; keep only the existing Others work.
    if (!addOthers || rows.some((r) => /others/i.test(r.label) && !/lamp shade/i.test(r.label))) return rows;
    return layPieces(rows, [
      { mins: 15, label: "Pick Others orders (1st round)" },
      { mins: 20, label: "Pack Others orders" },
    ], M(10, 15), finish, half).rows;
  }
  if (addOthers) { pieces.push({ mins: 15, label: "Pick Others orders (1st round)" }); from = M(10, 15); }
  const fc = TASK_FORECAST[iso];
  const n = fc && fc.fba ? fc.fba : 0;
  pieces.push({ mins: n ? round5(n * FBA_PICK_RATE) : 30, label: "FBA picking" });
  pieces.push({ mins: n ? round5(n * FBA_PACK_RATE) : 45, label: "FBA packing" });
  if (addOthers) pieces.push({ mins: 20, label: "Pack Others orders" });
  const need = pieces.reduce((a, p) => a + p.mins, 0);
  const capacity = (st) => {
    const probe = layPieces(rows, [{ mins: 10000, label: "probe" }], st, finish, half);
    return 10000 - probe.short;
  };
  const morning = rows.filter((r) => r.kind !== "note" && /print labels|finish printing|print remaining shipping labels|check hold orders/i.test(r.label) && r.end <= M(12)).map((r) => r.end);
  const earliest = morning.length ? Math.max(M(9, 30), Math.min(from, ...morning)) : Math.min(from, M(9, 45));
  let st = from;
  while (st > earliest && capacity(st) < need) st -= 5;
  // Avoid a short FBA tail after the break: start earlier when that keeps it before 12:00.
  if (!half && need > M(12) - st && need <= M(12) - earliest && capacity(M(12) - need) >= need) st = Math.min(st, M(12) - need);
  return layPieces(rows, pieces, st, finish, half).rows;
}


// Tue 29 Dec (Thulasi, Computer 1 + FBA, 67 FBA orders): keep every Computer 1 courier row, shortened,
// around the FBA block. Morning couriers incl. DPD finish by 11:00; 2nd DPD stays before 13:00;
// afternoon Amazon Prime finishes by 14:00.
const TUE29_ROWS = [
  [420, 480, "work", "Pick orders"],
  [480, 570, "work", "Print shipping labels for packed orders"],
  [570, 577.5, "work", "Print remaining shipping labels"],
  [577.5, 585, "work", "Check hold orders"],
  [585, 589, "work", "Pack Amazon Prime"],
  [589, 598, "work", "Pack DCV"],
  [598, 607, "work", "Pack Wayfair"],
  [607, 619, "work", "Pack 1st class"],
  [619, 627, "work", "Pack Evri"],
  [627, 628, "note", "Pack UPS parcels (if any)"],
  [627, 648, "work", "Pack Evri International"],
  [648, 660, "work", "Pack DPD"],
  [660, 685, "work", "FBA picking"],
  [685, 720, "work", "FBA packing"],
  [720, 750, "break", "Break"],
  [750, 765, "work", "Do 2nd picking"],
  [765, 780, "work", "Pack DPD"],
  [780, 780, "note", "Pick 2nd-round DPD parcels"],
  [780, 820, "work", "FBA packing"],
  [820, 832, "work", "Do 2nd packing: Single, 2 to 4, 5 to 15, Except"],
  [832, 836, "work", "Pack packlist orders"],
  [836, 840, "work", "Pack Amazon Prime"],
  [840, 840, "note", "Pack Amazon Prime before Replacement"],
  [840, 858, "work", "Pack Replacement orders"],
  [858, 872, "work", "Pack DCV, Wayfair, 1st class, Evri and Evri International"],
  [872, 880, "work", "Pack Lamp Shade"],
  [880, 885, "work", "Pack Evri International"],
  [885, 890, "work", "Do Royal Mail manifest"],
  [890, 895, "work", "Count parcels"],
  [895, 900, "work", "Check hold orders"],
  [900, 960, "work", "Kitchen cleaning"],
];

function restoreTue29(rows, personName, week, dayKey) {
  if (dayIso(week, dayKey) !== "2026-12-29" || !/^thulasi\b/i.test(String(personName || ""))) return rows;
  if (!rows.some((r) => r.label === "FBA picking")) return rows;
  return TUE29_ROWS.map(([start, end, kind, label]) => ({
    start, end, kind, label,
    when: kind === "note" ? "Note" : compactRange(start, end),
  }));
}

// ---- Unit 3 Others and Unit 3 FBA timelines (from the New UK Warehouse Time 2025 log, Nov-Dec 2026) ----
// Others log ("O -November 2026", "O -December 2026"), recent weeks:
//   Mon: 1st picking 7:15-8:30, packing 9:15-12:00, more packing 13:00-14:00, 2nd picking 13:25-14:35, 2nd packing to ~15:20.
//   Tue-Fri: 1st picking ~7:30-8:30, packing ~8:30/9:00-10:30, 2nd picking ~13:00-13:15, 2nd packing ~13:15-13:45.
// U3 FBA log ("U3 FBA.Vendor 2026"), December: picking ~9:30-10:30, FBA doing and packing done by ~11:45.
const M = (h, m = 0) => h * 60 + m;

function othersTemplate(dayKey, half, mondayHeavy) {
  if (half) {
    return {
      morning: [
        { start: M(7, 30), end: M(8, 30), kind: "work", label: "Others 1st picking" },
        { start: M(8, 30), end: M(10, 30), kind: "work", label: "Others packing" },
      ],
      afternoon: [{ start: M(11, 30), end: M(12, 30), kind: "work", label: "Others 2nd picking & packing" }],
    };
  }
  if (dayKey === "mon" || mondayHeavy) {
    return {
      morning: [
        { start: M(7, 15), end: M(8, 30), kind: "work", label: "Others 1st picking" },
        { start: M(8, 30), end: M(12), kind: "work", label: "Others packing" },
      ],
      afternoon: [
        { start: M(13), end: M(14), kind: "work", label: "Others packing" },
        { start: M(14), end: M(14, 30), kind: "work", label: "Others 2nd picking" },
        { start: M(14, 30), end: M(15), kind: "work", label: "Others 2nd packing" },
      ],
    };
  }
  if (dayKey === "sun") {
    return {
      morning: [
        { start: M(7, 30), end: M(8, 30), kind: "work", label: "Others 1st picking" },
        { start: M(8, 30), end: M(10, 30), kind: "work", label: "Others packing" },
      ],
      afternoon: [{ start: M(13), end: M(13, 45), kind: "work", label: "Others 2nd picking & packing" }],
    };
  }
  return {
    morning: [
      { start: M(7, 30), end: M(8, 30), kind: "work", label: "Others 1st picking" },
      { start: M(8, 30), end: M(10, 30), kind: "work", label: "Others packing" },
    ],
    afternoon: [
      { start: M(13), end: M(13, 15), kind: "work", label: "Others 2nd picking" },
      { start: M(13, 15), end: M(13, 45), kind: "work", label: "Others 2nd packing" },
    ],
  };
}

function u3FbaBlock() {
  return { start: M(10, 30), end: M(11, 45), kind: "work", label: "FBA picking & packing at Unit 3" };
}

function gridHasTask(personName, week, dayKey, siteId, test) {
  const site = (week?.sites || []).find((item) => item.id === siteId);
  if (!site) return false;
  for (const task of site.tasks) {
    if (!test(String(task.task || "").trim().toLowerCase())) continue;
    const cell = task.days.find((item) => item.key === dayKey);
    if (!cell || cell.holiday || cell.off || cell.leave) continue;
    if ((cell.names || []).includes(personName)) return true;
  }
  return false;
}

function personLineHas(personName, week, dayKey, test) {
  const person = (week?.people || []).find((item) => item.name === personName);
  const day = person?.days.find((item) => item.key === dayKey);
  return Boolean(day && (day.lines || []).some((line) => {
    const item = taskLine(line);
    if (item.sites && /F2/.test(item.sites) && !/Unit 3/.test(item.sites)) return false;
    return test(item.text.toLowerCase());
  }));
}

function othersFbaFlags(personName, week, dayKey) {
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey) || personOffThatDay(personName, week, dayKey)) return { others: false, fba: false };
  const isOthers = (t) => /others/.test(t) && !/lamp/.test(t);
  const isFba = (t) => /\bfba\b/.test(t);
  const others = gridHasTask(personName, week, dayKey, "u3", isOthers) || personLineHas(personName, week, dayKey, (t) => isOthers(t) && !/f2/.test(t));
  const fba = !noSundayFba(dayIso(week, dayKey)) && (gridHasTask(personName, week, dayKey, "u3", isFba) || personLineHas(personName, week, dayKey, (t) => isFba(t) && !/f2/.test(t)));
  return { others, fba };
}

// 29 Dec carries the Christmas holiday orders, so it follows the Monday Others pattern.
function isHeavyOthersDay(week, dayKey) {
  return dayIso(week, dayKey) === "2026-12-29";
}

function overlapsAny(rows, start, end) {
  return rows.some((row) => row.kind !== "note" && row.start < end && row.end > start);
}

function mergeSame(rows) {
  const sorted = rows.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const row of sorted) {
    const last = out[out.length - 1];
    if (last && last.kind === row.kind && last.label === row.label && row.kind !== "note" && Math.abs(last.end - row.start) < 0.01) {
      last.end = row.end;
      continue;
    }
    out.push({ ...row });
  }
  return out;
}

// Add Others / Unit 3 FBA blocks for this person. Returns rows without fixed-time tasks applied yet.
function withOthersFba(rows, personName, week, dayKey) {
  const flags = othersFbaFlags(personName, week, dayKey);
  if (!flags.others && !flags.fba) return { rows, applied: false };
  const half = isHalfDay(dayIso(week, dayKey));
  const timedCore = rows.some((row) => row.kind !== "note");
  let out = rows.map((row) => ({ ...row }));
  if (!timedCore) {
    if (flags.others) {
      const t = othersTemplate(dayKey, half, isHeavyOthersDay(week, dayKey));
      out.push(...t.morning, ...t.afternoon);
    }
    if (flags.fba) out.push(u3FbaBlock());
    if (!half && out.some((r) => r.start < M(12) && r.kind !== "note") && out.some((r) => r.start >= M(12, 30) && r.kind !== "note")) {
      out.push({ start: M(12), end: M(12, 30), kind: "break", label: "Break" });
    }
    return { rows: mergeSame(out), applied: true };
  }
  // Person already has a timed day (Computer 1/2 or Packing): fit Others/FBA only where the day is free,
  // and never take time from Computer/Packing work.
  const finish = half ? M(13) : M(15);
  const tryPlace = (start, end, label) => {
    if (end > finish && !(half && end <= M(13))) return false;
    if (!half && start < M(12, 30) && end > M(12)) return false;
    if (overlapsAny(out, start, end)) return false;
    out.push({ start, end, kind: "work", label });
    return true;
  };
  if (flags.fba) {
    const f = u3FbaBlock();
    if (!tryPlace(f.start, f.end, f.label)) {
      // look for any free 60 minutes between 9:00 and finish
      for (let s = M(9); s + 60 <= finish; s += 15) {
        if (tryPlace(s, s + 60, f.label)) break;
      }
    }
  }
  if (flags.others) {
    const t = othersTemplate(dayKey, half, isHeavyOthersDay(week, dayKey));
    for (const b of [...t.morning, ...t.afternoon]) tryPlace(b.start, b.end, b.label);
  }
  return { rows: mergeSame(out), applied: true };
}

function stampWhen(rows) {
  return rows.map((row) => ({
    ...row,
    when: row.kind === "note" ? "Note" : compactRange(row.start, row.end),
  }));
}


// Plain timeline wording: short actions, full courier names, no embedded deadlines.
const COURIERS = ["Amazon Prime", "DCV", "Wayfair", "1st class", "Evri International", "Evri", "DPD", "Royal Mail"];

function plainLabel(label) {
  let text = String(label || "").trim();
  const prefixMatch = text.match(/^(Unit 3|F2&F3):\s*/);
  const prefix = prefixMatch ? prefixMatch[0] : "";
  if (prefix) text = text.slice(prefix.length);
  text = text.replace(/\bAman\b/g, "Amazon Prime");
  const courierOnly = text.split(/,| and /).map((part) => part.trim()).filter(Boolean);
  if (courierOnly.length && courierOnly.every((part) => COURIERS.includes(part))) {
    return prefix + "Pack " + courierOnly.join(", ");
  }
  const rules = [
    [/^Picking$/, "Pick orders"],
    [/^Label printing – print labels for each packlist \(Single, 2 to 4, 5 to 15, Except\) as soon as it is packed(, and prepare the courier labels)?$/, "Print shipping labels for packed orders"],
    [/^Finish label printing and check hold orders by \d+:\d+$/, "Finish printing labels and check hold orders"],
    [/^Pack the Single packlist( until \d+:\d+)?$/, "Pack Single orders"],
    [/^Pack 2 to 4$/, "Pack 2 to 4 item orders"],
    [/^Pack 2 to 4 until \d+:\d+, then 5 to 15(, then Except)?$/, "Pack 2 to 4 item orders, then 5 to 15"],
    [/^Pack 2 to 4, then 5 to 15, then Except$/, "Pack 2 to 4, 5 to 15 and Except orders"],
    [/^Pack 5 to 15, then Except, until \d+:\d+; then help with courier packing$/, "Pack 5 to 15 and Except orders, then help pack courier orders"],
    [/^Help courier packing$/, "Help pack courier orders"],
    [/^Help pack the second DPD round$/, "Help pack the 2nd DPD round"],
    [/^Pack Amazon Prime, then check hold orders$/, "Pack Amazon Prime orders, then check hold orders"],
    [/^2nd picking and DPD packing, all rounds, done by \d+:\d+$/, "Do 2nd picking and pack DPD"],
    [/^2nd picking and DPD packing by \d+:\d+, then pack 2nd Amazon Prime by \d+:\d+$/, "Do 2nd picking and pack DPD, then pack 2nd Amazon Prime"],
    [/^2nd picking and 2nd packing for Amazon Prime, done by \d+:\d+$/, "Do 2nd picking and packing for Amazon Prime"],
    [/^2nd picking, DPD first$/, "Do 2nd picking, DPD first"],
    [/^2nd packing: Single, then 2 to 4, then 5 to 15, then Except$/, "Do 2nd packing: Single, 2 to 4, 5 to 15, Except"],
    [/^Finish picking and packing$/, "Finish picking and packing"],
    [/^Finish picking and packing, then Royal Mail manifest\. Count DPD, Prime and Royal Mail\. Check hold orders, then a quick tidy$/, "Finish picking and packing, Royal Mail manifest, check hold orders"],
    [/^Royal Mail manifest\. Count DPD, Prime and Royal Mail\. Check hold orders(, then a quick tidy|, then Box filling & tidying)?$/, "Royal Mail manifest, count parcels, check hold orders"],
    [/^Pack DCV, Wayfair, 1st class, Evri(,| and) Evri International$/, "Pack DCV, Wayfair, 1st class, Evri, Evri International"],
    [/^Lamp Shade$/, "Pack Lamp Shade"],
    [/^Lamp Shade & Others$/, "Pack Lamp Shade & Others"],
    [/^Packlists$/, "Pack packlist orders"],
    [/^Packlists, Replacement$/, "Pack packlist orders and Replacement"],
    [/^Replacement$/, "Pack Replacement orders"],
    [/^Box filling & tidying$/, "Fill boxes and tidy"],
    [/^Run the machines$/, "Run the machines"],
    [/^UPS parcels \(if any\) before \d+:\d+$/, "Pack UPS parcels (if any)"],
    [/^Pick 2nd-round DPD parcels before the break$/, "Pick 2nd-round DPD parcels"],
    [/^Do Amazon Prime before Replacement, done by \d+:\d+$/, "Pack Amazon Prime before Replacement"],
    [/^Amazon Prime done (by \d+:\d+, )?(around )?\d+:\d+$/, "Finish Amazon Prime"],
    [/^Others 1st picking$/, "Others: 1st picking"],
    [/^Others packing$/, "Others: packing"],
    [/^Others 2nd picking$/, "Others: 2nd picking"],
    [/^Others 2nd packing$/, "Others: 2nd packing"],
    [/^Others 2nd picking & packing$/, "Others: 2nd picking and packing"],
  ];
  for (const [pattern, replacement] of rules) {
    if (pattern.test(text)) return prefix + replacement;
  }
  // Fallback: drop embedded clock deadlines.
  text = text.replace(/,?\s*(done |until |by |before )\d+:\d+/g, "").replace(/\s{2,}/g, " ").trim();
  return prefix + text;
}

// One action per row: combined labels become separate rows with the same time.
const ACTION_SPLITS = {
  "Finish printing labels and check hold orders": [
    "Print remaining shipping labels",
    "Check hold orders"
  ],
  "Royal Mail manifest, count parcels, check hold orders": [
    "Do Royal Mail manifest",
    "Count parcels",
    "Check hold orders"
  ],
  "Finish picking and packing, Royal Mail manifest, check hold orders": [
    "Finish picking and packing",
    "Do Royal Mail manifest",
    "Check hold orders"
  ],
  "Finish picking and packing": [
    "Finish picking and packing"
  ],
  "Fill boxes and tidy": [
    "Fill boxes",
    "Tidy up"
  ],
  "Do 2nd picking and pack DPD": [
    "Do 2nd picking",
    "Pack DPD"
  ],
  "Do 2nd picking and pack DPD, then pack 2nd Amazon Prime": [
    "Do 2nd picking",
    "Pack DPD",
    "Pack 2nd Amazon Prime"
  ],
  "Do 2nd picking and packing for Amazon Prime": [
    "Do 2nd picking for Amazon Prime",
    "Do 2nd packing for Amazon Prime"
  ],
  "Pack packlist orders and Replacement": [
    "Pack packlist orders",
    "Pack Replacement orders"
  ],
  "Pack 2 to 4 item orders, then 5 to 15": [
    "Pack 2 to 4 item orders",
    "Pack 5 to 15 item orders"
  ],
  "Pack 5 to 15 and Except orders, then help pack courier orders": [
    "Pack 5 to 15 and Except orders",
    "Help pack courier orders"
  ],
  "Pack Amazon Prime orders, then check hold orders": [
    "Pack Amazon Prime",
    "Check hold orders"
  ],
  "Pack DCV, Wayfair, 1st class, Evri, Evri International": [
    "Pack DCV, Wayfair, 1st class, Evri and Evri International"
  ],
  "Others: 1st picking": [
    "Pick Others orders (1st round)"
  ],
  "Others: packing": [
    "Pack Others orders"
  ],
  "Others: 2nd picking": [
    "Pick Others orders (2nd round)"
  ],
  "Others: 2nd packing": [
    "Pack Others orders (2nd round)"
  ],
  "FBA picking & packing at F2F3": [
    "Pick and pack FBA orders at F2&F3"
  ],
  "FBA picking & packing at Unit 3": [
    "Pick and pack FBA orders at Unit 3"
  ],
  "Vendor picking at Unit 3": [
    "Pick Vendor orders at Unit 3"
  ]
};

function splitActions(label) {
  const text = String(label || "");
  const m = text.match(/^(Unit 3: |F2&F3: )?(.*)$/);
  const prefix = m[1] || "";
  const parts = ACTION_SPLITS[m[2]] || [m[2]];
  return parts.map((part) => prefix + part);
}

export function plainTimelineRows(rows) {
  const out = [];
  for (let row of rows) {
    const labels = splitActions(plainLabel(row.label));
    // Several actions written in one row: give each its own slice of that row's time, in order.
    const span = row.end - row.start;
    const base = row.start;
    const origEnd = row.end;
    const canSplit = row.kind !== "note" && labels.length > 1 && span >= 0.05 * labels.length - 1e-9;
    labels.forEach((label, i) => {
    if (canSplit) {
      const st = base + (span * i) / labels.length;
      const en = i === labels.length - 1 ? origEnd : base + (span * (i + 1)) / labels.length;
      row = { ...row, start: st, end: en, when: compactRange(st, en) };
    }
    const last = out[out.length - 1];
    if (last && last.kind === row.kind && last.label === label && row.kind !== "note" && Math.abs(last.end - row.start) < 0.01) {
      last.end = row.end;
      last.when = compactRange(last.start, last.end);
      return;
    }
    out.push({ ...row, label });
    });
  }
  return sequenceOverlaps(out);
}

/** No two timed rows may overlap. Rows that overlap are kept in time order and laid end to end
 *  across the time they covered, each keeping its share of that time. */
function sequenceOverlaps(rows) {
  const work = rows.map((r, i) => ({ r, i })).filter((x) => x.r.kind !== "note");
  work.sort((a, b) => a.r.start - b.r.start || a.r.end - b.r.end || a.i - b.i);
  const groups = [];
  for (const x of work) {
    const g = groups[groups.length - 1];
    if (g && x.r.start < g.end - 1e-9) { g.items.push(x); g.end = Math.max(g.end, x.r.end); }
    else groups.push({ items: [x], end: x.r.end });
  }
  for (const g of groups) {
    if (g.items.length < 2) continue;
    const start = g.items[0].r.start;
    const total = g.items.reduce((s, x) => s + (x.r.end - x.r.start), 0) || 1;
    const span = g.end - start;
    let t = start;
    g.items.forEach((x, k) => {
      const en = k === g.items.length - 1 ? g.end : t + (span * (x.r.end - x.r.start)) / total;
      x.r = { ...x.r, start: t, end: en, when: compactRange(t, en) };
      t = en;
    });
  }
  const repl = new Map();
  for (const g of groups) for (const x of g.items) repl.set(x.i, x.r);
  return rows.map((r, i) => (repl.has(i) ? repl.get(i) : r));
}

function baseDayTimeline(personName, week, dayKey) {
  const parts = personBlocks(personName, week, dayKey);
  const multi = parts.length > 1;
  let rows = [];
  for (const { site, blocks } of parts) {
    for (const block of blocks) {
      const kind = block.kind === "note" ? "note" : block.kind === "break" || /^break$/i.test(block.label) ? "break" : "work";
      rows.push({
        start: block.start,
        end: block.end,
        kind,
        label: multi ? `${site.label}: ${block.label}` : block.label,
        when: kind === "note" ? "Note" : compactRange(block.start, block.end),
      });
    }
  }
  rows.sort((a, b) => a.start - b.start || a.end - b.end);
  const kitchen = hasKitchenTask(personName, week, dayKey);
  const vasuFba = hasVasuFba(personName, week, dayKey);
  const vendor = hasVendorPicking(personName, week, dayKey);
  const returns = hasReturnParcel(personName, week, dayKey);
  const extra = withOthersFba(rows, personName, week, dayKey);
  rows = extra.rows;
  if (!kitchen && !vasuFba && !vendor && !returns) {
    let plain = plainTimelineRows(extra.applied ? stampWhen(rows) : rows);
    plain = splitExistingFba(plain, dayIso(week, dayKey), isHalfDay(dayIso(week, dayKey))).rows;
    plain = addMissingFbaOthers(plain, personName, week, dayKey);
    return stampWhen(sequenceOverlaps(withShortLabels(restoreTue29(stampWhen(sequenceOverlaps(plain)), personName, week, dayKey), personName, week, dayKey)));
  }
  const half = isHalfDay(dayIso(week, dayKey));
  let timed = rows;
  if (vasuFba) timed = withVasuFba(timed);
  if (vendor) timed = withVendorPicking(timed);
  if (returns) timed = withReturnParcel(timed, half);
  if (kitchen) timed = withKitchenCleaning(timed, half);
  let plain = plainTimelineRows(stampWhen(timed));
  const halfD = isHalfDay(dayIso(week, dayKey));
  plain = splitExistingFba(plain, dayIso(week, dayKey), halfD).rows;
  plain = addMissingFbaOthers(plain, personName, week, dayKey);
  return stampWhen(sequenceOverlaps(withShortLabels(restoreTue29(stampWhen(sequenceOverlaps(plain)), personName, week, dayKey), personName, week, dayKey)));
}

// Suresh at Unit 3: fixed 7:00-7:30 UK count. Driven by his PER PERSON line.
function hasMinusDoubtCount(personName, week, dayKey) {
  if (personName !== "Suresh" || dayKey === "sat" || wholeDayHoliday(week, dayKey)) return false;
  if (personOffThatDay(personName, week, dayKey)) return false;
  const person = (week?.people || []).find((item) => item.name === personName);
  const day = person?.days.find((item) => item.key === dayKey);
  return Boolean(day && (day.lines || []).some((line) => {
    const item = taskLine(line);
    return /^minus\/doubt stock count$/i.test(item.text.trim()) && (!item.sites || item.sites.includes("Unit 3"));
  }));
}

function withMinusDoubtCount(rows) {
  const start = 7 * 60;
  const end = 7 * 60 + 30;
  const out = [{ start, end, kind: "work", label: "Minus/doubt stock count", when: compactRange(start, end) }];
  for (const row of rows) {
    if (row.kind === "note") {
      out.push({ ...row });
    } else if (row.start < end && row.end > start) {
      if (row.start < start) out.push({ ...row, end: start });
      if (row.end > end) out.push({ ...row, start: end });
    } else {
      out.push({ ...row });
    }
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return stampWhen(out);
}

export function dayTimeline(personName, week, dayKey) {
  const rows = baseDayTimeline(personName, week, dayKey);
  const result = hasMinusDoubtCount(personName, week, dayKey) ? withMinusDoubtCount(rows) : rows;
  if (noFridayReturnParcel(dayIso(week, dayKey))) return result.filter((row) => !/return\s*parcels?/i.test(String(row.label || "")));
  if (noSundayVendor(dayIso(week, dayKey))) return result.filter((row) => !/\bFBA\b/i.test(String(row.label || "")) && !isVendorTask(row.label));
  return noSundayFba(dayIso(week, dayKey)) ? result.filter((row) => !/\bFBA\b/i.test(String(row.label || ""))) : result;
}

function morningGridNoteRaw(personName, lines, week, dayKey) {
  if (noFridayReturnParcel(dayIso(week, dayKey))) lines = (lines || []).filter((line) => !/return\s*parcels?/i.test(line));
  if (noSundayFba(dayIso(week, dayKey))) lines = (lines || []).map(withoutFbaLine).filter(Boolean);
  if (noSundayVendor(dayIso(week, dayKey))) lines = (lines || []).filter((line) => !isVendorTask(line));
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey)) return "";
  const half = isHalfDay(dayIso(week, dayKey));
  const siteIds = [];
  for (const line of lines || []) {
    const item = taskLine(line);
    if (!MORNING_TASKS.has(item.text.trim().toLowerCase())) continue;
    const id = siteIdFromLabel(item.sites);
    if (id && !siteIds.includes(id)) siteIds.push(id);
  }
  const notes = [];
  const kitchen = hasKitchenTask(personName, week, dayKey);
  const vasuFba = hasVasuFba(personName, week, dayKey);
  const vendor = hasVendorPicking(personName, week, dayKey);
  const returns = hasReturnParcel(personName, week, dayKey);
  for (const id of siteIds) {
    const roles = assignRoles(crewByRole(week, id, dayKey)).get(personName);
    if (!roles || !roles.size) continue;
    const blocks = blocksForRoles(id, dayKey, roles);
    let timed = half ? coalesceTimeline(applyHalfDay(blocks), { finishBy: 13 * 60 }) : blocks;
    if (vasuFba) timed = withVasuFba(timed);
    if (vendor) timed = withVendorPicking(timed);
    if (returns) timed = withReturnParcel(timed, half);
    if (kitchen) timed = withKitchenCleaning(timed, half);
    if (id === "u3" && hasMinusDoubtCount(personName, week, dayKey)) timed = withMinusDoubtCount(timed);
    const text = timed
      .map((block) => (block.kind === "note" ? `Note: ${block.label}` : `${compactRange(block.start, block.end)} ${block.label}`))
      .join("\n");
    if (!text) continue;
    notes.push(siteIds.length > 1 ? `${id === "u3" ? "Unit 3" : "F2&F3"}\n${text}` : text);
  }
  const flagsOF = othersFbaFlags(personName, week, dayKey);
  if (flagsOF.others || flagsOF.fba) {
    if (!notes.length) {
      return dayTimeline(personName, week, dayKey)
        .map((block) => (block.kind === "note" ? `Note: ${block.label}` : `${compactRange(block.start, block.end)} ${block.label}`))
        .join("\n");
    }
  }
  if (!notes.length && (vasuFba || kitchen || vendor || returns)) {
    const extra = [];
    if (vasuFba) extra.push({ start: 10 * 60 + 30, end: 11 * 60 + 35, kind: "work", label: VASU_FBA_LABEL });
    if (vendor) extra.push({ start: 11 * 60, end: 11 * 60 + 45, kind: "work", label: VENDOR_PICKING_LABEL });
    if (returns) {
      const rs = half ? 12 * 60 + 30 : 14 * 60 + 30;
      const re = half ? 13 * 60 : 15 * 60;
      extra.push({ start: rs, end: re, kind: "work", label: RETURN_PARCEL_LABEL });
    }
    if (kitchen) {
      const start = half ? 12 * 60 + 30 : 15 * 60;
      const end = half ? 13 * 60 : 16 * 60;
      extra.push({ start, end, kind: "work", label: "Kitchen cleaning" });
    }
    extra.sort((a, b) => a.start - b.start);
    notes.push(extra.map((row) => compactRange(row.start, row.end) + " " + row.label).join("\n"));
  }
  return notes.join("\n");
}

export function dayClockLines(dayKey, iso = "") {
  const half = isHalfDay(iso);
  if (!sitePlanText("u3", dayKey)) return [];
  const lines = ["u3", "f2"].map((id) => ({
    label: id === "u3" ? "Unit 3" : "F2&F3",
    text: `${sitePlanText(id, dayKey, { half })}.`,
  }));
  if (half) {
    lines.push({
      label: "Half day",
      text: "Finish at 13:00. No 12:00 break. 2nd picking 11:30–12:00, DPD first. Picking and packing done by 12:30.",
    });
    return lines;
  }
  lines.push({ label: "Couriers", text: courierSentence() });
  return lines;
}

export function workingHoursPlan() {
  return hoursPlan();
}

function siteIdFromLabel(sites) {
  const label = String(sites || "");
  const unit3 = label.includes("Unit 3");
  const f2 = label.includes("F2");
  if (unit3 && !f2) return "u3";
  if (f2 && !unit3) return "f2";
  return "";
}

function shiftIso(iso, count) {
  const [year, month, day] = String(iso).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

// FBA is not done on Sundays at either site, from Sun 3 Jan 2027.
export function noSundayFba(iso) {
  if (!iso || iso < "2027-01-03") return false;
  return new Date(iso + "T00:00:00Z").getUTCDay() === 0;
}

export function withoutFbaLine(line) {
  const text = String(line || "");
  if (!/\bfba\b/i.test(text)) return text;
  const item = taskLine(text);
  const prefix = text.slice(0, text.length - item.text.length);
  const parts = item.text.split(/\s*(?:,|\/|&|\+|;|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p) => !/\bfba\b/i.test(p));
  if (!kept.length) return "";
  return prefix + kept.join(" / ");
}

// Vendor is not done on Sundays at either site, from Sun 3 Jan 2027.
export function noSundayVendor(iso) {
  if (!iso || iso < "2027-01-03") return false;
  return new Date(iso + "T00:00:00Z").getUTCDay() === 0;
}

export function isVendorTask(text) {
  return /\bvendors?\b/i.test(String(text || "").replace(/\u200B/g, ""));
}

export function parseWeek(rows, tabName) {
  const range = rangeFromTab(tabName);
  const sites = [];
  let site = null;
  let mode = "";
  let gridDays = [];
  let personHeader = null;
  const people = [];
  let fromGrid = false;

  for (let i = 1; i < rows.length; i++) {
    const cells = (rows[i] || []).map((value) => String(value ?? "").trim());
    if (!cells.some(Boolean)) continue;
    const kind = sectionKind(cells[0]);
    if (kind === "u3" || kind === "f2") {
      mode = "grid";
      site = { id: kind, label: kind === "u3" ? "Unit 3" : "F2&F3", tasks: [] };
      sites.push(site);
      continue;
    }
    if (kind === "person") {
      mode = "person";
      site = null;
      continue;
    }
    if (mode === "grid" && /^task\s*\/\s*role$/i.test(cells[0])) {
      gridDays = [];
      cells.slice(1).forEach((value, index) => {
        const day = parseDayHeader(value);
        if (day) gridDays.push({ index, day: withIso(day, range) });
      });
      continue;
    }
    if (mode === "person" && /^name$/i.test(cells[0])) {
      personHeader = cells;
      continue;
    }
    if (mode === "grid" && site && cells[0] && gridDays.length) {
      const days = gridDays.map(({ index, day }) => cellDay(day, cells[index + 1] || ""));
      site.tasks.push({ task: cells[0].replace(/\u200B/g, "").replace(/\s+/g, " ").trim(), added: /\u200B/.test(cells[0]), days });
      continue;
    }
    if (mode === "person" && personHeader && cells[0] && !/^name$/i.test(cells[0])) {
      const person = personFromRow(cells, personHeader, range);
      if (person && !people.some((item) => item.name === person.name)) people.push(person);
    }
  }

  for (const s of sites) {
    for (const task of s.tasks) {
      task.days.forEach((day, idx) => {
        if (!noSundayFba(day.iso) || day.holiday) return;
        if (/\bfba\b/i.test(task.task) && !/others/i.test(task.task)) task.days[idx] = cellDay(day, "");
      });
    }
  }
  for (const person of people) {
    person.days.forEach((day, idx) => {
      if (!noSundayFba(day.iso) || day.holiday) return;
      const old = day.lines || [];
      let lines = old.map(withoutFbaLine).filter(Boolean);
      // A combined Others/FBA grid cell still means Others on Sunday.
      const keptOthers = gridHasTask(person.name, { sites }, day.key, "u3", (t) => /others/.test(t) && /fba/.test(t));
      if (keptOthers && !day.off && !day.leave && !lines.some((l) => /others/i.test(l) && !/f2/i.test(l) && !/lamp/i.test(l))) {
        lines.push("U3 Others");
      }
      if (JSON.stringify(lines) !== JSON.stringify(old)) person.days[idx] = cellDay(day, lines.join("\n"));
    });
  }

  for (const s of sites) {
    for (const task of s.tasks) {
      if (!isVendorTask(task.task)) continue;
      task.days.forEach((day, idx) => {
        if (noSundayVendor(day.iso) && !day.holiday) task.days[idx] = cellDay(day, "");
      });
    }
  }
  for (const person of people) {
    person.days.forEach((day, idx) => {
      if (!noSundayVendor(day.iso) || day.holiday) return;
      const old = day.lines || [];
      const lines = old.filter((line) => !isVendorTask(line));
      if (lines.length !== old.length) person.days[idx] = cellDay(day, lines.join("\n"));
    });
  }

  for (const s of sites) {
    for (const task of s.tasks) {
      if (!/return\s*parcels?/i.test(task.task)) continue;
      task.days.forEach((day, idx) => {
        if (noFridayReturnParcel(day.iso) && !day.holiday && day.raw) task.days[idx] = cellDay(day, "");
      });
    }
  }
  for (const person of people) {
    person.days.forEach((day, idx) => {
      if (!noFridayReturnParcel(day.iso) || day.holiday) return;
      const old = day.lines || [];
      const lines = old.filter((line) => !/return\s*parcels?/i.test(line));
      if (lines.length !== old.length) person.days[idx] = cellDay(day, lines.join("\n"));
    });
  }

  if (!people.length && sites.length) {
    people.push(...peopleFromGrid(sites));
    fromGrid = people.length > 0;
  }
  people.sort((a, b) => a.name.localeCompare(b.name));

  return {
    tabName,
    title: String(rows[0]?.[0] || "").trim(),
    note: String(rows[0]?.[1] || "").trim(),
    draft: /\(draft\)/i.test(tabName),
    startIso: range ? range.start.toISOString().slice(0, 10) : "",
    endIso: range ? range.end.toISOString().slice(0, 10) : "",
    sites,
    people,
    fromGrid,
  };
}

function sectionKind(value) {
  const token = String(value || "").trim().toLowerCase().replace(/\s+/g, "");
  if (token === "unit3") return "u3";
  if (token === "f2&f3" || token === "f2f3") return "f2";
  if (token === "perperson") return "person";
  return "";
}

function parseDayHeader(value) {
  const header = String(value || "").trim();
  const match = header.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+(\d{1,2})\b/i);
  if (!match) return null;
  return { key: match[1].slice(0, 3).toLowerCase(), header };
}

function withIso(day, range) {
  if (!range || !DAY_ORDER.includes(day.key)) return { ...day, iso: "", label: day.header, shortLabel: day.header };
  const date = new Date(range.start.getTime() + DAY_ORDER.indexOf(day.key) * 86400000);
  const iso = date.toISOString().slice(0, 10);
  return { ...day, iso, label: formatDay(iso, "long"), shortLabel: formatDay(iso, "short") };
}

function classifyCell(raw) {
  const text = String(raw || "").trim();
  if (!text) return { holiday: false, off: false, leave: false, lines: [] };
  if (isHoliday(text)) return { holiday: true, off: false, leave: false, lines: [] };
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  if (lines.length && lines.every((line) => isDayOffCell(line))) {
    return { holiday: false, off: true, leave: false, lines: [] };
  }
  if (lines.length && lines.every((line) => isLeave(line))) {
    return { holiday: false, off: false, leave: true, lines };
  }
  return { holiday: false, off: false, leave: false, lines };
}

function cellDay(day, raw) {
  const info = classifyCell(raw);
  return {
    ...day,
    raw: String(raw || "").trim(),
    holiday: info.holiday,
    off: info.off,
    leave: info.leave,
    lines: info.lines,
    names: info.holiday || info.off || info.leave ? [] : splitNames(raw),
  };
}

function personFromRow(cells, header, range) {
  const name = canonicalName(cells[0]);
  if (!name) return null;
  let sitesText = "";
  let dayOff = "";
  const days = [];
  header.forEach((label, index) => {
    if (index === 0) return;
    if (/^site/i.test(label)) {
      sitesText = cells[index] || "";
      return;
    }
    if (/day\s*off/i.test(label)) {
      dayOff = cells[index] || "";
      return;
    }
    const day = parseDayHeader(label);
    if (!day) return;
    days.push(cellDay(withIso(day, range), cells[index] || ""));
  });
  return { name, sitesText, dayOff, days };
}

function peopleFromGrid(sites) {
  const catalog = [];
  const map = new Map();
  for (const site of sites) {
    const code = site.id === "u3" ? "U3" : "F2F3";
    for (const task of site.tasks) {
      for (const day of task.days) {
        if (!catalog.some((item) => item.key === day.key)) {
          catalog.push({
            key: day.key,
            iso: day.iso,
            label: day.label,
            shortLabel: day.shortLabel,
            header: day.header,
          });
        }
        if (!day.raw || day.holiday || day.off) continue;
        for (const rawName of day.names) {
          const name = canonicalName(rawName);
          if (!name) continue;
          if (!map.has(name)) map.set(name, { name, codes: new Set(), byDay: new Map() });
          const person = map.get(name);
          person.codes.add(code);
          if (!person.byDay.has(day.key)) {
            person.byDay.set(day.key, { ...day, lines: [], names: [], holiday: false, off: false });
          }
          person.byDay.get(day.key).lines.push(`${code} ${task.task}`);
        }
      }
    }
  }

  const people = [];
  for (const person of map.values()) {
    const days = catalog.map((meta) => {
      const existing = person.byDay.get(meta.key);
      const holiday = wholeDayHoliday({ sites }, meta.key);
      if (holiday) return { ...meta, raw: "HOLIDAY", holiday: true, off: false, lines: [], names: [] };
      if (existing) return existing;
      return { ...meta, raw: "", holiday: false, off: false, lines: [], names: [] };
    });
    const off = new Set(["sat", ...(GRID_OFF[person.name.toLowerCase()] || [])]);
    for (const day of days) {
      if (day.lines.length || day.holiday) off.delete(day.key);
    }
    people.push({
      name: person.name,
      sitesText: ["U3", "F2F3"].filter((code) => person.codes.has(code)).join(", "),
      dayOff: DAY_ORDER.filter((key) => off.has(key)).map((key) => DAY_SHORT[key]).join("\n"),
      days,
    });
  }
  return people;
}

export { DAY_ORDER, DAY_FULL };

export function morningGridNote(personName, lines, week, dayKey) {
  let text = morningGridNoteRaw(personName, lines, week, dayKey);
  if (hasMinusDoubtCount(personName, week, dayKey) && !text.includes("Minus/doubt stock count")) {
    text = compactRange(7 * 60, 7 * 60 + 30) + " Minus/doubt stock count" + (text ? "\n" + text : "");
  }
  if (!text) return text;
  return text.split("\n").map((line) => {
    const site = line.match(/^(Unit 3|F2&F3)$/);
    if (site) return line;
    const m = line.match(/^(Note: |\d+:\d+–\d+:\d+ )?(.*)$/);
    return splitActions(plainLabel(m[2])).map((part) => (m[1] || "") + part).join("\n");
  }).join("\n");
}

// ---- Label printing is 30 minutes on Computer 1 ----
// Unit 3 Computer 1: "Print shipping labels for packed orders" is 30 min after picking (was up to 9:30,
// plus "Print remaining shipping labels"). The morning rows after it move earlier into the freed time.
// Half days get back the morning courier rows (1st class, Evri, Evri International) that were squeezed out.
const LABEL_MAIN = "Print shipping labels for packed orders";
const LABEL_REST = "Print remaining shipping labels";
const HALF_DAY_MORNING_COURIERS = [
  [7, "Pack Amazon Prime"],
  [16, "Pack DCV"],
  [15, "Pack Wayfair"],
  [22, "Pack 1st class"],
  [15, "Pack Evri"],
  [30, "Pack Evri International"],
];

function isC1Timeline(personName, week, dayKey) {
  for (const site of week?.sites || []) {
    const roles = assignRoles(crewByRole(week, site.id, dayKey)).get(personName);
    if (roles && roles.has("c1")) return site.id;
  }
  return "";
}

function shiftRow(r, delta) {
  return { ...r, start: r.start + delta, end: r.end + delta };
}

function withShortLabels(rows, personName, week, dayKey) {
  const site = isC1Timeline(personName, week, dayKey);
  if (!site || !rows.length) return rows;
  const iso = dayIso(week, dayKey);
  const half = isHalfDay(iso);
  const timed = rows.filter((r) => r.kind !== "note").sort((a, b) => a.start - b.start);
  const notes = rows.filter((r) => r.kind === "note");

  // F2&F3 has no label printing task: never add one there.
  if (site === "f2") return rows;

  const label = timed.find((r) => r.label === LABEL_MAIN);
  if (!label) return rows;
  const rest = timed.find((r) => r.label === LABEL_REST && r.start >= label.end - 1e-6);
  const oldEnd = rest ? rest.end : label.end;
  const newEnd = label.start + 30;
  if (oldEnd <= newEnd + 1e-6) return rows;
  const delta = oldEnd - newEnd;
  const newLabel = { ...label, end: newEnd };

  // Morning window: rows after the label block, before the break (full day) or before the
  // half-day 2nd picking.
  const limit = half ? HALF_SECOND_MIN : M(12);
  const morning = timed.filter((r) => r !== label && r !== rest && r.start >= oldEnd - 1e-6 && r.start < limit - 1e-6);
  const morningNotes = notes.filter((n) => n.start >= label.start - 1e-6 && n.start < limit - 1e-6);
  const others = timed.filter((r) => !morning.includes(r) && r !== label && r !== rest);

  if (half) {
    // Keep the fixed rows at the start of the morning (e.g. hold orders check), then the restored
    // courier rows, then Others/FBA rows in their own order, all ending by 11:30.
    const fixed = morning.filter((r) => /^check hold orders$/i.test(r.label));
    const tail = morning.filter((r) => !fixed.includes(r) && /others|fba/i.test(r.label));
    const out = [...others, newLabel];
    let t = newEnd;
    for (const r of fixed) { const d = r.end - r.start; out.push({ ...r, start: t, end: t + d }); t += d; }
    for (const [mins, lab] of HALF_DAY_MORNING_COURIERS) { out.push({ start: t, end: t + mins, kind: "work", label: lab }); t += mins; }
    const tailTotal = tail.reduce((s, r) => s + (r.end - r.start), 0);
    const room = limit - t;
    const scale = tailTotal > room ? room / tailTotal : 1;
    for (const r of tail) {
      const d = (r.end - r.start) * scale;
      out.push({ ...r, start: t, end: t + d });
      t += d;
    }
    const later = out.filter((r) => r.kind !== "note" && r.start >= limit - 1e-6).sort((a, b) => a.start - b.start);
    if (later.length && t < later[0].start - 1e-6) {
      const lastMorning = out.filter((r) => r.kind !== "note" && r.end <= t + 1e-6 && r.start >= newEnd - 1e-6).sort((a, b) => b.end - a.end)[0];
      if (lastMorning) lastMorning.end = later[0].start;
    }
    const keepNotes = notes.filter((n) => !morningNotes.includes(n));
    const ups = morningNotes.filter((n) => /UPS/.test(n.label)).map((n) => ({ ...n, start: newEnd, end: newEnd }));
    return [...out, ...keepNotes, ...ups].sort((a, b) => a.start - b.start || a.end - b.end);
  }


  let moved = morning.map((r) => shiftRow(r, -delta));
  const movedNotes = morningNotes.map((n) => shiftRow(n, -delta));
  if (iso === "2026-12-29") {
    // Give the squeezed morning courier rows their usual Tue-Fri time back.
    const usual = new Map([["Pack Amazon Prime", 7], ["Pack DCV", 16], ["Pack Wayfair", 15], ["Pack 1st class", 22], ["Pack Evri", 15], ["Pack Evri International", 38], ["Pack DPD", 22]]);
    moved.sort((a, b) => a.start - b.start);
    const rebuilt = [];
    let t = newEnd;
    for (const r of moved) {
      const d = usual.has(r.label) && r.kind !== "note" ? usual.get(r.label) : r.end - r.start;
      rebuilt.push({ ...r, start: t, end: t + d });
      t += d;
    }
    if (t <= M(12) + 1e-6) moved = rebuilt;
  }
  // Spread any time left before the break over the morning courier rows, in proportion to their length.
  const morningSorted = moved.filter((r) => r.kind !== "note").sort((a, b) => a.start - b.start);
  const lastM = morningSorted[morningSorted.length - 1];
  if (lastM && lastM.end < M(12) - 1e-6) {
    const couriers = morningSorted.filter((r) => /^Pack /.test(r.label) && !/others|fba|lamp/i.test(r.label));
    const gap = M(12) - lastM.end;
    const total = couriers.reduce((sum, r) => sum + (r.end - r.start), 0);
    if (couriers.length && total > 0 && lastM === morningSorted[morningSorted.length - 1] && morningSorted.indexOf(couriers[couriers.length - 1]) >= 0) {
      const extra = new Map(couriers.map((r) => [r, (gap * (r.end - r.start)) / total]));
      let shift = 0;
      for (const r of morningSorted) {
        const dur = r.end - r.start + (extra.get(r) || 0);
        const ns = r.start + shift;
        shift += extra.get(r) || 0;
        r.start = ns;
        r.end = ns + dur;
      }
      // Notes stay with the row they followed: re-place UPS / 2nd-round DPD notes by nearest following row is not needed.
      lastM.end = M(12);
    } else {
      lastM.end = M(12);
    }
  }
  return [...others, newLabel, ...moved, ...movedNotes].sort((a, b) => a.start - b.start || a.end - b.end);
}
const HALF_SECOND_MIN = 11 * 60 + 30;
