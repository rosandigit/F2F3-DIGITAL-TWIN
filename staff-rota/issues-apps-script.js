// Paste this into Extensions → Apps Script on the rota spreadsheet,
// then Deploy → New deployment → Web app.
// Execute as: Me. Who has access: Anyone.
// Static site: put the web app URL into site-static/config.js as ISSUES_SCRIPT_URL.
// This server: set the same URL in the ISSUES_SCRIPT_URL environment variable.
//
// Issues tab header:
// Timestamp (Sri Lanka) | Name | Date | Site | Issue | Status
// Courier ticks tab (created on the first tick if it is missing):
// Timestamp (Sri Lanka) | Date | Site id | Site | Courier | Name | Ticked at (UK) | Status
//
// The static page posts plain JSON. A form post sends a field named payload.
// Phones read today's ticks with GET ?action=ticks&date=YYYY-MM-DD&callback=name

function doPost(e) {
  const body = readIssue(e);
  if (body.kind === "tick" || body.courier) return saveTick(body);
  const sheet = SpreadsheetApp.getActive().getSheetByName("Issues");
  sheet.appendRow([
    body.timestamp,
    body.name,
    body.date,
    body.site,
    body.issue,
    body.status || "Open",
  ]);
  return json({ ok: true });
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const payload = params.action === "ticks"
    ? { ok: true, ticks: latestTicks(String(params.date || "")) }
    : { ok: true };
  const text = JSON.stringify(payload);
  const callback = String(params.callback || "");
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + text + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return json(payload);
}

function saveTick(body) {
  ticksSheet().appendRow([
    body.timestamp || "",
    body.date || "",
    body.siteId || "",
    body.site || "",
    body.courier || "",
    body.name || "",
    body.tickedAt || "",
    body.status || "Ready",
  ]);
  return json({ ok: true });
}

function ticksSheet() {
  const book = SpreadsheetApp.getActive();
  let sheet = book.getSheetByName("Courier ticks");
  if (!sheet) {
    sheet = book.insertSheet("Courier ticks");
    sheet.appendRow(["Timestamp (Sri Lanka)", "Date", "Site id", "Site", "Courier", "Name", "Ticked at (UK)", "Status"]);
  }
  return sheet;
}

function latestTicks(date) {
  const sheet = SpreadsheetApp.getActive().getSheetByName("Courier ticks");
  if (!sheet || !date) return [];
  const rows = sheet.getDataRange().getValues();
  const latest = {};
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][1]) !== date) continue;
    var key = String(rows[i][2]) + "|" + String(rows[i][4]);
    latest[key] = {
      date: String(rows[i][1]),
      siteId: String(rows[i][2]),
      site: String(rows[i][3]),
      courier: String(rows[i][4]),
      name: String(rows[i][5]),
      tickedAt: String(rows[i][6]),
      status: String(rows[i][7] || "Ready"),
    };
  }
  return Object.keys(latest).map(function (key) { return latest[key]; });
}

function json(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function readIssue(e) {
  if (e && e.parameter && e.parameter.payload) return JSON.parse(e.parameter.payload);
  const raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error("Empty issue");
  const text = String(raw).trim();
  if (text.charAt(0) === "{") return JSON.parse(text);
  const params = {};
  text.split("&").forEach(function (pair) {
    const cut = pair.indexOf("=");
    const key = decodeURIComponent((cut < 0 ? pair : pair.slice(0, cut)).replace(/\+/g, " "));
    const value = decodeURIComponent((cut < 0 ? "" : pair.slice(cut + 1)).replace(/\+/g, " "));
    params[key] = value;
  });
  if (params.payload) return JSON.parse(params.payload);
  return JSON.parse(text);
}
