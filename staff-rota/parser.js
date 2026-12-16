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
  const rows = [];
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

export function staffHours(key) {
  if (!["sun", "mon", "tue", "wed", "thu", "fri"].includes(key)) return null;
  const longMorning = key === "sun" || key === "mon";
  return {
    morningPicking: longMorning ? "3h" : "2h",
    morningPacking: longMorning ? "4h" : "3h",
    holdOrders: "½h",
    afternoonPicking: "2nd 2h · 3rd ½h · 4th ¼h",
    afternoonPacking: "2nd 2h · 3rd ½h · 4th ¼h",
  };
}

export function hourBadge(taskName, dayKey) {
  const hours = staffHours(dayKey);
  if (!hours) return "";
  const name = String(taskName || "").toLowerCase();
  const picking = /pick/.test(name);
  const packing = /pack/.test(name);
  if (!picking && !packing) return "";
  const parts = [];
  if (picking) parts.push(`Pick ${hours.morningPicking}`);
  if (packing) parts.push(`Pack ${hours.morningPacking}`);
  return parts.join(" · ");
}

const MORNING_TASKS = new Set(["computer 1", "computer 2", "packing"]);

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

export function dayTimetable(siteId, dayKey) {
  if (!["sun", "mon", "tue", "wed", "thu", "fri"].includes(dayKey)) return null;
  const longMorning = dayKey === "sun" || dayKey === "mon";
  const morningPick = longMorning ? 180 : 120;
  const morningPack = longMorning ? 240 : 180;
  const second = dayKey === "sun" ? 12 * 60 : dayKey === "mon" ? 12 * 60 + 30 : 12 * 60 + 45;
  const finish = 15 * 60;
  if (siteId === "u3") {
    return {
      label: "Unit 3",
      first: 7 * 60,
      hold: 11 * 60 + 30,
      second,
      third: dayKey === "sun" ? null : dayKey === "mon" ? 13 * 60 + 45 : 14 * 60,
      fourth: dayKey === "sun" ? null : dayKey === "mon" ? 14 * 60 + 25 : 14 * 60 + 35,
      afternoonHold: dayKey === "sun" ? 14 * 60 + 30 : dayKey === "mon" ? 14 * 60 + 45 : 14 * 60 + 50,
      finish,
      morningPick,
      morningPack,
    };
  }
  if (siteId === "f2") {
    return {
      label: "F2&F3",
      first: longMorning ? 7 * 60 : 8 * 60,
      hold: null,
      second,
      third: dayKey === "sun" ? null : dayKey === "mon" ? 14 * 60 : 14 * 60 + 15,
      fourth: dayKey === "sun" ? null : dayKey === "mon" ? 14 * 60 + 35 : 14 * 60 + 45,
      afternoonHold: null,
      finish,
      morningPick,
      morningPack,
    };
  }
  return null;
}

export function shiftPlan(siteId, dayKey, peopleCount) {
  const table = dayTimetable(siteId, dayKey);
  if (!table || !peopleCount || peopleCount < 1) return [];
  const specs = [
    { kind: "morning", start: table.first, pick: table.morningPick, pack: table.morningPack },
    { kind: "2nd", start: table.second, pick: 60, pack: 60 },
    { kind: "3rd", start: table.third, pick: 15, pack: 15 },
    { kind: "4th", start: table.fourth, pick: 7.5, pack: 7.5 },
  ].filter((item) => item.start != null);
  const plan = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const deadline = specs[i + 1]?.start ?? table.finish;
    const pickMins = fitMinutes(spec.start, spec.pick / peopleCount, deadline);
    const packStart = spec.start + pickMins;
    const packMins = fitMinutes(packStart, spec.pack / peopleCount, deadline);
    if (!pickMins && !packMins) continue;
    plan.push({
      kind: spec.kind,
      pickStart: spec.start,
      pickEnd: spec.start + pickMins,
      packStart,
      packEnd: packStart + packMins,
    });
  }
  return plan;
}

export function describeShift(siteId, dayKey, peopleCount) {
  return formatShiftList(shiftPlan(siteId, dayKey, peopleCount));
}

export function pickPackLines(personName, week, dayKey) {
  if (wholeDayHoliday(week, dayKey)) return [];
  const hits = [];
  for (const site of week?.sites || []) {
    const crew = morningCrewNames(week, site.id, dayKey);
    if (!crew.includes(personName)) continue;
    const text = describeShift(site.id, dayKey, crew.length);
    if (text) hits.push({ label: site.label, text });
  }
  if (hits.length === 1) return [hits[0].text];
  return hits.map((hit) => `${hit.label}: ${hit.text}`);
}

const BREAK_START = 12 * 60;
const BREAK_END = 12 * 60 + 30;

export function dayTimeline(personName, week, dayKey, { includeBreak = false } = {}) {
  if (dayKey === "sat" || wholeDayHoliday(week, dayKey)) return [];
  const bySite = [];
  for (const site of week?.sites || []) {
    const crew = morningCrewNames(week, site.id, dayKey);
    if (!crew.includes(personName)) continue;
    const plan = shiftPlan(site.id, dayKey, crew.length);
    if (plan.length) bySite.push({ site, plan });
  }
  const multi = bySite.length > 1;
  const blocks = [];
  for (const { site, plan } of bySite) {
    for (const item of plan) {
      if (item.pickEnd > item.pickStart) {
        blocks.push(block(item.pickStart, item.pickEnd, item.kind, "pick", site.label, multi));
      }
      if (item.packEnd > item.packStart) {
        blocks.push(block(item.packStart, item.packEnd, item.kind, "pack", site.label, multi));
      }
    }
  }
  const breakOverlaps = blocks.some((item) => item.start < BREAK_END && item.end > BREAK_START);
  if ((blocks.length || includeBreak) && !breakOverlaps) {
    blocks.push(block(BREAK_START, BREAK_END, "break", "break", "", false));
  }
  blocks.sort((a, b) => a.start - b.start || a.end - b.end);
  return blocks;
}

function block(start, end, kind, part, siteLabel, multi) {
  const action = part === "pick" ? "Pick" : part === "pack" ? "Pack" : "Break";
  const text = kind === "morning" || kind === "break" ? action : `${kind} ${action.toLowerCase()}`;
  return {
    start,
    end,
    kind: kind === "break" ? "break" : part,
    label: multi ? `${siteLabel} ${text}` : text,
    when: rangeLabel(start, end),
  };
}

export function morningGridNote(personName, lines, week, dayKey) {
  if (wholeDayHoliday(week, dayKey)) return "";
  const siteIds = [];
  for (const line of lines || []) {
    const item = taskLine(line);
    if (!MORNING_TASKS.has(item.text.trim().toLowerCase())) continue;
    const siteId = siteIdFromLabel(item.sites);
    if (siteId && !siteIds.includes(siteId)) siteIds.push(siteId);
  }
  const notes = [];
  for (const siteId of siteIds) {
    const crew = morningCrewNames(week, siteId, dayKey);
    if (!crew.includes(personName)) continue;
    const morning = shiftPlan(siteId, dayKey, crew.length).find((item) => item.kind === "morning");
    const text = formatMorning(morning);
    if (!text) continue;
    notes.push(siteIds.length > 1 ? `${siteId === "u3" ? "Unit 3" : "F2&F3"}: ${text}` : text);
  }
  return notes.join("\n");
}

export function dayClockLines(dayKey) {
  const lines = [];
  for (const siteId of ["u3", "f2"]) {
    const table = dayTimetable(siteId, dayKey);
    if (!table) continue;
    const parts = [`1st pick ${clockLabel(table.first)}`];
    if (table.hold != null) parts.push(`Hold ${clockLabel(table.hold)}`);
    if (table.second != null) parts.push(`2nd ${clockLabel(table.second)}`);
    if (table.third != null) parts.push(`3rd ${clockLabel(table.third)}`);
    if (table.fourth != null) parts.push(`4th ${clockLabel(table.fourth)}`);
    if (table.afternoonHold != null) parts.push(`Afternoon hold ${clockLabel(table.afternoonHold)}`);
    parts.push("Finish 3:00 PM");
    lines.push({ label: table.label, text: `${parts.join(". ")}.` });
  }
  return lines;
}

function fitMinutes(start, want, deadline) {
  const rounded = round5(want);
  const room = deadline - start;
  if (rounded <= 0 || room <= 0) return 0;
  return Math.min(rounded, room);
}

function round5(mins) {
  if (!Number.isFinite(mins) || mins <= 0) return 0;
  return Math.round(mins / 5) * 5;
}

function formatShiftList(plan) {
  const bits = [];
  for (const item of plan) {
    if (item.kind === "morning") {
      const morning = formatMorning(item);
      if (morning) bits.push(morning.replaceAll(" · ", ", "));
      continue;
    }
    const start = item.pickEnd > item.pickStart ? item.pickStart : item.packStart;
    const end = item.packEnd > item.packStart ? item.packEnd : item.pickEnd;
    if (end > start) bits.push(`${item.kind} ${rangeLabel(start, end)}`);
  }
  return bits.join(", ");
}

function formatMorning(item) {
  if (!item) return "";
  const bits = [];
  if (item.pickEnd > item.pickStart) bits.push(`Pick ${rangeLabel(item.pickStart, item.pickEnd)}`);
  if (item.packEnd > item.packStart) bits.push(`Pack ${rangeLabel(item.packStart, item.packEnd)}`);
  return bits.join(" · ");
}

function rangeLabel(start, end) {
  const suffix = end >= 13 * 60 ? " PM" : "";
  return `${clock(start)}–${clock(end)}${suffix}`;
}

function clock(mins) {
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const h = h24 === 0 ? 12 : h24 > 12 ? h24 - 12 : h24;
  return `${h}:${String(m).padStart(2, "0")}`;
}

function clockLabel(mins) {
  return mins >= 13 * 60 ? `${clock(mins)} PM` : clock(mins);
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
      site.tasks.push({ task: cells[0].replace(/\s+/g, " "), days });
      continue;
    }
    if (mode === "person" && personHeader && cells[0] && !/^name$/i.test(cells[0])) {
      const person = personFromRow(cells, personHeader, range);
      if (person && !people.some((item) => item.name === person.name)) people.push(person);
    }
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
  const match = String(value || "").trim().match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+(\d{1,2})(?:\s+[A-Za-z]+)?/i);
  if (!match) return null;
  return { key: match[1].slice(0, 3).toLowerCase(), header: String(value).trim() };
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
