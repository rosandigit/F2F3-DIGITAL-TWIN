// Site hour blocks and the morning role split from the SOP timetables.
// Role rows exist for Unit 3 until 12:00. Other times, and all of F2&F3, use the site block.

const HOURLY_CSV = "site,day_type,time,activity\r\nUnit 3,Sunday,7 – 8,Picking\r\nUnit 3,Sunday,8 – 8.30,\"Pack Single, 2 to 4, 5 to 15 and Except, then check hold orders\"\r\nUnit 3,Sunday,8.30 – 9,Aman\r\nUnit 3,Sunday,9 – 9.30,\"Aman ¾, DCV ¼\"\r\nUnit 3,Sunday,9.30 – 10,\"DCV ¾, Wayfair ¼\"\r\nUnit 3,Sunday,10 – 10.30,\"Wayfair ½, 1st class ½\"\r\nUnit 3,Sunday,10.30 – 11,1st class; UPS parcels (if any) before 11:00\r\nUnit 3,Sunday,11 – 11.30,Evri\r\nUnit 3,Sunday,11.30 – 12,\"Evri International ¾, DPD ¼; Pick 2nd-round DPD parcels before the break\"\r\nUnit 3,Sunday,12 – 12.30,Break\r\nUnit 3,Sunday,12.30 – 13,\"2nd picking and DPD packing by 13:00, then pack 2nd Aman by 14:00\"\r\nUnit 3,Sunday,13 – 14,\"2nd packing: Single, then 2 to 4, then 5 to 15, then Except\"\r\nUnit 3,Sunday,14 – 14.30,\"Packlists ½, DCV and Wayfair and 1st class ¼, Evri International ¼\"\r\nUnit 3,Sunday,14.30 – 14.45,Evri International\r\nUnit 3,Sunday,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nUnit 3,Sunday,15 – 16,Box filling & tidying\r\nUnit 3,Monday,7 – 8,Picking\r\nUnit 3,Monday,8 – 9.30,\"Pack Single, 2 to 4, 5 to 15 and Except, then check hold orders\"\r\nUnit 3,Monday,9.30 – 10,\"Aman ½, DCV ½\"\r\nUnit 3,Monday,10 – 10.30,\"Wayfair ¾, 1st class ¼\"\r\nUnit 3,Monday,10.30 – 11,\"Evri ¾, 1st class ¼; UPS parcels (if any) before 11:00\"\r\nUnit 3,Monday,11 – 11.30,Evri International\r\nUnit 3,Monday,11.30 – 12,\"Evri International ½, DPD ½; Pick 2nd-round DPD parcels before the break\"\r\nUnit 3,Monday,12 – 12.30,Break\r\nUnit 3,Monday,12.30 – 13,\"2nd picking and DPD packing, all rounds, done by 13:00\"\r\nUnit 3,Monday,13 – 13.30,\"2nd packing: Single, then 2 to 4, then 5 to 15, then Except\"\r\nUnit 3,Monday,13.30 – 14,\"Packlists ½, Replacement, Aman ½ (Aman done by 14:00, around 13:58)\"\r\nUnit 3,Monday,14 – 14.30,\"Pack DCV, Wayfair, 1st class, Evri and Evri International\"\r\nUnit 3,Monday,14.30 – 14.45,Lamp Shade\r\nUnit 3,Monday,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nUnit 3,Monday,15 – 16,Box filling & tidying\r\nUnit 3,Tue–Fri,7 – 8,Picking\r\nUnit 3,Tue–Fri,8 – 9.30,\"Pack Single, 2 to 4, 5 to 15 and Except, then check hold orders\"\r\nUnit 3,Tue–Fri,9.30 – 10,\"Packlists ½, Aman ¼, DCV ¼\"\r\nUnit 3,Tue–Fri,10 – 10.30,\"Wayfair ½, 1st class ¼, DCV ¼\"\r\nUnit 3,Tue–Fri,10.30 – 11,\"1st class ½, Evri ½; UPS parcels (if any) before 11:00\"\r\nUnit 3,Tue–Fri,11 – 11.30,Evri International\r\nUnit 3,Tue–Fri,11.30 – 12,\"DPD ¾, Evri International ¼; Pick 2nd-round DPD parcels before the break\"\r\nUnit 3,Tue–Fri,12 – 12.30,Break\r\nUnit 3,Tue–Fri,12.30 – 13,\"2nd picking and DPD packing, all rounds, done by 13:00\"\r\nUnit 3,Tue–Fri,13 – 13.30,\"2nd packing: Single, then 2 to 4, then 5 to 15, then Except\"\r\nUnit 3,Tue–Fri,13.30 – 14,\"Packlists ¼, Aman ¼, Replacement ½ (Do Aman before Replacement, done by 14:00)\"\r\nUnit 3,Tue–Fri,14 – 14.30,\"Replacement ¼, Pack DCV, Wayfair, 1st class, Evri, Evri International\"\r\nUnit 3,Tue–Fri,14.30 – 14.45,\"Lamp Shade ¾, Evri International ¼\"\r\nUnit 3,Tue–Fri,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nUnit 3,Tue–Fri,15 – 16,Box filling & tidying\r\nF2&F3,Sunday,7 – 8,Picking\r\nF2&F3,Sunday,8 – 8.30,\"Aman ¾, DCV ¼\"\r\nF2&F3,Sunday,8.30 – 9,\"DCV ¼, Wayfair ¼, 1st class ¼, Evri ¼\"\r\nF2&F3,Sunday,9 – 9.30,\"Evri International ½, Evri ¼, DPD ¼\"\r\nF2&F3,Sunday,9.30 – 12,Lamp Shade & Others\r\nF2&F3,Sunday,12 – 12.30,Break\r\nF2&F3,Sunday,12.30 – 13,\"2nd picking and 2nd packing for Aman, done by 14:00\"\r\nF2&F3,Sunday,13 – 14.45,Run the machines\r\nF2&F3,Sunday,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nF2&F3,Sunday,15 – 16,Box filling & tidying\r\nF2&F3,Monday,7 – 8,Picking\r\nF2&F3,Monday,8 – 8.30,\"Aman ¾, DCV ¼\"\r\nF2&F3,Monday,8.30 – 9,\"Wayfair ¾, DCV ¼\"\r\nF2&F3,Monday,9 – 9.30,\"Evri ½, 1st class ¼, Evri International ¼\"\r\nF2&F3,Monday,9.30 – 10,\"Evri International ½, DPD ¼, Lamp Shade & Others ¼\"\r\nF2&F3,Monday,10 – 12,Lamp Shade & Others\r\nF2&F3,Monday,12 – 12.30,Break\r\nF2&F3,Monday,12.30 – 13,\"2nd picking and DPD packing, all rounds, done by 13:00; Pick 2nd-round DPD parcels before the break\"\r\nF2&F3,Monday,13 – 13.30,\"Replacement ¼, Aman ½, DCV ¼ (Aman done around 13:21)\"\r\nF2&F3,Monday,13.30 – 14,\"DCV ¼, Wayfair ¼, 1st class ¼, Evri International ¼\"\r\nF2&F3,Monday,14 – 14.30,\"Lamp Shade ¾, Evri International ¼\"\r\nF2&F3,Monday,14.30 – 14.45,Lamp Shade\r\nF2&F3,Monday,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nF2&F3,Monday,15 – 16,Box filling & tidying\r\nF2&F3,Tue–Fri,8 – 9,Picking\r\nF2&F3,Tue–Fri,9 – 9.30,\"Aman ¾, DCV ¼\"\r\nF2&F3,Tue–Fri,9.30 – 10,\"Wayfair ½, DCV ¼, 1st class ¼\"\r\nF2&F3,Tue–Fri,10 – 10.30,\"Evri International ½, Evri ¼, DPD ¼; UPS parcels (if any) before 11:00\"\r\nF2&F3,Tue–Fri,10.30 – 12,Lamp Shade & Others\r\nF2&F3,Tue–Fri,12 – 12.30,Break\r\nF2&F3,Tue–Fri,12.30 – 13,\"2nd picking and DPD packing, all rounds, done by 13:00; Pick 2nd-round DPD parcels before the break\"\r\nF2&F3,Tue–Fri,13 – 13.30,\"Replacement ½, Aman ½ (Aman done around 13:31)\"\r\nF2&F3,Tue–Fri,13.30 – 14,\"DCV ½, Wayfair ¼, 1st class ¼, Evri ¼, Evri International ¼\"\r\nF2&F3,Tue–Fri,14 – 14.30,\"Lamp Shade ¾, Evri International ¼\"\r\nF2&F3,Tue–Fri,14.30 – 14.45,Lamp Shade\r\nF2&F3,Tue–Fri,14.45 – 15,\"Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders\"\r\nF2&F3,Tue–Fri,15 – 16,Box filling & tidying\r\n";
const ROLE_CSV = "site,day_type,time,computer_1_main_pc,computer_2_person_2,packing_person_3\r\nUnit 3,Sunday,7 – 8,Picking,Picking,Picking\r\nUnit 3,Sunday,8 – 8.30,\"Label printing – print labels for each packlist (Single, 2 to 4, 5 to 15, Except) as soon as it is packed, and prepare the courier labels\",\"Pack 2 to 4, then 5 to 15, then Except\",Pack the Single packlist\r\nUnit 3,Sunday,8.30 – 9,\"Pack Aman, then check hold orders\",Help courier packing,Help courier packing\r\nUnit 3,Sunday,9 – 9.30,\"Aman ¾, DCV ¼\",Help courier packing,Help courier packing\r\nUnit 3,Sunday,9.30 – 10,\"DCV ¾, Wayfair ¼\",Help courier packing,Help courier packing\r\nUnit 3,Sunday,10 – 10.30,\"Wayfair ½, 1st class ½\",Help courier packing,Help courier packing\r\nUnit 3,Sunday,10.30 – 11,1st class; UPS parcels (if any) before 11:00,Help courier packing,Help courier packing\r\nUnit 3,Sunday,11 – 11.30,Evri,Help courier packing,Help courier packing\r\nUnit 3,Sunday,11.30 – 12,\"Evri International ¾, DPD ¼; Pick 2nd-round DPD parcels before the break\",Help pack the second DPD round,Help pack the second DPD round\r\nUnit 3,Monday,7 – 8,Picking,Picking,Picking\r\nUnit 3,Monday,8 – 9,\"Label printing – print labels for each packlist (Single, 2 to 4, 5 to 15, Except) as soon as it is packed\",Pack 2 to 4,Pack the Single packlist\r\nUnit 3,Monday,9 – 9.30,\"Label printing – print labels for each packlist (Single, 2 to 4, 5 to 15, Except) as soon as it is packed\",\"Pack 2 to 4 until 9:04, then 5 to 15, then Except\",Pack the Single packlist\r\nUnit 3,Monday,9.30 – 10,\"Check hold orders; Aman ½, DCV ½\",Help courier packing,Help courier packing\r\nUnit 3,Monday,10 – 10.30,\"Wayfair ¾, 1st class ¼\",Help courier packing,Help courier packing\r\nUnit 3,Monday,10.30 – 11,\"Evri ¾, 1st class ¼; UPS parcels (if any) before 11:00\",Help courier packing,Help courier packing\r\nUnit 3,Monday,11 – 11.30,Evri International,Help courier packing,Help courier packing\r\nUnit 3,Monday,11.30 – 12,\"Evri International ½, DPD ½; Pick 2nd-round DPD parcels before the break\",Help pack the second DPD round,Help pack the second DPD round\r\nUnit 3,Tue–Fri,7 – 8,Picking,Picking,Picking\r\nUnit 3,Tue–Fri,8 – 9,\"Label printing – print labels for each packlist (Single, 2 to 4, 5 to 15, Except) as soon as it is packed\",Pack 2 to 4,Pack the Single packlist\r\nUnit 3,Tue–Fri,9 – 9.30,\"Label printing – print labels for each packlist (Single, 2 to 4, 5 to 15, Except) as soon as it is packed\",\"Pack 2 to 4 until 9:13, then 5 to 15\",Pack the Single packlist until 9:22\r\nUnit 3,Tue–Fri,9.30 – 10,\"Finish label printing and check hold orders by 9:42; Aman ¼, DCV ¼\",\"Pack 5 to 15, then Except, until 9:42; then help with courier packing\",Help courier packing\r\nUnit 3,Tue–Fri,10 – 10.30,\"Wayfair ½, 1st class ¼, DCV ¼\",Help courier packing,Help courier packing\r\nUnit 3,Tue–Fri,10.30 – 11,\"1st class ½, Evri ½; UPS parcels (if any) before 11:00\",Help courier packing,Help courier packing\r\nUnit 3,Tue–Fri,11 – 11.30,Evri International,Help courier packing,Help courier packing\r\nUnit 3,Tue–Fri,11.30 – 12,\"DPD ¾, Evri International ¼; Pick 2nd-round DPD parcels before the break\",Help pack the second DPD round,Help pack the second DPD round\r\n";

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => String(value).trim()));
}

function clockMinutes(token) {
  const [hour, minute = "0"] = String(token).trim().split(".");
  return Number(hour) * 60 + Number(minute);
}

function parseSpan(text) {
  const [start, end] = String(text).split(/\s*[–-]\s*/);
  return { start: clockMinutes(start), end: clockMinutes(end) };
}

function dayKind(dayKey) {
  if (dayKey === "sun" || dayKey === "Sunday") return "sun";
  if (dayKey === "mon" || dayKey === "Monday") return "mon";
  if (dayKey === "mid" || dayKey === "Tue–Fri" || ["tue", "wed", "thu", "fri"].includes(dayKey)) return "mid";
  return "";
}

function siteId(label) {
  const text = String(label || "").toLowerCase();
  if (text.includes("unit 3")) return "u3";
  if (text.includes("f2")) return "f2";
  return "";
}

function loadHourly() {
  const [header, ...rows] = parseCsv(HOURLY_CSV);
  const index = Object.fromEntries(header.map((name, i) => [name.trim(), i]));
  const plan = { u3: { sun: [], mon: [], mid: [] }, f2: { sun: [], mon: [], mid: [] } };
  for (const row of rows) {
    const id = siteId(row[index.site]);
    const kind = dayKind(row[index.day_type]);
    if (!id || !kind) continue;
    plan[id][kind].push({ ...parseSpan(row[index.time]), activity: row[index.activity].trim() });
  }
  return plan;
}

function loadRoles() {
  const [header, ...rows] = parseCsv(ROLE_CSV);
  const index = Object.fromEntries(header.map((name, i) => [name.trim(), i]));
  const plan = { u3: { sun: [], mon: [], mid: [] }, f2: { sun: [], mon: [], mid: [] } };
  for (const row of rows) {
    const id = siteId(row[index.site]);
    const kind = dayKind(row[index.day_type]);
    if (!id || !kind) continue;
    plan[id][kind].push({
      ...parseSpan(row[index.time]),
      c1: row[index.computer_1_main_pc].trim(),
      c2: row[index.computer_2_person_2].trim(),
      pack: row[index.packing_person_3].trim(),
    });
  }
  return plan;
}

const HOURLY = loadHourly();
const ROLES = loadRoles();

const COVER = {
  c1: ["c2", "pack"],
  c2: ["pack", "c1"],
  pack: ["c2", "c1"],
};

export function assignRoles(byRole) {
  const order = ["c1", "c2", "pack"];
  const people = [];
  for (const key of order) {
    for (const name of byRole?.[key] || []) {
      if (name && !people.includes(name)) people.push(name);
    }
  }
  const roles = new Map(people.map((name) => [name, new Set()]));
  for (const key of order) {
    for (const name of byRole?.[key] || []) roles.get(name).add(key);
  }
  for (const column of order) {
    if ((byRole?.[column] || []).length || !people.length) continue;
    const pref = COVER[column];
    const ranked = [...people].sort((a, b) => {
      const size = roles.get(a).size - roles.get(b).size;
      if (size) return size;
      const score = (name) => {
        let best = 9;
        for (const held of roles.get(name)) {
          const at = pref.indexOf(held);
          if (at >= 0 && at < best) best = at;
        }
        return best;
      };
      return score(a) - score(b);
    });
    roles.get(ranked[0]).add(column);
  }
  return roles;
}

export function compactRange(start, end) {
  return `${formatClock(start)}–${formatClock(end)}`;
}

function lineText(block) {
  if (block.kind === "note") return `Note: ${block.label}`;
  return `${compactRange(block.start, block.end)} ${block.label}`;
}

function formatClock(mins) {
  const whole = Math.round(mins);
  const hour = Math.floor(whole / 60);
  const minute = whole % 60;
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

const FRACTION = { "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4 };

function extractParenNotes(text) {
  const source = String(text || "");
  if (!/[¼½¾]/.test(source)) return { text: source.trim(), notes: [] };
  const notes = [];
  const cleaned = source.replace(/\s*\(([^)]*)\)/g, (full, inner) => {
    if (/\bdone\b/i.test(inner)) {
      notes.push(inner.trim());
      return "";
    }
    return full;
  });
  return { text: cleaned.replace(/\s{2,}/g, " ").trim(), notes };
}

function isNoteClause(clause) {
  return /before\s+\d{1,2}:\d{2}/i.test(clause) || /\bif any\b/i.test(clause) || /2nd-round/i.test(clause);
}

function parseClause(clause) {
  return clause.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
    const match = part.match(/^(.*\S)\s+([¼½¾])$/);
    if (!match) return { type: "bare", label: part };
    return { type: "share", label: match[1].trim(), fraction: FRACTION[match[2]] };
  });
}

export function expandActivity(start, end, raw) {
  const source = String(raw || "").trim();
  if (!source) return [];
  if (/^break$/i.test(source)) return [{ start, end, label: "Break", kind: "break" }];
  const { text, notes } = extractParenNotes(source);
  const noteClauses = [];
  const tokens = [];
  for (const clause of text.split(";").map((item) => item.trim()).filter(Boolean)) {
    if (isNoteClause(clause) && !/[¼½¾]/.test(clause)) {
      noteClauses.push(clause);
      continue;
    }
    const parsed = parseClause(clause);
    if (parsed.some((token) => token.type === "share")) tokens.push(...parsed);
    else tokens.push({ type: "bare", label: clause });
  }
  const shares = tokens.filter((token) => token.type === "share");
  const items = [];
  if (!shares.length) {
    const label = tokens.map((token) => token.label).join("; ").trim();
    if (label) items.push({ start, end, label, kind: "work" });
  } else {
    const total = end - start;
    const sum = shares.reduce((totalShare, share) => totalShare + share.fraction, 0);
    const scale = sum > 1.02 ? sum : 1;
    const budget = sum > 1.02 ? total : Math.min(total, Math.round(total * Math.min(sum, 1)));
    const minutes = shares.map((share, index) => (
      index === shares.length - 1 ? 0 : Math.floor((total * share.fraction) / scale + 1e-9)
    ));
    const used = minutes.slice(0, -1).reduce((totalMinutes, value) => totalMinutes + value, 0);
    minutes[minutes.length - 1] = Math.max(0, budget - used);
    const leftover = total - budget;
    const bare = tokens.filter((token) => token.type === "bare");
    const attached = new Set();
    let cursor = start;
    if (bare.length && leftover > 0 && tokens[0].type === "bare") {
      items.push({ start: cursor, end: cursor + leftover, label: bare.map((token) => token.label).join("; "), kind: "work" });
      cursor += leftover;
      bare.forEach((token) => attached.add(token));
    }
    shares.forEach((share, index) => {
      let label = share.label;
      if (Math.abs(sum - 1) < 0.02) {
        const from = tokens.indexOf(share) + 1;
        const next = shares[index + 1];
        const to = next ? tokens.indexOf(next) : tokens.length;
        const extra = tokens.slice(from, to).filter((token) => token.type === "bare");
        if (extra.length) {
          label = `${label}, ${extra.map((token) => token.label).join(", ")}`;
          extra.forEach((token) => attached.add(token));
        }
      }
      const span = minutes[index];
      if (span > 0) items.push({ start: cursor, end: cursor + span, label, kind: "work" });
      cursor += span;
    });
    const pendingBare = bare.filter((token) => !attached.has(token));
    if (pendingBare.length && leftover > 0 && tokens[0].type !== "bare") {
      items.push({
        start: cursor,
        end: cursor + leftover,
        label: pendingBare.map((token) => token.label).join(", "),
        kind: "work",
      });
      pendingBare.forEach((token) => attached.add(token));
    }
    for (const token of tokens) {
      if (token.type === "bare" && !attached.has(token)) notes.push(token.label);
    }
  }
  for (const note of [...notes, ...noteClauses]) {
    const label = note.replace(/\s+/g, " ").trim();
    if (label) items.push({ start: end - 0.001, end, label, kind: "note" });
  }
  return items;
}

function blockLines(start, end, text) {
  return expandActivity(start, end, presentActivity(text));
}

function mergeRoleLines(lists) {
  const work = lists.map((list) => list.filter((item) => item.kind !== "note"));
  const bounds = new Set();
  for (const list of work) {
    for (const item of list) {
      bounds.add(item.start);
      bounds.add(item.end);
    }
  }
  const points = [...bounds].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    const labels = [];
    for (const list of work) {
      const hit = list.find((item) => item.start < to && item.end > from);
      if (hit && !labels.includes(hit.label)) labels.push(hit.label);
    }
    if (!labels.length) continue;
    out.push({ start: from, end: to, label: labels.join(" · "), kind: labels.every((label) => /^break$/i.test(label)) ? "break" : "work" });
  }
  const seen = new Set();
  for (const list of lists) {
    for (const item of list) {
      if (item.kind !== "note" || seen.has(item.label)) continue;
      seen.add(item.label);
      out.push(item);
    }
  }
  return out;
}

function presentActivity(text) {
  const value = String(text || "").trim();
  if (value === "Single") return "Single packlist";
  return value.replace(/^Single(?= until\b)/, "Single packlist");
}

function overlaps(a, b) {
  return a.start < b.end && a.end > b.start;
}

export function siteBlocks(siteId, dayKey) {
  const kind = dayKind(dayKey);
  if (!kind || !HOURLY[siteId]) return [];
  return HOURLY[siteId][kind];
}

const PACK_BY = new Map([
  ["dhl", 9 * 60],
  ["ups", 11 * 60],
  ["dpd", 13 * 60],
  ["amazon", 14 * 60],
  ["royal mail", 14 * 60 + 30],
  ["evri", 14 * 60 + 45],
]);

function deadlineFor(label) {
  return PACK_BY.get(String(label || "").trim().toLowerCase()) ?? null;
}

function isBoundary(block) {
  if (!block || block.kind === "note") return false;
  const label = String(block.label || "");
  if (block.kind === "break" || /^break$/i.test(label)) return true;
  if (/^picking$/i.test(label)) return true;
  if (/2nd picking/i.test(label)) return true;
  if (/^finish picking and packing$/i.test(label)) return true;
  if (/box filling/i.test(label)) return true;
  return false;
}

function maxEnd(blocks, label) {
  let end = 0;
  for (const block of blocks) {
    if (block.label === label && block.end > end) end = block.end;
  }
  return end;
}

function combineLabel(work, label) {
  const indexes = [];
  work.forEach((block, index) => {
    if (block.label === label) indexes.push(index);
  });
  if (indexes.length < 2) return null;
  const duration = (block) => block.end - block.start;
  const total = indexes.reduce((sum, index) => sum + duration(work[index]), 0);
  const kept = [];
  work.forEach((block, index) => {
    if (indexes.includes(index) && index !== indexes[0]) return;
    kept.push({ ...block, span: index === indexes[0] ? total : duration(block) });
  });
  let cursor = work[0].start;
  for (const block of kept) {
    block.start = cursor;
    block.end = cursor + block.span;
    cursor += block.span;
    delete block.span;
  }
  return kept;
}

function mergeWouldPassDeadline(before, after, label, finishBy) {
  const ownLimit = deadlineFor(label);
  for (const block of after) {
    if (block.label === label && ownLimit != null && block.end > ownLimit + 0.01) return true;
    const limit = deadlineFor(block.label);
    if (block.label !== label && limit != null && block.end > maxEnd(before, block.label) + 0.01 && block.end > limit + 0.01) return true;
    if (!/box filling/i.test(block.label) && block.end > finishBy + 0.01 && block.end > maxEnd(before, block.label) + 0.01) return true;
  }
  return false;
}

function mergeStretch(work, finishBy) {
  let current = work.map((block) => ({ ...block }));
  for (let guard = 0; guard < 24; guard += 1) {
    const labels = [];
    for (const block of current) {
      if (!labels.includes(block.label) && current.filter((item) => item.label === block.label).length > 1) labels.push(block.label);
    }
    if (!labels.length) break;
    let changed = false;
    for (const label of labels) {
      const proposed = combineLabel(current, label);
      if (!proposed) continue;
      if (mergeWouldPassDeadline(current, proposed, label, finishBy)) continue;
      current = proposed;
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return current;
}

function collapseAdjacent(work) {
  const out = [];
  for (const block of work) {
    const prev = out[out.length - 1];
    if (prev && prev.label === block.label && Math.abs(prev.end - block.start) < 0.05) {
      prev.end = block.end;
      continue;
    }
    out.push({ ...block });
  }
  return out;
}

export function coalesceTimeline(blocks, { finishBy = 15 * 60 } = {}) {
  const list = [...(blocks || [])].sort((a, b) => a.start - b.start || a.end - b.end);
  const notes = list.filter((block) => block.kind === "note").map((block) => ({ ...block }));
  const work = list.filter((block) => block.kind !== "note");
  const stretches = [];
  let current = [];
  const flush = () => {
    if (!current.length) return;
    stretches.push(current);
    current = [];
  };
  for (const block of work) {
    if (isBoundary(block)) {
      flush();
      stretches.push([block]);
      continue;
    }
    current.push(block);
  }
  flush();
  const merged = collapseAdjacent(stretches.flatMap((stretch) => mergeStretch(stretch, finishBy)));
  return [...merged, ...notes].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function blocksForRoles(siteId, dayKey, roleSet) {
  const kind = dayKind(dayKey);
  if (!kind || !roleSet || !roleSet.size) return [];
  const siteRows = siteBlocks(siteId, kind);
  const roleRows = ROLES[siteId]?.[kind] || [];
  const blocks = [];
  if (roleRows.length) {
    for (const row of roleRows) {
      const texts = [...new Set(["c1", "c2", "pack"].filter((key) => roleSet.has(key)).map((key) => presentActivity(row[key])).filter(Boolean))];
      if (!texts.length) continue;
      if (texts.length === 1) blocks.push(...blockLines(row.start, row.end, texts[0]));
      else blocks.push(...mergeRoleLines(texts.map((text) => blockLines(row.start, row.end, text))));
    }
    for (const row of siteRows) {
      if (roleRows.some((role) => overlaps(role, row))) continue;
      blocks.push(...blockLines(row.start, row.end, row.activity));
    }
  } else {
    for (const row of siteRows) blocks.push(...blockLines(row.start, row.end, row.activity));
  }
  blocks.sort((a, b) => a.start - b.start || a.end - b.end);
  return coalesceTimeline(blocks, { finishBy: 15 * 60 });
}

export function courierSentence() {
  return "DHL pack by 9:00, collection 10:00. UPS pack by 11:00, collection 12:00. DPD pack by 13:00, collection 14:00. Amazon pack by 14:00, collection 15:00. Royal Mail pack by 14:30, collection 15:30. Evri pack by 14:45, collection 15:45.";
}

const HALF_SECOND = 11 * 60 + 30;

export function applyHalfDay(blocks) {
  const kept = [];
  for (const block of blocks) {
    if (block.kind === "break" || /^break$/i.test(block.label)) continue;
    if (block.kind === "note") {
      if (block.end <= HALF_SECOND + 0.02) kept.push(block);
      continue;
    }
    if (block.start >= HALF_SECOND) continue;
    if (block.end <= HALF_SECOND) kept.push(block);
    else kept.push({ ...block, end: HALF_SECOND });
  }
  kept.push(
    { start: HALF_SECOND, end: 12 * 60, label: "2nd picking, DPD first", kind: "work" },
    { start: 12 * 60, end: 12 * 60 + 30, label: "Finish picking and packing", kind: "work" },
    {
      start: 12 * 60 + 30,
      end: 13 * 60,
      label: "Royal Mail manifest. Count DPD, Prime and Royal Mail. Check hold orders, then a quick tidy",
      kind: "work",
    },
  );
  kept.sort((a, b) => a.start - b.start || a.end - b.end);
  return kept;
}

export function siteTimeline(siteId, dayKey, { half = false } = {}) {
  let blocks = coalesceTimeline(
    siteBlocks(siteId, dayKey).flatMap((row) => blockLines(row.start, row.end, row.activity)),
    { finishBy: 15 * 60 },
  );
  if (half) blocks = coalesceTimeline(applyHalfDay(blocks), { finishBy: 13 * 60 });
  return blocks;
}

export function sitePlanText(siteId, dayKey, { half = false } = {}) {
  return siteTimeline(siteId, dayKey, { half }).map(lineText).join(". ");
}

export function hoursPlan() {
  const days = [["sun", "Sunday"], ["mon", "Monday"], ["mid", "Tue to Fri"]];
  const sites = [["u3", "Unit 3"], ["f2", "F2&F3"]];
  const lines = [];
  for (const [id, siteLabel] of sites) {
    for (const [kind, dayLabel] of days) {
      lines.push({ label: `${siteLabel} ${dayLabel}`, text: sitePlanText(id, kind) });
    }
  }
  return lines;
}
