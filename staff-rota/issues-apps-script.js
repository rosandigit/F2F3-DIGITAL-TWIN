// LEDSone Staff Rota — issues receiver (Google Apps Script web app).
// Paste this into Extensions → Apps Script on the rota spreadsheet,
// then Deploy → New deployment → Web app.
// Execute as: Me. Who has access: Anyone.
// Put the web app URL (ends in /exec) into config.js as ISSUES_SCRIPT_URL.
//
// Issues tab columns (row 1 header):
// A Timestamp (UK) | B Name | C Language | D Transcript | E Audio link | F Status
// G Date | H Site | I Issue id | J Timestamp (Sri Lanka)
// Status is left blank for new issues. The routine that applies corrections
// can write its own status (for example "Done") after handling a row.
//
// Voice recordings are saved as files in the Drive folder named below
// (created on first use, owned by the account that deploys the script).
// Each file is shared "anyone with the link can view" so the link plays.
//
// Courier ticks (unchanged): POST {kind:"tick", ...}; GET ?action=ticks&date=YYYY-MM-DD&callback=name

var ISSUES_SHEET = "Issues";
var AUDIO_FOLDER = "LEDSone staff rota voice issues";
var ISSUE_HEADER = ["Timestamp (UK)", "Name", "Language", "Transcript", "Audio link", "Status", "Date", "Site", "Issue id", "Timestamp (Sri Lanka)"];
var MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function doPost(e) {
  var body = readIssue(e);
  if (body.kind === "tick" || body.courier) return saveTick(body);
  return saveVoiceIssue(body);
}

function saveVoiceIssue(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = issuesSheet();
    var id = String(body.id || "");
    if (id && findIssueRow(sheet, id)) return json({ ok: true, duplicate: true, audioUrl: "" });

    var audioUrl = "";
    var audioError = "";
    if (body.audioBase64) {
      try {
        audioUrl = saveAudio(body);
      } catch (err) {
        audioError = String(err && err.message || err);
      }
    }
    var transcript = String(body.transcript || body.issue || "").slice(0, 5000);
    var language = languageLabel(body.language);
    sheet.appendRow([
      body.timestampUk || ukStamp(new Date()),
      String(body.name || ""),
      language,
      transcript,
      audioUrl,
      "",
      String(body.date || ""),
      String(body.site || ""),
      id,
      String(body.timestamp || ""),
    ]);
    return json({ ok: true, audioUrl: audioUrl, audioError: audioError });
  } finally {
    lock.releaseLock();
  }
}

function issuesSheet() {
  var book = SpreadsheetApp.getActive();
  var sheet = book.getSheetByName(ISSUES_SHEET);
  if (!sheet) sheet = book.insertSheet(ISSUES_SHEET);
  var first = sheet.getRange(1, 1, 1, ISSUE_HEADER.length).getValues()[0];
  if (String(first[0]).trim() !== ISSUE_HEADER[0]) {
    // Old layout was: Timestamp (Sri Lanka) | Name | Date | Site | Issue | Status
    if (sheet.getLastRow() > 1 && String(first[0]).indexOf("Sri Lanka") >= 0) {
      var old = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
      sheet.clearContents();
      var moved = old.map(function (r) { return ["", r[1], "", r[4], "", r[5], r[2], r[3], "", r[0]]; });
      sheet.getRange(2, 1, moved.length, ISSUE_HEADER.length).setValues(moved);
    }
    sheet.getRange(1, 1, 1, ISSUE_HEADER.length).setValues([ISSUE_HEADER]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function findIssueRow(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var ids = sheet.getRange(2, 9, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function saveAudio(body) {
  var bytes = Utilities.base64Decode(String(body.audioBase64));
  if (bytes.length > MAX_AUDIO_BYTES) throw new Error("Recording too large");
  var mime = String(body.audioMime || "audio/webm").split(";")[0];
  var ext = String(body.audioExt || "webm").replace(/[^a-z0-9]/gi, "") || "webm";
  var stamp = String(body.timestampUk || ukStamp(new Date())).replace(/[^0-9]/g, "");
  var who = String(body.name || "staff").replace(/[^A-Za-z0-9]+/g, "_");
  var blob = Utilities.newBlob(bytes, mime, stamp + "_" + who + "_" + String(body.id || "") + "." + ext);
  var file = audioFolder().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return "https://drive.google.com/file/d/" + file.getId() + "/view";
}

function audioFolder() {
  var it = DriveApp.getFoldersByName(AUDIO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(AUDIO_FOLDER);
}

function languageLabel(code) {
  var c = String(code || "");
  if (c === "ta-IN" || c === "ta") return "Tamil";
  if (c.indexOf("en") === 0) return "English";
  return c ? c : "Typed";
}

function ukStamp(date) {
  return Utilities.formatDate(date, "Europe/London", "yyyy-MM-dd HH:mm");
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var payload = params.action === "ticks"
    ? { ok: true, ticks: latestTicks(String(params.date || "")) }
    : { ok: true, service: "LEDSone staff rota issues" };
  var text = JSON.stringify(payload);
  var callback = String(params.callback || "");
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
  var book = SpreadsheetApp.getActive();
  var sheet = book.getSheetByName("Courier ticks");
  if (!sheet) {
    sheet = book.insertSheet("Courier ticks");
    sheet.appendRow(["Timestamp (Sri Lanka)", "Date", "Site id", "Site", "Courier", "Name", "Ticked at (UK)", "Status"]);
  }
  return sheet;
}

function latestTicks(date) {
  var sheet = SpreadsheetApp.getActive().getSheetByName("Courier ticks");
  if (!sheet || !date) return [];
  var rows = sheet.getDataRange().getValues();
  var latest = {};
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
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error("Empty issue");
  var text = String(raw).trim();
  if (text.charAt(0) === "{") return JSON.parse(text);
  var params = {};
  text.split("&").forEach(function (pair) {
    var cut = pair.indexOf("=");
    var key = decodeURIComponent((cut < 0 ? pair : pair.slice(0, cut)).replace(/\+/g, " "));
    var value = decodeURIComponent((cut < 0 ? "" : pair.slice(cut + 1)).replace(/\+/g, " "));
    params[key] = value;
  });
  if (params.payload) return JSON.parse(params.payload);
  return JSON.parse(text);
}
