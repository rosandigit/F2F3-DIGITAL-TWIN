// Paste this into Extensions → Apps Script on the rota spreadsheet,
// then Deploy → New deployment → Web app.
// Execute as: Me. Who has access: Anyone.
// Put the web app URL (ends in /exec) into config.js as ISSUES_SCRIPT_URL.
// The sheet needs a tab named Issues, with this header row:
// Timestamp (Sri Lanka) | Name | Date | Site | Issue | Status
//
// The static page posts plain JSON. A form post sends a field named payload.

function doPost(e) {
  const body = readIssue(e);
  const sheet = SpreadsheetApp.getActive().getSheetByName("Issues");
  sheet.appendRow([
    body.timestamp,
    body.name,
    body.date,
    body.site,
    body.issue,
    body.status || "Open",
  ]);
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true }))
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
