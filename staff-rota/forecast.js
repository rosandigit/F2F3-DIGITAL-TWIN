// Expected orders from the New UK Warehouse Time 2025 log.
// Average of the last 2 same weekdays, 22 Nov–15 Dec 2026.
// Holiday orders are already included on the next open day.

export const FORECAST_NOTE = "Expected (forecast): average of the last 2 same weekdays, 22 Nov–15 Dec. Holiday orders move to the next open day.";

export const FORECAST_DAYS = [
  {
    "date": "2026-12-20",
    "status": "open",
    "carryFrom": "",
    "u3ls": 242,
    "u3ot": 0,
    "f2": 458,
    "u4": 0,
    "u3lsH": 8.1,
    "u3otH": 0,
    "f2H": 11.2,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2026-12-21",
    "status": "open",
    "carryFrom": "",
    "u3ls": 234,
    "u3ot": 325,
    "f2": 398,
    "u4": 21,
    "u3lsH": 7.9,
    "u3otH": 6.5,
    "f2H": 9.7,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2026-12-22",
    "status": "open",
    "carryFrom": "",
    "u3ls": 246,
    "u3ot": 102,
    "f2": 336,
    "u4": 27,
    "u3lsH": 8.3,
    "u3otH": 2.1,
    "f2H": 8.2,
    "u4H": 0.7,
    "movesTo": ""
  },
  {
    "date": "2026-12-23",
    "status": "open",
    "carryFrom": "",
    "u3ls": 196,
    "u3ot": 112,
    "f2": 324,
    "u4": 0,
    "u3lsH": 6.6,
    "u3otH": 2.2,
    "f2H": 7.9,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2026-12-24",
    "status": "open",
    "carryFrom": "",
    "u3ls": 235,
    "u3ot": 93,
    "f2": 334,
    "u4": 19,
    "u3lsH": 7.9,
    "u3otH": 1.9,
    "f2H": 8.1,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2026-12-25",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 167,
    "u3ot": 126,
    "f2": 313,
    "u4": 14,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2026-12-29"
  },
  {
    "date": "2026-12-26",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 0,
    "u3ot": 0,
    "f2": 0,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2026-12-29"
  },
  {
    "date": "2026-12-27",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 242,
    "u3ot": 0,
    "f2": 458,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2026-12-29"
  },
  {
    "date": "2026-12-28",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 234,
    "u3ot": 325,
    "f2": 398,
    "u4": 21,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2026-12-29"
  },
  {
    "date": "2026-12-29",
    "status": "open",
    "carryFrom": "Fri 25 Dec+Sat 26 Dec+Sun 27 Dec+Mon 28 Dec",
    "u3ls": 890,
    "u3ot": 553,
    "f2": 1505,
    "u4": 62,
    "u3lsH": 30,
    "u3otH": 11.1,
    "f2H": 36.7,
    "u4H": 1.6,
    "movesTo": ""
  },
  {
    "date": "2026-12-30",
    "status": "open",
    "carryFrom": "",
    "u3ls": 196,
    "u3ot": 112,
    "f2": 324,
    "u4": 0,
    "u3lsH": 6.6,
    "u3otH": 2.2,
    "f2H": 7.9,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2026-12-31",
    "status": "open",
    "carryFrom": "",
    "u3ls": 235,
    "u3ot": 93,
    "f2": 334,
    "u4": 19,
    "u3lsH": 7.9,
    "u3otH": 1.9,
    "f2H": 8.1,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-01",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 167,
    "u3ot": 126,
    "f2": 313,
    "u4": 14,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2027-01-03"
  },
  {
    "date": "2027-01-02",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 0,
    "u3ot": 0,
    "f2": 0,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2027-01-03"
  },
  {
    "date": "2027-01-03",
    "status": "open",
    "carryFrom": "Fri 01 Jan+Sat 02 Jan",
    "u3ls": 409,
    "u3ot": 126,
    "f2": 772,
    "u4": 14,
    "u3lsH": 13.8,
    "u3otH": 2.5,
    "f2H": 18.8,
    "u4H": 0.4,
    "movesTo": ""
  },
  {
    "date": "2027-01-04",
    "status": "open",
    "carryFrom": "",
    "u3ls": 234,
    "u3ot": 325,
    "f2": 398,
    "u4": 21,
    "u3lsH": 7.9,
    "u3otH": 6.5,
    "f2H": 9.7,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-05",
    "status": "open",
    "carryFrom": "",
    "u3ls": 246,
    "u3ot": 102,
    "f2": 336,
    "u4": 27,
    "u3lsH": 8.3,
    "u3otH": 2.1,
    "f2H": 8.2,
    "u4H": 0.7,
    "movesTo": ""
  },
  {
    "date": "2027-01-06",
    "status": "open",
    "carryFrom": "",
    "u3ls": 196,
    "u3ot": 112,
    "f2": 324,
    "u4": 0,
    "u3lsH": 6.6,
    "u3otH": 2.2,
    "f2H": 7.9,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2027-01-07",
    "status": "open",
    "carryFrom": "",
    "u3ls": 235,
    "u3ot": 93,
    "f2": 334,
    "u4": 19,
    "u3lsH": 7.9,
    "u3otH": 1.9,
    "f2H": 8.1,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-08",
    "status": "open",
    "carryFrom": "",
    "u3ls": 167,
    "u3ot": 126,
    "f2": 313,
    "u4": 14,
    "u3lsH": 5.6,
    "u3otH": 2.5,
    "f2H": 7.6,
    "u4H": 0.4,
    "movesTo": ""
  },
  {
    "date": "2027-01-09",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 0,
    "u3ot": 0,
    "f2": 0,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2027-01-10"
  },
  {
    "date": "2027-01-10",
    "status": "open",
    "carryFrom": "",
    "u3ls": 242,
    "u3ot": 0,
    "f2": 458,
    "u4": 0,
    "u3lsH": 8.1,
    "u3otH": 0,
    "f2H": 11.2,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2027-01-11",
    "status": "open",
    "carryFrom": "",
    "u3ls": 234,
    "u3ot": 325,
    "f2": 398,
    "u4": 21,
    "u3lsH": 7.9,
    "u3otH": 6.5,
    "f2H": 9.7,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-12",
    "status": "open",
    "carryFrom": "",
    "u3ls": 246,
    "u3ot": 102,
    "f2": 336,
    "u4": 27,
    "u3lsH": 8.3,
    "u3otH": 2.1,
    "f2H": 8.2,
    "u4H": 0.7,
    "movesTo": ""
  },
  {
    "date": "2027-01-13",
    "status": "open",
    "carryFrom": "",
    "u3ls": 196,
    "u3ot": 112,
    "f2": 324,
    "u4": 0,
    "u3lsH": 6.6,
    "u3otH": 2.2,
    "f2H": 7.9,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2027-01-14",
    "status": "open",
    "carryFrom": "",
    "u3ls": 235,
    "u3ot": 93,
    "f2": 334,
    "u4": 19,
    "u3lsH": 7.9,
    "u3otH": 1.9,
    "f2H": 8.1,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-15",
    "status": "open",
    "carryFrom": "",
    "u3ls": 167,
    "u3ot": 126,
    "f2": 313,
    "u4": 14,
    "u3lsH": 5.6,
    "u3otH": 2.5,
    "f2H": 7.6,
    "u4H": 0.4,
    "movesTo": ""
  },
  {
    "date": "2027-01-16",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 0,
    "u3ot": 0,
    "f2": 0,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2027-01-17"
  },
  {
    "date": "2027-01-17",
    "status": "open",
    "carryFrom": "",
    "u3ls": 242,
    "u3ot": 0,
    "f2": 458,
    "u4": 0,
    "u3lsH": 8.1,
    "u3otH": 0,
    "f2H": 11.2,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2027-01-18",
    "status": "open",
    "carryFrom": "",
    "u3ls": 234,
    "u3ot": 325,
    "f2": 398,
    "u4": 21,
    "u3lsH": 7.9,
    "u3otH": 6.5,
    "f2H": 9.7,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-19",
    "status": "open",
    "carryFrom": "",
    "u3ls": 246,
    "u3ot": 102,
    "f2": 336,
    "u4": 27,
    "u3lsH": 8.3,
    "u3otH": 2.1,
    "f2H": 8.2,
    "u4H": 0.7,
    "movesTo": ""
  },
  {
    "date": "2027-01-20",
    "status": "open",
    "carryFrom": "",
    "u3ls": 196,
    "u3ot": 112,
    "f2": 324,
    "u4": 0,
    "u3lsH": 6.6,
    "u3otH": 2.2,
    "f2H": 7.9,
    "u4H": 0,
    "movesTo": ""
  },
  {
    "date": "2027-01-21",
    "status": "open",
    "carryFrom": "",
    "u3ls": 235,
    "u3ot": 93,
    "f2": 334,
    "u4": 19,
    "u3lsH": 7.9,
    "u3otH": 1.9,
    "f2H": 8.1,
    "u4H": 0.5,
    "movesTo": ""
  },
  {
    "date": "2027-01-22",
    "status": "open",
    "carryFrom": "",
    "u3ls": 167,
    "u3ot": 126,
    "f2": 313,
    "u4": 14,
    "u3lsH": 5.6,
    "u3otH": 2.5,
    "f2H": 7.6,
    "u4H": 0.4,
    "movesTo": ""
  },
  {
    "date": "2027-01-23",
    "status": "closed",
    "carryFrom": "",
    "u3ls": 0,
    "u3ot": 0,
    "f2": 0,
    "u4": 0,
    "u3lsH": 0,
    "u3otH": 0,
    "f2H": 0,
    "u4H": 0,
    "movesTo": "2027-01-24"
  },
  {
    "date": "2027-01-24",
    "status": "open",
    "carryFrom": "",
    "u3ls": 242,
    "u3ot": 0,
    "f2": 458,
    "u4": 0,
    "u3lsH": 8.1,
    "u3otH": 0,
    "f2H": 11.2,
    "u4H": 0,
    "movesTo": ""
  }
];

const BY_DATE = new Map(FORECAST_DAYS.map((day) => [day.date, day]));
const SITE_LABEL = { u3: "Unit 3", f2: "F2&F3", u4: "Unit 4" };

export function forecastDay(iso) {
  return BY_DATE.get(iso) || null;
}

export function roundOrders(value) {
  return Math.round(Number(value) || 0);
}

export function roundMinutes(hours) {
  const minutes = Math.round((Number(hours) || 0) * 60);
  return Math.round(minutes / 5) * 5;
}

export function formatStaffTime(hours) {
  const minutes = Math.max(0, roundMinutes(hours));
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (whole && rest) return `${whole} h ${rest} min`;
  if (whole) return `${whole} h`;
  return `${rest} min`;
}

export function formatOrders(value) {
  return `~${roundOrders(value).toLocaleString("en-GB")}`;
}

export function shortForecastDate(iso) {
  const [year, month, day] = String(iso || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  const week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getUTCDay()];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${week} ${day} ${months[month - 1]}`;
}

export function pickpackWindowHours(siteId, dayKey, iso) {
  const half = iso === "2026-12-24" || iso === "2026-12-31";
  const finish = half ? 13 : 15;
  const afternoonStart = siteId === "f2" && ["tue", "wed", "thu", "fri"].includes(dayKey);
  const start = siteId === "u4" || afternoonStart ? 8 : 7;
  return finish - start - (half ? 0 : 0.5);
}

function siteLoad(day, siteId) {
  if (siteId === "u3") {
    const lamp = roundOrders(day.u3ls);
    const others = roundOrders(day.u3ot);
    return { orders: lamp + others, parts: [["Lamp shade", lamp], ["Others", others]], hours: day.u3lsH + day.u3otH };
  }
  if (siteId === "f2") return { orders: roundOrders(day.f2), parts: [], hours: day.f2H };
  return { orders: roundOrders(day.u4), parts: [], hours: day.u4H };
}

export function siteVisible(day, siteId) {
  if (!day) return false;
  if (siteId !== "u4") return true;
  return siteLoad(day, "u4").orders > 0;
}

function carrySentence(text) {
  const parts = String(text || "").split("+").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return `Includes orders from ${parts[0]}.`;
  return `Includes orders from ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

function finishLabel(iso) {
  return iso === "2026-12-24" || iso === "2026-12-31" ? "13:00" : "15:00";
}

export function expectModel({ iso, siteId, dayKey = "", people = 0 }) {
  const day = forecastDay(iso);
  if (!day || !siteVisible(day, siteId)) return null;
  const label = SITE_LABEL[siteId] || siteId;
  if (day.status !== "open") {
    const when = day.movesTo ? shortForecastDate(day.movesTo) : "";
    return {
      iso, siteId, label, closed: true,
      closedText: when ? `Closed – orders move to ${when}` : "Closed",
    };
  }
  const load = siteLoad(day, siteId);
  const windowHours = pickpackWindowHours(siteId, dayKey, iso);
  const capacity = Math.max(0, people) * windowHours;
  const extra = load.hours - capacity;
  const shortfall = roundMinutes(extra);
  const fits = people > 0 && shortfall <= 0;
  return {
    iso,
    siteId,
    label,
    closed: false,
    orders: load.orders,
    parts: load.parts,
    hoursText: formatStaffTime(load.hours),
    eachText: people > 0 ? formatStaffTime(load.hours / people) : "",
    people,
    fits,
    finish: finishLabel(iso),
    extraText: formatStaffTime(Math.max(0, extra)),
    carry: carrySentence(day.carryFrom),
  };
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

export function expectCardHtml({ iso, siteId, dayKey = "", people = 0, compact = false, actualsToday = "" }) {
  const model = expectModel({ iso, siteId, dayKey, people });
  if (!model) return "";
  const dayText = shortForecastDate(iso);
  const label = compact ? dayText : "Expected " + dayText;
  const cls = "expect-mini" + (compact ? " week-mini" : " day-mini");
  const attrs = ' data-expect="' + esc(siteId) + '" data-date="' + esc(iso) + '"';
  if (model.closed) {
    return '<details class="' + cls + ' closed"' + attrs + '>'
      + '<summary class="expect-mini-sum"><span class="expect-mini-day">' + esc(label) + '</span>'
      + '<span class="expect-mini-num">–</span><span class="expect-pill closed">Closed</span></summary>'
      + '<div class="expect-mini-detail"><p class="expect-kicker">Expected (forecast)</p>'
      + '<p><strong>' + esc(model.label) + " · " + esc(dayText) + '</strong></p>'
      + '<p class="expect-closed">' + esc(model.closedText) + "</p></div></details>";
  }
  const parts = model.parts.length
    ? '<p class="expect-parts">' + model.parts.map(([name, count]) => esc(name) + " " + esc(formatOrders(count))).join(" · ") + "</p>"
    : "";
  const role = siteId === "u4" ? "Unit 4 picking" : "Computer 1, Computer 2 and Packing";
  const who = model.people
    ? "<p>" + esc(model.people + " " + (model.people === 1 ? "person" : "people") + " on " + role) + " · about " + esc(model.eachText) + " each</p>"
    : "<p>No one on " + esc(role) + " this day</p>";
  const flag = model.fits
    ? '<p class="expect-ok">Fits before ' + esc(model.finish) + "</p>"
    : '<p class="expect-bad">Needs more help · ' + esc(model.extraText) + " more staff time</p>";
  const carry = model.carry ? '<p class="expect-carry">' + esc(model.carry) + "</p>" : "";
  const act = actualsToday ? actualHtml({ iso, siteId, todayIso: actualsToday }) : "";
  let actualShort = "";
  if (act) {
    const rec = ACTUALS && ACTUALS.days ? ACTUALS.days[iso] : null;
    if (iso > actualsToday) actualShort = "Not started yet";
    else if (rec && siteId === "u3" && (rec.u3ls != null || rec.u3ot != null)) {
      const ls = rec.u3ls, ot = rec.u3ot;
      const total = ls != null && ot != null ? actualNumber(ls + ot) : ls != null ? actualNumber(ls) + " + Others" : "–";
      actualShort = total + (iso === actualsToday ? " done so far" : " done");
    } else if (rec && siteId === "f2" && rec.f2 != null) {
      actualShort = actualNumber(rec.f2) + (iso === actualsToday ? " done so far" : " done");
    } else {
      actualShort = iso === actualsToday || siteId === "f2" && rec ? "Not logged yet" : "Not logged";
    }
  }
  const week = '<p><strong>' + esc(model.label) + " · " + esc(dayText) + "</strong></p>";
  return '<details class="' + cls + '"' + attrs + '>'
    + '<summary class="expect-mini-sum"><span class="expect-mini-day">' + esc(label) + '</span>'
    + '<span class="expect-mini-num">' + esc(formatOrders(model.orders))
    + (actualShort ? '<span class="expect-mini-actual"> / ' + esc(actualShort) + "</span>" : "")
    + '</span><span class="expect-pill ' + (model.fits ? "fits" : "over") + '">' + (model.fits ? "Fits" : "Over") + "</span></summary>"
    + '<div class="expect-mini-detail"><p class="expect-kicker">Expected (forecast)</p>' + week
    + (act ? '<div class="expect-compare"><div class="expect-col"><h4>Expected orders</h4><p class="expect-orders">' + esc(formatOrders(model.orders)) + "</p>" + parts + "</div>" + act + "</div>"
      : '<h4>Expected orders</h4><p class="expect-orders">' + esc(formatOrders(model.orders)) + "</p>" + parts)
    + carry
    + "<p>Pick + pack time needed: " + esc(model.hoursText) + " staff time</p>" + who + flag
    + "</div></details>";
}

// Actual orders logged in the "New UK Warehouse Time 2025" Order count tab.
// Written by the refresh script into actuals.json (no credentials in the page).
let ACTUALS = null;

export function setActuals(data) {
  ACTUALS = data && data.days ? data : null;
}

function actualNumber(value) {
  return Number(value).toLocaleString("en-GB");
}

export function actualHtml({ iso, siteId, todayIso }) {
  if (!iso || !todayIso) return "";
  if (siteId !== "u3" && siteId !== "f2") return "";
  const isToday = iso === todayIso;
  if (iso > todayIso) {
    // Future working day (e.g. next week): same compare block, actuals fill in once the refresh adds the date.
    const pending = siteId === "u3" ? `<p class="actual-parts">Lamp shade – · Others –</p>` : "";
    return `<div class="actual-block pending" data-actual="${esc(siteId)}" data-date="${esc(iso)}">
    <p class="actual-kicker">Actual orders</p>
    <p class="actual-missing">Not started yet</p>
    ${pending}
  </div>`;
  }
  const title = isToday ? "Actual orders (so far)" : "Actual orders";
  const updated = isToday && ACTUALS?.updatedUk
    ? `<p class="actual-updated">Last updated ${esc(ACTUALS.updatedUk)}</p>`
    : "";
  const rec = ACTUALS?.days?.[iso];
  let body;
  if (!rec) {
    body = `<p class="actual-missing">${isToday ? "Not logged yet" : "Not logged"}</p>`;
  } else if (siteId === "u3") {
    const ls = rec.u3ls;
    const ot = rec.u3ot;
    const total = ls != null && ot != null ? actualNumber(ls + ot) : ls != null ? `${actualNumber(ls)} + Others` : "–";
    const part = (name, v) => (v == null ? `${name} not logged yet` : `${name} ${actualNumber(v)}`);
    body = `<p class="actual-orders">${esc(total)}</p>
    <p class="actual-parts">${esc(part("Lamp shade", ls))} · ${esc(part("Others", ot))}</p>`;
  } else {
    body = rec.f2 == null
      ? `<p class="actual-missing">Not logged yet</p>`
      : `<p class="actual-orders">${esc(actualNumber(rec.f2))}</p>`;
  }
  return `<div class="actual-block" data-actual="${esc(siteId)}" data-date="${esc(iso)}">
    <p class="actual-kicker">${esc(title)}</p>
    ${body}
    ${updated}
  </div>`;
}

export function shareHtml({ iso, siteId, siteLabel = "", people = 0 }) {
  const model = expectModel({ iso, siteId, people });
  if (!model || model.closed || !people) return "";
  const label = siteLabel || model.label;
  const share = roundOrders(model.orders / people);
  return `<p class="expect-share">Expected (forecast). Today: ${esc(formatOrders(model.orders))} orders at ${esc(label)}; your share ${esc(formatOrders(share))} orders, ~${esc(model.eachText)} pick+pack</p>`;
}

// Unit 3 Others and Unit 3 FBA order forecasts.
// Others: "O -November 2026" and "O -December 2026" day totals. FBA: "U3 FBA.Vendor 2026" order counts.
// Others: average of the last 2 same weekdays up to 16 Dec. FBA: average of the same weekday
// over the last 4 weeks of recent 2026 data (23 Nov - 17 Dec), with no holiday backlog (decision 18 Dec).
// Holiday orders move to the next open day, as for the site forecasts.
export const TASK_FORECAST = {
  "2026-12-21": { others: 325, fba: 57 },
  "2026-12-22": { others: 102.5, fba: 67 },
  "2026-12-23": { others: 105, fba: 60 },
  "2026-12-24": { others: 93, fba: 50 },
  "2026-12-29": { others: 553, fba: 67, carry: "Others includes orders from Fri 25 Dec, Sat 26 Dec, Sun 27 Dec and Mon 28 Dec." },
  "2026-12-30": { others: 105, fba: 60 },
  "2026-12-31": { others: 93, fba: 50 },
  "2027-01-03": { others: 125.5, fba: 0, carry: "Others includes orders from Fri 1 Jan and Sat 2 Jan." },
  "2027-01-04": { others: 325, fba: 57 },
  "2027-01-05": { others: 102.5, fba: 67 },
  "2027-01-06": { others: 105, fba: 60 },
  "2027-01-07": { others: 93, fba: 50 },
  "2027-01-08": { others: 125.5, fba: 82.5 },
  "2027-01-10": { others: 0, fba: 0 },
  "2027-01-11": { others: 325, fba: 57 },
  "2027-01-12": { others: 102.5, fba: 67 },
  "2027-01-13": { others: 105, fba: 60 },
  "2027-01-14": { others: 93, fba: 50 },
  "2027-01-15": { others: 125.5, fba: 82.5 },
  "2027-01-17": { others: 0, fba: 0 },
  "2027-01-18": { others: 325, fba: 57 },
  "2027-01-19": { others: 102.5, fba: 67 },
  "2027-01-20": { others: 105, fba: 60 },
  "2027-01-21": { others: 93, fba: 50 },
  "2027-01-22": { others: 125.5, fba: 82.5 },
  "2027-01-24": { others: 0, fba: 0 },
};

const TASK_FORECAST_CLOSED = {
  "2026-12-25": "Tue 29 Dec", "2026-12-26": "Tue 29 Dec", "2026-12-27": "Tue 29 Dec", "2026-12-28": "Tue 29 Dec",
  "2027-01-01": "Sun 3 Jan", "2027-01-02": "Sun 3 Jan",
  "2027-01-09": "Sun 10 Jan",
  "2027-01-16": "Sun 17 Jan",
  "2027-01-23": "Sun 24 Jan",
};

// siteId "u3": Others + Unit 3 FBA. siteId "f2": F2&F3 FBA (no FBA log found, so no number).
function taskForecastFullHtml(iso, siteId) {
  if (siteId !== "u3" && siteId !== "f2") return "";
  const closed = TASK_FORECAST_CLOSED[iso];
  const day = TASK_FORECAST[iso];
  const sundayNoFba = Boolean(iso && iso >= "2027-01-03" && new Date(iso + "T00:00:00Z").getUTCDay() === 0);
  if (sundayNoFba) {
    if (siteId === "f2" || !day) return "";
    const carry = day.carry ? '<p class="expect-carry">' + esc(day.carry) + "</p>" : "";
    return '<article class="expect-card task-forecast" data-task-forecast="u3" data-date="' + esc(iso) + '">'
      + '<p class="expect-kicker">Expected (forecast)</p>'
      + "<h4>Unit 3 Others</h4>"
      + '<p class="expect-parts">Others ' + esc(formatOrders(day.others)) + " orders</p>"
      + carry + "</article>";
  }
  if (!closed && !day) return "";
  if (siteId === "f2") {
    return `<article class="expect-card task-forecast" data-task-forecast="f2" data-date="${esc(iso)}">
      <p class="expect-kicker">Expected (forecast)</p>
      <h4>F2&amp;F3 FBA</h4>
      <p class="expect-closed">No FBA order log for F2&amp;F3</p>
    </article>`;
  }
  if (closed) {
    return `<article class="expect-card closed task-forecast" data-task-forecast="u3" data-date="${esc(iso)}">
      <p class="expect-kicker">Expected (forecast)</p>
      <h4>Unit 3 Others and FBA</h4>
      <p class="expect-closed">Closed – orders move to ${esc(closed)}</p>
    </article>`;
  }
  const carry = day.carry ? `<p class="expect-carry">${esc(day.carry)}</p>` : "";
  return `<article class="expect-card task-forecast" data-task-forecast="u3" data-date="${esc(iso)}">
    <p class="expect-kicker">Expected (forecast)</p>
    <h4>Unit 3 Others and FBA</h4>
    <p class="expect-parts">Others ${esc(formatOrders(day.others))} orders · FBA ${esc(formatOrders(day.fba))} orders</p>
    ${carry}
  </article>`;
}

export function taskForecastHtml(iso, siteId) {
  const full = taskForecastFullHtml(iso, siteId);
  if (!full) return "";
  const title = full.match(/<h4>([\s\S]*?)<\/h4>/);
  const parts = full.match(/<p class="expect-parts">([\s\S]*?)<\/p>/);
  const closed = full.match(/<p class="expect-closed">([\s\S]*?)<\/p>/);
  const inner = full.replace(/^<article[^>]*>/, "").replace(/<\/article>\s*$/, "");
  const short = parts ? parts[1].replace(/ orders/g, "") : closed ? (full.includes('task-forecast"') && full.includes("No FBA order log") ? "No order log" : "Closed") : "";
  return '<details class="expect-mini day-mini task-mini" data-task-forecast="' + esc(siteId) + '" data-date="' + esc(iso) + '">'
    + '<summary class="expect-mini-sum"><span class="expect-mini-day">' + (title ? title[1] : "") + '</span>'
    + '<span class="expect-mini-task">' + short + "</span></summary>"
    + '<div class="expect-mini-detail">' + inner + "</div></details>";
}

if (typeof document !== "undefined") {
  const place = (card) => {
    const panel = card.querySelector(".expect-mini-detail");
    if (!panel) return;
    panel.style.left = "";
    panel.style.right = "";
    const rect = panel.getBoundingClientRect();
    if (!rect.width) return;
    let shift = 0;
    if (rect.right > window.innerWidth - 8) shift = window.innerWidth - 8 - rect.right;
    if (rect.left + shift < 8) shift = 8 - rect.left;
    if (shift) {
      panel.style.left = shift - 1 + "px";
      panel.style.right = "auto";
    }
  };
  document.addEventListener("toggle", (event) => {
    const card = event.target;
    if (!card || !card.matches || !card.matches("details.expect-mini") || !card.open) return;
    for (const other of document.querySelectorAll("details.expect-mini[open]")) {
      if (other !== card) other.open = false;
    }
    place(card);
  }, true);
  let hoverTimer = null;
  let hovered = null;
  const closeHover = () => {
    if (hovered) {
      if (hovered.dataset.hoverOpen) hovered.open = false;
      delete hovered.dataset.hoverOpen;
    }
    hovered = null;
  };
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return;
    const card = event.target.closest && event.target.closest("details.expect-mini");
    if (!card || card.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer);
    if (hovered && hovered !== card) closeHover();
    hoverTimer = setTimeout(() => {
      if (!card.isConnected || !card.matches(":hover")) return;
      if (!card.open && !document.querySelector("details.expect-mini[open]")) {
        card.dataset.hoverOpen = "1";
        hovered = card;
        card.open = true;
      }
    }, 180);
  });
  document.addEventListener("pointerout", (event) => {
    if (event.pointerType !== "mouse") return;
    const card = event.target.closest && event.target.closest("details.expect-mini");
    if (!card || card.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(closeHover, 180);
  });
  document.addEventListener("click", (event) => {
    const summary = event.target.closest && event.target.closest("details.expect-mini > summary");
    if (!summary) return;
    const card = summary.parentElement;
    if (card.dataset.hoverOpen) {
      event.preventDefault();
      delete card.dataset.hoverOpen;
      hovered = null;
    }
  });
  document.addEventListener("click", (event) => {
    for (const card of document.querySelectorAll("details.expect-mini[open]")) {
      if (!card.contains(event.target)) card.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    clearTimeout(hoverTimer);
    for (const card of document.querySelectorAll("details.expect-mini[open]")) {
      const focus = card.contains(document.activeElement);
      card.open = false;
      delete card.dataset.hoverOpen;
      if (focus) card.querySelector("summary").focus();
    }
    hovered = null;
  });
}
