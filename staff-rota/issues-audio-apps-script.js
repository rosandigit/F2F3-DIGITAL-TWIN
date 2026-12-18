// LEDSone Staff Rota — voice issue recording receiver (Google Apps Script web app).
// Deploy as manoranjanidigitweblanka@gmail.com:
//   1. Open "LEDSone staff issue responses" (1cHssyXSbcrjrNeSMPI_roTJNpqK8LfkslAF-XNY2r5U)
//      or script.google.com -> New project.
//   2. Paste this file, save, and run setupFolder() once to approve Drive + Sheets permissions
//      and create/share the recordings folder.
//   3. Deploy -> New deployment -> Web app:
//        Execute as: Me (manoranjanidigitweblanka@gmail.com)
//        Who has access: Anyone
//   4. Copy the /exec URL into staff-rota/config.js as ISSUES_AUDIO_URL.

var RESPONSES_SHEET_ID = "1cHssyXSbcrjrNeSMPI_roTJNpqK8LfkslAF-XNY2r5U";
var RESPONSES_TAB = "Form Responses 1";
var AUDIO_FOLDER_NAME = "LEDSone staff issue recordings";
var SHARE_EDITOR_EMAIL = "akalikadigit@gmail.com";
var ISSUE_ID_COL = 7;   // Column G: Issue id
var RECORDING_COL = 13; // Column M: Recording
var MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function setupFolder() {
  var folder = getOrCreateAudioFolder();
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  Logger.log("Folder URL: " + folder.getUrl() + " | Folder ID: " + folder.getId());
  return { folderId: folder.getId(), folderUrl: folder.getUrl() };
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var payload;
  if (params.action === "backfill") {
    payload = { ok: true, linked: backfillRecordingLinks() };
  } else if (params.action === "taskTicks") {
    payload = { ok: true, ticks: latestTaskTicks(String(params.name || "")) };
  } else {
    payload = { ok: true, service: "LEDSone staff issue recordings" };
  }
  var callback = String(params.callback || "");
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + JSON.stringify(payload) + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return json(payload);
}

// ---- Task ticks ("Done" in My tasks) ----
// Tab "Task ticks" in the responses sheet. One row per tick or untick; the latest row per
// Name + Date + Site + Task is the current state. Rows are never deleted by the script.
var TASK_TICKS_TAB = "Task ticks";
var TASK_TICKS_HEADER = ["Timestamp (Sri Lanka)", "Name", "Date", "Week", "Site", "Task", "Status", "Ticked at (UK)", "Note"];

function taskTicksSheet() {
  var book = SpreadsheetApp.openById(RESPONSES_SHEET_ID);
  var sheet = book.getSheetByName(TASK_TICKS_TAB);
  if (!sheet) {
    sheet = book.insertSheet(TASK_TICKS_TAB);
    sheet.appendRow(TASK_TICKS_HEADER);
    sheet.getRange(1, 1, 1, TASK_TICKS_HEADER.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function saveTaskTick(body) {
  var name = String(body.name || "").trim();
  var date = String(body.date || "").trim();
  var task = String(body.task || "").trim();
  if (!name || !date || !task) throw new Error("Missing tick fields");
  var now = new Date();
  taskTicksSheet().appendRow([
    asText(body.tickedAtLk || Utilities.formatDate(now, "Asia/Colombo", "yyyy-MM-dd HH:mm")),
    name,
    asText(date),
    String(body.week || "").trim(),
    String(body.site || "").trim(),
    task,
    body.done === false || body.done === "false" ? "Unticked" : "Done",
    asText(body.tickedAtUk || Utilities.formatDate(now, "Europe/London", "yyyy-MM-dd HH:mm")),
    String(body.test || "").trim() === "TEST" ? "TEST" : "",
  ]);
  return json({ ok: true });
}

// Store date/time text with a leading apostrophe so Sheets keeps it as plain text.
function asText(value) {
  var text = String(value || "").trim().replace(/^'+/, "");
  return text ? "'" + text : "";
}

function cellText(value, format) {
  if (Object.prototype.toString.call(value) === "[object Date]") {
    // Date cells are midnight in the spreadsheet time zone (Asia/Colombo); formatting in London shows the day before.
    return Utilities.formatDate(value, SpreadsheetApp.openById(RESPONSES_SHEET_ID).getSpreadsheetTimeZone(), format);
  }
  return String(value == null ? "" : value).trim();
}

function latestTaskTicks(name) {
  var sheet = SpreadsheetApp.openById(RESPONSES_SHEET_ID).getSheetByName(TASK_TICKS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, TASK_TICKS_HEADER.length).getValues();
  var latest = {};
  for (var i = 0; i < rows.length; i++) {
    var rowName = String(rows[i][1] || "").trim();
    if (!rowName) continue;
    if (name && rowName !== name) continue;
    var item = {
      name: rowName,
      date: cellText(rows[i][2], "yyyy-MM-dd"),
      week: String(rows[i][3] || "").trim(),
      site: String(rows[i][4] || "").trim(),
      task: String(rows[i][5] || "").trim(),
      status: String(rows[i][6] || "Done").trim() || "Done",
      tickedAtLk: cellText(rows[i][0], "yyyy-MM-dd HH:mm"),
      tickedAtUk: cellText(rows[i][7], "yyyy-MM-dd HH:mm"),
    };
    latest[[item.name, item.date, item.site, item.task].join("|")] = item;
  }
  return Object.keys(latest).map(function (key) { return latest[key]; });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var body = parseBody(e);
    if (body.action === "taskTick") return saveTaskTick(body);
    var issueId = sanitizeId(body.issueId || body.id || "");
    if (!issueId) throw new Error("Missing issueId");
    if (!body.audioBase64) throw new Error("Missing audioBase64");

    var folder = getOrCreateAudioFolder();
    var ext = sanitizeExt(body.audioExt || extFromMime(body.audioMime));
    var fileName = issueId + "." + ext;
    var file = findFileInFolder(folder, fileName);
    if (!file) {
      var bytes = Utilities.base64Decode(String(body.audioBase64));
      if (!bytes.length) throw new Error("Empty audio");
      if (bytes.length > MAX_AUDIO_BYTES) throw new Error("Recording too large");
      var mime = String(body.audioMime || mimeFromExt(ext)).split(";")[0].trim() || "audio/webm";
      var blob = Utilities.newBlob(bytes, mime, fileName);
      file = folder.createFile(blob);
    }
    var fileUrl = "https://drive.google.com/file/d/" + file.getId() + "/view";
    var row = linkRecordingToSheet(issueId, fileUrl);
    return json({ ok: true, issueId: issueId, fileId: file.getId(), fileUrl: fileUrl, row: row });
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateAudioFolder() {
  var it = DriveApp.getFoldersByName(AUDIO_FOLDER_NAME);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(AUDIO_FOLDER_NAME);
  var editors = folder.getEditors();
  var shared = false;
  for (var i = 0; i < editors.length; i++) {
    if (String(editors[i].getEmail()).toLowerCase() === SHARE_EDITOR_EMAIL.toLowerCase()) {
      shared = true;
      break;
    }
  }
  if (!shared) {
    try { folder.addEditor(SHARE_EDITOR_EMAIL); } catch (err) { /* already has access */ }
  }
  return folder;
}

function findFileInFolder(folder, fileName) {
  var it = folder.getFilesByName(fileName);
  return it.hasNext() ? it.next() : null;
}

function responsesSheet() {
  var book = SpreadsheetApp.openById(RESPONSES_SHEET_ID);
  var sheet = book.getSheetByName(RESPONSES_TAB) || book.getSheets()[0];
  return sheet;
}

function ensureRecordingHeader(sheet) {
  var val = String(sheet.getRange(1, RECORDING_COL).getValue() || "").trim();
  if (!val) sheet.getRange(1, RECORDING_COL).setValue("Recording").setFontWeight("bold");
}

function findIssueRow(sheet, issueId) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var ids = sheet.getRange(2, ISSUE_ID_COL, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || "").trim() === issueId) return i + 2;
  }
  return 0;
}

function linkRecordingToSheet(issueId, fileUrl) {
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  // Wait briefly if the Google Form response row is still landing.
  for (var attempt = 0; attempt < 6; attempt++) {
    var row = findIssueRow(sheet, issueId);
    if (row > 0) {
      sheet.getRange(row, RECORDING_COL).setValue(fileUrl);
      return row;
    }
    if (attempt < 5) Utilities.sleep(1500);
  }
  return 0;
}

function backfillRecordingLinks() {
  var folder = getOrCreateAudioFolder();
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  var linked = 0;
  var it = folder.getFiles();
  while (it.hasNext()) {
    var file = it.next();
    var name = file.getName();
    var dot = name.lastIndexOf(".");
    var issueId = dot > 0 ? name.slice(0, dot) : name;
    var row = findIssueRow(sheet, issueId);
    if (row > 0 && !String(sheet.getRange(row, RECORDING_COL).getValue() || "").trim()) {
      sheet.getRange(row, RECORDING_COL).setValue("https://drive.google.com/file/d/" + file.getId() + "/view");
      linked++;
    }
  }
  return linked;
}

function parseBody(e) {
  if (e && e.parameter && e.parameter.payload) return JSON.parse(e.parameter.payload);
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error("Empty body");
  return JSON.parse(String(raw).trim());
}

function sanitizeId(id) {
  return String(id || "").trim().replace(/[^A-Za-z0-9._-]/g, "");
}

function sanitizeExt(ext) {
  var clean = String(ext || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean === "mp4" || clean === "m4a" || clean === "aac") return "m4a";
  if (clean === "ogg" || clean === "wav" || clean === "mp3" || clean === "webm") return clean;
  return "webm";
}

function extFromMime(mime) {
  var m = String(mime || "").toLowerCase();
  if (m.indexOf("mp4") >= 0 || m.indexOf("m4a") >= 0 || m.indexOf("aac") >= 0) return "m4a";
  if (m.indexOf("ogg") >= 0) return "ogg";
  if (m.indexOf("wav") >= 0) return "wav";
  return "webm";
}

function mimeFromExt(ext) {
  if (ext === "m4a") return "audio/mp4";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "wav") return "audio/wav";
  return "audio/webm";
}

function json(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
