// Voice issues: microphone recording (saved as audio) plus helpers for local audio storage.
// Speech-to-text uses the browser's SpeechRecognition; this module only records the sound.

export const MAX_RECORD_MS = 90000;

export function recordingSupported() {
  return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

function pickMime() {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
  return options.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

let active = null;
let startToken = 0;

export async function startRecording() {
  if (!recordingSupported()) return false;
  const token = ++startToken;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  if (token !== startToken) {
    // Retake or Stop happened while the microphone was opening: drop this stream.
    stream.getTracks().forEach((track) => track.stop());
    return false;
  }
  if (active) await stopRecording();
  const mime = pickMime();
  const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 }) : new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
  const session = { recorder, stream, chunks, timer: 0, stopped: null };
  session.stopped = new Promise((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      clearTimeout(session.timer);
      const type = recorder.mimeType || mime || "audio/webm";
      resolve(chunks.length ? new Blob(chunks, { type }) : null);
    };
  });
  recorder.start(1000);
  session.timer = setTimeout(() => { stopRecording().catch(() => {}); }, MAX_RECORD_MS);
  active = session;
  return true;
}

export function isRecording() {
  return Boolean(active && active.recorder.state !== "inactive");
}

export async function stopRecording() {
  startToken += 1; // cancel a startRecording() that is still waiting for the microphone
  const session = active;
  if (!session) return null;
  active = null;
  if (session.recorder.state !== "inactive") {
    try { session.recorder.stop(); } catch { /* already stopped */ }
  }
  return session.stopped;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function extFor(mime) {
  const type = String(mime || "");
  if (type.includes("mp4") || type.includes("m4a") || type.includes("aac")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("wav")) return "wav";
  return "webm";
}

// IndexedDB store for recordings kept on this phone.
const DB = "ledsone-rota-voice";
const STORE = "audio";

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error("no indexedDB")); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putAudio(id, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAudio(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteAudio(id) {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}
