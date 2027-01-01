const fs = require('fs');
const path = require('path');
const os = require('os');
const { v4: uuidv4 } = require('uuid');

const DEFAULT_FIREBASE_DB_URL = 'https://ward-qr-default-rtdb.asia-southeast1.firebasedatabase.app';
const PERMANENT_PUBLIC_URL = 'https://ward-qr.web.app';
const RETENTION_MS = 24 * 60 * 60 * 1000; // Keep in Firebase for 24 hours so any staff PC that boots later still syncs, then auto-delete!

const PC_ID = `${os.hostname()}-${process.pid}`;
const SEEN_FILE = path.join(__dirname, '..', 'data', 'firebase-seen.json');
let pollTimer = null;
let isPolling = false;
const seenIds = new Set();

function loadSeenIds() {
  try {
    if (fs.existsSync(SEEN_FILE)) {
      const arr = JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8'));
      if (Array.isArray(arr)) arr.forEach((id) => seenIds.add(id));
    }
  } catch {}
}

function markSeenId(fbId) {
  seenIds.add(fbId);
  try {
    fs.mkdirSync(path.dirname(SEEN_FILE), { recursive: true });
    const recent = Array.from(seenIds).slice(-500);
    fs.writeFileSync(SEEN_FILE, JSON.stringify(recent, null, 2), 'utf8');
  } catch {}
}

loadSeenIds();

const syncState = {
  enabled: true,
  connected: false,
  dbUrl: DEFAULT_FIREBASE_DB_URL,
  permanentUrl: PERMANENT_PUBLIC_URL,
  pcName: os.hostname(),
  syncedCount: 0,
  lastSyncAt: null,
  lastError: null
};

function getFirebaseSyncStatus() {
  return { ...syncState };
}

function saveDataUrlToUploads(dataUrl, uploadsDir, prefix = 'fb') {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime.includes('png') ? '.png' : mime.includes('pdf') ? '.pdf' : '.jpg';
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) return null;
  const filename = `${Date.now()}-${prefix}-${uuidv4().slice(0, 8)}${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  fs.writeFileSync(fullPath, buf);
  return fullPath;
}

async function fbFetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    signal: AbortSignal.timeout(opts.timeoutMs || 12000)
  });
  if (!res.ok) {
    throw new Error(`Firebase HTTP ${res.status}`);
  }
  const txt = await res.text();
  if (!txt || txt === 'null') return null;
  return JSON.parse(txt);
}

async function processFirebaseQueueOnce({ dbUrl, uploadsDir, onSubmissionReceived, onStatusChange }) {
  if (isPolling) return;
  isPolling = true;
  const base = String(dbUrl || DEFAULT_FIREBASE_DB_URL).replace(/\/+$/, '');
  syncState.dbUrl = base;

  try {
    // Lightweight shallow check (~20 bytes when empty)
    const keysObj = await fbFetchJson(`${base}/queue.json?shallow=true`);
    if (!syncState.connected) {
      syncState.connected = true;
      syncState.lastError = null;
      if (onStatusChange) onStatusChange(getFirebaseSyncStatus());
    }

    if (!keysObj || typeof keysObj !== 'object') return;
    const keys = Object.keys(keysObj);
    if (keys.length === 0) return;

    for (const fbId of keys) {
      try {
        const item = await fbFetchJson(`${base}/queue/${encodeURIComponent(fbId)}.json`);
        if (!item || typeof item !== 'object') continue;

        // Auto-delete from Firebase once older than 24 hours (only after at least one PC has pulled it)
        const baseTs = Number(item.firstPulledAt) || (item.createdAt ? Date.parse(item.createdAt) : 0);
        if (item.firstPulledAt && baseTs && (Date.now() - baseTs) >= RETENTION_MS) {
          await fetch(`${base}/queue/${encodeURIComponent(fbId)}.json`, {
            method: 'DELETE',
            signal: AbortSignal.timeout(10000)
          }).catch(() => {});
          continue;
        }

        // Skip if THIS PC already downloaded this submission
        if (seenIds.has(fbId)) continue;

        // Mark seen immediately on this PC so it can never be duplicated locally
        markSeenId(fbId);

        // Save compressed photos locally to this PC's uploads/ folder
        const frontImagePath = saveDataUrlToUploads(item.frontPhoto, uploadsDir, 'front');
        const backImagePath = saveDataUrlToUploads(item.backPhoto, uploadsDir, 'back');
        const supportingImagePath = saveDataUrlToUploads(item.supportingPhoto, uploadsDir, 'support');
        const parentsImagePath = saveDataUrlToUploads(item.parentsPhoto, uploadsDir, 'parents');
        const familyDocPaths = Array.isArray(item.familyDocs)
          ? item.familyDocs.map((d, i) => saveDataUrlToUploads(d, uploadsDir, `fam${i + 1}`)).filter(Boolean)
          : [];
        const photocopyPaths = Array.isArray(item.photocopyFiles)
          ? item.photocopyFiles.map((d, i) => saveDataUrlToUploads(d, uploadsDir, `copy${i + 1}`)).filter(Boolean)
          : [];

        const createdSub = await onSubmissionReceived({
          fbId,
          shortRef: item.shortRef || ('W2-' + String(fbId).slice(0, 4).toUpperCase()),
          serviceType: item.serviceType || 'citizenship_copy',
          phone: item.phone || '',
          extraInputs: item.extraInputs || {},
          frontImagePath,
          backImagePath,
          supportingImagePath,
          parentsImagePath,
          familyDocPaths,
          photocopyPaths
        });

        // Stamp firstPulledAt if not yet set — keeps item in Firebase for 60s so ALL online staff PCs receive it, then auto-deletes!
        if (!item.firstPulledAt) {
          await fetch(`${base}/queue/${encodeURIComponent(fbId)}.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ firstPulledAt: Date.now(), firstPulledBy: os.hostname() }),
            signal: AbortSignal.timeout(8000)
          }).catch(() => {});
        }

        // Write a tiny non-sensitive receipt (just Token #) so the citizen's phone shows their Token #
        if (createdSub && !item.firstPulledAt) {
          await fetch(`${base}/receipts/${encodeURIComponent(fbId)}.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tokenNumber: createdSub.tokenNumber,
              status: 'received',
              receivedBy: os.hostname(),
              updatedAt: new Date().toISOString()
            }),
            signal: AbortSignal.timeout(8000)
          }).catch(() => {});
        }

        syncState.syncedCount += 1;
        syncState.lastSyncAt = new Date().toISOString();
        syncState.lastError = null;
        if (onStatusChange) onStatusChange(getFirebaseSyncStatus());
        console.log(`[Firebase Sync] Pulled queue/${fbId} -> Local Token #${createdSub?.tokenNumber || '?'} (auto-deletes after 24h)`);
      } catch (itemErr) {
        console.warn(`[Firebase Sync] Item ${fbId} error:`, itemErr.message);
      }
    }
  } catch (err) {
    if (syncState.connected || syncState.lastError !== err.message) {
      syncState.connected = false;
      syncState.lastError = err.message;
      if (onStatusChange) onStatusChange(getFirebaseSyncStatus());
    }
  } finally {
    isPolling = false;
  }
}

// Periodically clean old non-sensitive receipts (> 12 hours old) so Firebase stays tidy
async function cleanupOldReceipts(dbUrl) {
  const base = String(dbUrl || DEFAULT_FIREBASE_DB_URL).replace(/\/+$/, '');
  try {
    const receipts = await fbFetchJson(`${base}/receipts.json`);
    if (!receipts || typeof receipts !== 'object') return;
    const cutoff = Date.now() - RETENTION_MS;
    for (const [k, v] of Object.entries(receipts)) {
      const ts = v?.updatedAt ? Date.parse(v.updatedAt) : 0;
      if (!ts || ts < cutoff) {
        await fetch(`${base}/receipts/${encodeURIComponent(k)}.json`, { method: 'DELETE' }).catch(() => {});
      }
    }
  } catch {}
}

function startFirebaseQueueListener({ getDbUrl, uploadsDir, onSubmissionReceived, onStatusChange, intervalMs = 3000 }) {
  stopFirebaseQueueListener();
  syncState.enabled = true;

  const tick = () => {
    const dbUrl = (typeof getDbUrl === 'function' ? getDbUrl() : getDbUrl) || DEFAULT_FIREBASE_DB_URL;
    if (!dbUrl) return;
    processFirebaseQueueOnce({ dbUrl, uploadsDir, onSubmissionReceived, onStatusChange });
  };

  tick();
  pollTimer = setInterval(tick, intervalMs);
  setTimeout(() => {
    const dbUrl = (typeof getDbUrl === 'function' ? getDbUrl() : getDbUrl) || DEFAULT_FIREBASE_DB_URL;
    cleanupOldReceipts(dbUrl);
  }, 15000);

  return getFirebaseSyncStatus();
}

function stopFirebaseQueueListener() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  syncState.enabled = false;
  syncState.connected = false;
  return getFirebaseSyncStatus();
}

module.exports = {
  DEFAULT_FIREBASE_DB_URL,
  PERMANENT_PUBLIC_URL,
  startFirebaseQueueListener,
  stopFirebaseQueueListener,
  getFirebaseSyncStatus
};
