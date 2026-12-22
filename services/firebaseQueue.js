const fs = require('fs');
const path = require('path');
const os = require('os');
const { v4: uuidv4 } = require('uuid');

const DEFAULT_FIREBASE_DB_URL = 'https://ward-qr-default-rtdb.asia-southeast1.firebasedatabase.app';
const PERMANENT_PUBLIC_URL = 'https://ward-qr.web.app';

const PC_ID = `${os.hostname()}-${process.pid}`;
let pollTimer = null;
let isPolling = false;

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

        // Skip if another staff PC claimed this item within the last 60 seconds
        if (item.claimedBy && item.claimedBy !== PC_ID) {
          const claimedAgeMs = Date.now() - (Number(item.claimedAt) || 0);
          if (claimedAgeMs < 60000) continue;
        }

        // Atomic claim: write our PC_ID, pause briefly, verify we won the claim
        await fbFetchJson(`${base}/queue/${encodeURIComponent(fbId)}.json`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claimedBy: PC_ID, claimedAt: Date.now() })
        });
        await new Promise((r) => setTimeout(r, 250));
        const verify = await fbFetchJson(`${base}/queue/${encodeURIComponent(fbId)}/claimedBy.json`);
        if (verify !== PC_ID) continue;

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

        // IMMEDIATELY DELETE citizen photos & personal data from Firebase once saved locally!
        await fetch(`${base}/queue/${encodeURIComponent(fbId)}.json`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(10000)
        }).catch(() => {});

        // Write a tiny non-sensitive receipt (just Token #) so the citizen's phone shows their Token #
        if (createdSub) {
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
        console.log(`[Firebase Sync] Pulled & deleted queue/${fbId} -> Local Token #${createdSub?.tokenNumber || '?'}`);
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
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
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
