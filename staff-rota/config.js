// Google Sheet the page reads in the browser. Share it as Anyone with the link, Viewer.
export const SHEET_ID = "1a9DLFSRaPxNJX4zAzsWJGPXy_GbtC8Nge2qFqLJItsU";
export const DEFAULT_TAB = "Week 21.12.2026 - 27.12.2026 (DRAFT)";

// Paste the Apps Script web app URL here after you deploy issues-apps-script.js.
// Leave it empty and each phone keeps its own issues in the browser.
export const ISSUES_SCRIPT_URL = "";

// Public Google Form that receives "Report a problem" issues (Apps Script route is kept but not used).
export const ISSUES_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSfJOoZk8nKfFxjbxLOJTTzV0nUIwo-P6PgIEaX1cM9FAkJoig/formResponse";
export const ISSUES_FORM_FIELDS = {
  name: "entry.1496431468",
  date: "entry.932614672",
  site: "entry.2055546384",
  language: "entry.1007348830",
  transcript: "entry.46378603",
  issueId: "entry.453023273",
  timestampLk: "entry.1830954767",
  timestampUk: "entry.1309339946",
  source: "entry.525706179",
};
export const ISSUES_FORM_SOURCE = "staff-rota page";

// Apps Script web app that uploads issue voice recordings to Google Drive and links them in column M of the responses sheet.
// Deployed by manoranjanidigitweblanka@gmail.com ("Execute as: Me", "Who has access: Anyone").
export const ISSUES_AUDIO_URL = "https://script.google.com/macros/s/AKfycbzN4itVjPPO04uyEANSxQm9II5SunggJrSffMl4eG8QlLrU_QzF5oG04AnUrejn-kib/exec";
