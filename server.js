const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');

const {
  UPLOADS_DIR,
  ensureDirs,
  getSettings,
  saveSettings,
  getSubmissions,
  addSubmission,
  updateSubmission,
  getSubmissionById,
  deleteSubmission,
  getNextTokenNumber,
  getLocalLanIp
} = require('./services/storage');
const { extractCitizenshipData } = require('./services/aiExtractor');
const { todayBsApprox, districtCodeToNameNp, districtCodeToNameEn } = require('./services/smartDefaults');
const { renderCitizenshipFormHtml } = require('./services/formRenderer');
const { listPrinters, generatePdfForSubmission, printPdfDirectly } = require('./services/printer');
const { SERVICES, getServiceById } = require('./services/serviceCatalog');
const {
  getDonidcrStatus,
  launchDebugBrowser,
  launchOrOpenDonidcrBrowser,
  autoLoginDonidcr,
  fillDonidcrBirthForm,
  verifyCimsWithDonidcr,
  fetchMarriageDetailFromDonidcr,
  fetchBirthDetailFromMember,
  submitDonidcrBirthDirect,
  fillDonidcrMarriageForm,
  submitDonidcrMarriageDirect,
  submitDonidcrMigrationDirect
} = require('./services/donidcrFiller');
const { startTunnel, stopTunnel, getTunnelStatus } = require('./services/tunnel');
const {
  DEFAULT_FIREBASE_DB_URL,
  PERMANENT_PUBLIC_URL,
  startFirebaseQueueListener,
  stopFirebaseQueueListener,
  getFirebaseSyncStatus
} = require('./services/firebaseQueue');
const {
  hasUsers,
  listUsers,
  upsertUser,
  deleteUser,
  verifyLogin,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie
} = require('./services/auth');
const {
  previewMtsChalani,
  submitMtsChalani,
  listMtsChalanis,
  getMtsChalaniForEdit,
  printMtsChalaniById,
  listMtsRecommendations,
  getMtsRecommendationForEdit,
  saveMtsRecommendation,
  printMtsRecommendationById,
  openAndAutoLoginMtsBrowser
} = require('./services/multitechsys');

ensureDirs();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Security Guard: When accessed from the public internet (via Cloudflare Tunnel / reverse proxy),
// restrict access strictly to the Citizen Upload Portal (/upload) — never expose Staff Dashboard,
// settings, API keys, DONIDCR controls, or other citizens' uploaded photos!
app.use((req, res, next) => {
  const host = String(req.headers.host || '').toLowerCase();
  const isTunneled = Boolean(
    req.headers['cf-connecting-ip']
    || req.headers['cf-ray']
    || req.headers['x-forwarded-for']
    || host.includes('trycloudflare.com')
    || (host && !/^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  );
  if (!isTunneled) return next();

  const p = req.path;
  if (p === '/' || p === '/index.html') {
    return res.redirect(302, '/upload');
  }
  const isUuidSubStatus = req.method === 'GET' && /^\/api\/submissions\/[0-9a-f-]{36}(\/preview)?$/i.test(p);
  const isAllowedPublic =
    (req.method === 'GET' && (p === '/upload' || p === '/upload.html' || p === '/api/services' || p === '/favicon.ico'))
    || (req.method === 'POST' && (p === '/api/upload' || p === '/api/upload-json' || p === '/api/client-prefill'))
    || isUuidSubStatus;

  if (isAllowedPublic) return next();
  return res.status(403).send('Access restricted to the local office PC.');
});

app.use(express.static(path.join(__dirname, 'public')));

// Auth middleware: attaches req.user from signed cookie, protects Staff/Admin APIs when accounts are configured
app.use((req, res, next) => {
  req.user = getSessionUser(req);
  if (!hasUsers()) return next();

  const p = req.path;
  // Citizen portal & auth endpoints are always open
  if (
    p === '/' || p === '/upload' || p === '/poster' || p === '/favicon.ico'
    || p.startsWith('/api/auth/')
    || p === '/api/services'
    || p === '/api/upload'
    || p === '/api/upload-json'
    || p === '/api/client-prefill'
    || p === '/api/qr.png'
    || (req.method === 'GET' && /^\/api\/submissions\/[0-9a-f-]{36}(\/preview)?$/i.test(p))
  ) {
    return next();
  }

  if (p.startsWith('/api/') || p.startsWith('/uploads/')) {
    if (!req.user) {
      return res.status(401).json({ error: 'Login required', authRequired: true });
    }
    const isAdminOnly =
      p === '/api/settings'
      || p.startsWith('/api/users')
      || p.startsWith('/api/tunnel/')
      || (req.method === 'DELETE' && p.startsWith('/api/submissions/'));
    if (isAdminOnly && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
  }
  return next();
});

app.use('/uploads', express.static(UPLOADS_DIR));

// Multer storage for citizenship photos
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    cb(null, `${Date.now()}-${uuidv4().slice(0, 8)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }
});

// Real-time SSE clients
const sseClients = new Set();

// Short-lived cache for client-side Step 2 -> Step 3 AI prefill (prevents double AI calls on submit!)
const clientPrefillCache = new Map();
function prunePrefillCache() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [k, v] of clientPrefillCache.entries()) {
    if (!v || v.createdAt < cutoff) clientPrefillCache.delete(k);
  }
}

function mapFormDataToClientFields(fd = {}) {
  const joinName = (a, b, c) => [a, b, c].filter(Boolean).join(' ').trim();
  const joinDate = (y, m, d, sep = '-') => (y && m && d ? `${y}${sep}${String(m).padStart(2, '0')}${sep}${String(d).padStart(2, '0')}` : '');
  return {
    // Birth Registration / Copy
    childFullNameNp: fd.childFullNameNp || joinName(fd.firstNameLoc, fd.middleNameLoc, fd.lastNameLoc),
    childFullNameEn: fd.childFullNameEn || joinName(fd.firstNameEng, fd.middleNameEng, fd.lastNameEng),
    childDobBs: fd.childDobBs || joinDate(fd.birthYearLoc, fd.birthMonthLoc, fd.birthDayLoc, '-'),
    fatherFullNameNp: joinName(fd.fatherFnameLoc, fd.fatherMnameLoc, fd.fatherLnameLoc),
    fatherFullNameEn: joinName(fd.fatherFnameEng, fd.fatherMnameEng, fd.fatherLnameEng),
    motherFullNameNp: joinName(fd.motherFnameLoc, fd.motherMnameLoc, fd.motherLnameLoc),
    motherFullNameEn: joinName(fd.motherFnameEng, fd.motherMnameEng, fd.motherLnameEng),
    grandfatherNameNp: fd.grandfatherNameNp || joinName(fd.gfatherFnameLoc, fd.gfatherMnameLoc, fd.gfatherLnameLoc),
    grandfatherNameEn: fd.grandfatherNameEn || joinName(fd.gfatherFnameEng, fd.gfatherMnameEng, fd.gfatherLnameEng),
    marriageRegNo: fd.marriageRegNo || '',
    marriageDateBs: fd.marriageDateBs || joinDate(fd.marriageYearLoc || fd.marriageYrLoc, fd.marriageMonthLoc || fd.marriageMonLoc, fd.marriageDayLoc, '-'),
    childGender: fd.genderNp || '',
    informantRole: fd.informantRole || '',
    oldRegFormNo: fd.oldRegFormNo || '',
    oldRegDateBs: fd.oldRegDateBs || joinDate(fd.regdtYearLoc, fd.regdtMonthLoc, fd.regdtDayLoc, '-'),
    // Citizenship Copy / General सिफारिस
    fullNameNp: fd.fullNameNp || '',
    fullNameEn: fd.fullNameEn || '',
    citizenshipNo: fd.citizenshipNo || '',
    dobBs: joinDate(fd.dobBsYear, fd.dobBsMonth, fd.dobBsDay, '/'),
    formerWardNp: fd.formerWardNp || '',
    formerWardEn: fd.formerWardEn || '',
    livingSinceBs: fd.livingSinceBs || '',
    purposeDetailNp: fd.purposeDetailNp || '',
    targetOfficeNp: fd.targetOfficeNp || '',
    kittaNo: fd.kittaNo || '',
    otherDocNameNp: fd.otherDocNameNp || '',
    otherDocTypeNp: fd.otherDocTypeNp || '',
    spouseNameNp: fd.spouseNameNp || fd.spouseNameAddressNp || '',
    // Marriage / Migration
    marriageVillageLoc: fd.marriageVillageLoc || '',
    otherDistrictNp: fd.otherDistrictNp || '',
    otherWardNo: fd.otherWardNo || '',
    otherVillageLoc: fd.otherVillageLoc || '',
    // Relationship Verification
    passportNo: fd.passportNo || '',
    nidNo: fd.nidNo || '',
    applicantName: fd.serviceType === 'nepali_relationship' ? (fd.fullNameNp || '') : (fd.fullNameEn || ''),
    applicantCitizenshipNo: fd.citizenshipNo || ''
  };
}

function applyClientEditsOverPrefill(baseFd = {}, extra = {}, phone = '') {
  const merged = { ...baseFd };
  if (phone) merged.phone = phone;
  const splitName = (full) => {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return null;
    if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
    if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
    return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
  };
  const splitDt = (dStr) => {
    const m = String(dStr || '').trim().match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    return m ? { y: m[1], m: m[2].padStart(2, '0'), d: m[3].padStart(2, '0') } : null;
  };
  const hasDevanagari = (s) => /[\u0900-\u097F]/.test(String(s || ''));
  const hasLatin = (s) => /[A-Za-z]/.test(String(s || ''));
  const fixPair = (obj, npKey, enKey) => {
    const npVal = String(obj[npKey] || '').trim();
    const enVal = String(obj[enKey] || '').trim();
    if (npVal && enVal && hasLatin(npVal) && !hasDevanagari(npVal) && hasDevanagari(enVal) && !hasLatin(enVal)) {
      obj[npKey] = enVal;
      obj[enKey] = npVal;
    }
  };
  // Overlay any edited client fields
  for (const [k, v] of Object.entries(extra || {})) {
    if (k === 'prefillId' || v === undefined || v === null || v === '') continue;
    merged[k] = v;
  }
  // Auto-fix swapped Nepali/English full names from client form before splitting
  const extraCopy = { ...(extra || {}) };
  fixPair(extraCopy, 'childFullNameNp', 'childFullNameEn');
  fixPair(extraCopy, 'fatherFullNameNp', 'fatherFullNameEn');
  fixPair(extraCopy, 'motherFullNameNp', 'motherFullNameEn');
  fixPair(merged, 'childFullNameNp', 'childFullNameEn');
  fixPair(merged, 'fatherFullNameNp', 'fatherFullNameEn');
  fixPair(merged, 'motherFullNameNp', 'motherFullNameEn');

  const cNp = splitName(extraCopy.childFullNameNp);
  if (cNp) { merged.firstNameLoc = cNp.first; merged.middleNameLoc = cNp.middle; merged.lastNameLoc = cNp.last; merged.fullNameNp = extraCopy.childFullNameNp; }
  const cEn = splitName(extraCopy.childFullNameEn);
  if (cEn) { merged.firstNameEng = cEn.first; merged.middleNameEng = cEn.middle; merged.lastNameEng = cEn.last; merged.fullNameEn = extraCopy.childFullNameEn; }
  const fNp = splitName(extraCopy.fatherFullNameNp);
  if (fNp) { merged.fatherFnameLoc = fNp.first; merged.fatherMnameLoc = fNp.middle; merged.fatherLnameLoc = fNp.last; }
  const fEn = splitName(extraCopy.fatherFullNameEn);
  if (fEn) { merged.fatherFnameEng = fEn.first; merged.fatherMnameEng = fEn.middle; merged.fatherLnameEng = fEn.last; }
  const mNp = splitName(extraCopy.motherFullNameNp);
  if (mNp) { merged.motherFnameLoc = mNp.first; merged.motherMnameLoc = mNp.middle; merged.motherLnameLoc = mNp.last; }
  const mEn = splitName(extraCopy.motherFullNameEn);
  if (mEn) { merged.motherFnameEng = mEn.first; merged.motherMnameEng = mEn.middle; merged.motherLnameEng = mEn.last; }
  const gfNp = splitName(extraCopy.grandfatherNameNp);
  if (gfNp && (merged.serviceType === 'birth_registration' || merged.serviceType === 'birth_copy')) {
    merged.gfatherFnameLoc = gfNp.first; merged.gfatherMnameLoc = gfNp.middle; merged.gfatherLnameLoc = gfNp.last;
  }
  // Auto-fix any remaining swapped *Loc/*Eng or *Np/*En pairs in merged data
  for (const k of Object.keys(merged)) {
    if (/(?:Year|Month|Day|Date|Yr|Mon|Ward|No|Phone|Ctz|Reg)/i.test(k)) continue;
    if (k.endsWith('Loc')) fixPair(merged, k, k.slice(0, -3) + 'Eng');
    else if (k.endsWith('Np')) fixPair(merged, k, k.slice(0, -2) + 'En');
  }
  const cDob = splitDt(extra.childDobBs);
  if (cDob) { merged.birthYearLoc = cDob.y; merged.birthMonthLoc = cDob.m; merged.birthDayLoc = cDob.d; }
  const uDob = splitDt(extra.dobBs);
  if (uDob) { merged.dobBsYear = uDob.y; merged.dobBsMonth = uDob.m; merged.dobBsDay = uDob.d; }
  const marDt = splitDt(extra.marriageDateBs);
  if (marDt) { merged.marriageYearLoc = marDt.y; merged.marriageMonthLoc = marDt.m; merged.marriageDayLoc = marDt.d; merged.marriageYrLoc = marDt.y; merged.marriageMonLoc = marDt.m; }
  if (extra.childGender) merged.genderNp = extra.childGender;
  return merged;
}

function broadcast(event, payload) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getLocalUploadUrl(settings) {
  const ip = getLocalLanIp();
  return `http://${ip}:${settings.port || 3847}/upload`;
}

function getUploadBaseUrl(settings) {
  const t = getTunnelStatus();
  if (t.permanentUrl && (t.running || t.firebaseSynced)) {
    return t.permanentUrl.replace(/\/+$/, '');
  }
  if (t.running && t.publicUrl) {
    return t.publicUrl.replace(/\/+$/, '');
  }
  if (settings.publicBaseUrl && settings.publicBaseUrl.trim()) {
    return settings.publicBaseUrl.trim().replace(/\/+$/, '');
  }
  const ip = getLocalLanIp();
  return `http://${ip}:${settings.port || 3847}`;
}

function toPublicSubmission(sub) {
  if (!sub) return null;
  return {
    ...sub,
    frontImageUrl: sub.frontImagePath ? `/uploads/${path.basename(sub.frontImagePath)}` : null,
    backImageUrl: sub.backImagePath ? `/uploads/${path.basename(sub.backImagePath)}` : null,
    supportingImageUrl: sub.supportingImagePath ? `/uploads/${path.basename(sub.supportingImagePath)}` : null,
    parentsImageUrl: sub.parentsImagePath ? `/uploads/${path.basename(sub.parentsImagePath)}` : null,
    familyDocUrls: Array.isArray(sub.familyDocPaths)
      ? sub.familyDocPaths.map((p) => `/uploads/${path.basename(p)}`)
      : [],
    photocopyUrls: Array.isArray(sub.photocopyPaths)
      ? sub.photocopyPaths.map((p) => `/uploads/${path.basename(p)}`)
      : [],
    hasPdf: Boolean(sub.pdfPath && fs.existsSync(sub.pdfPath))
  };
}

// Pages
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- AUTHENTICATION & STAFF/ADMIN ACCOUNTS ---
app.get('/api/auth/me', (req, res) => {
  res.json({
    authEnabled: hasUsers(),
    user: req.user || null
  });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const user = verifyLogin(username, password);
  if (!user) {
    return res.status(401).json({ ok: false, error: 'Invalid username or password' });
  }
  setSessionCookie(res, user);
  res.json({ ok: true, user });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/users', (req, res) => {
  res.json({ users: listUsers() });
});

app.post('/api/users', (req, res) => {
  try {
    const { username, password, role } = req.body || {};
    const saved = upsertUser(username, password, role);
    res.json({ ok: true, user: saved, users: listUsers() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/users/:username', (req, res) => {
  try {
    deleteUser(req.params.username);
    res.json({ ok: true, users: listUsers() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/upload', (req, res) => {
  const unifiedPath = path.join(__dirname, 'firebase-redirect', 'public', 'index.html');
  if (fs.existsSync(unifiedPath)) {
    return res.sendFile(unifiedPath);
  }
  res.sendFile(path.join(__dirname, 'public', 'upload.html'));
});

app.get('/poster', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'poster.html'));
});

// SSE stream
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);

  const keepAlive = setInterval(() => {
    try { res.write(': ping\n\n'); } catch {}
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Service catalog for mobile portal & dashboard
app.get('/api/services', (req, res) => {
  const s = getSettings();
  const qrOnly = req.query.qr === '1';
  let list = qrOnly ? SERVICES.filter((svc) => svc.showOnQr) : SERVICES;
  if (qrOnly && s.showPhotocopyOnClient === false) {
    list = list.filter((svc) => svc.id !== 'photocopy');
  }
  res.json({
    officeTitle: `${s.municipalityNameNp || 'इनरुवा नगरपालिका'}, ${s.wardNoNp || '२'} नं. वडा कार्यालय`,
    clientAiAutoFill: s.clientAiAutoFill !== false,
    services: list
  });
});

// Server info + Dual QR data URLs (Permanent Public QR + Local Office Wi-Fi QR)
app.get('/api/info', async (req, res) => {
  try {
    const settings = getSettings();
    const tunnel = getTunnelStatus();
    const firebaseSync = getFirebaseSyncStatus();
    const permanentPublicUrl = (settings.permanentPublicUrl || PERMANENT_PUBLIC_URL || 'https://ward-qr.web.app').replace(/\/+$/, '');
    const localUploadUrl = getLocalUploadUrl(settings);
    const baseUrl = permanentPublicUrl;
    const uploadUrl = permanentPublicUrl;

    const qrOpts = { width: 520, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } };
    const [qrDataUrl, permanentQrDataUrl, localQrDataUrl] = await Promise.all([
      QRCode.toDataURL(uploadUrl, qrOpts),
      QRCode.toDataURL(permanentPublicUrl, qrOpts),
      QRCode.toDataURL(localUploadUrl, qrOpts)
    ]);
    const printerInfo = await listPrinters();

    const isAdmin = !hasUsers() || req.user?.role === 'admin';
    const safeSettings = isAdmin
      ? settings
      : { ...settings, geminiApiKey: '', openaiApiKey: '', donidcrPassword: '', mtsPassword: '' };

    const tBs = todayBsApprox();
    res.json({
      lanIp: getLocalLanIp(),
      port: settings.port || 3847,
      baseUrl,
      uploadUrl,
      permanentPublicUrl,
      localUploadUrl,
      qrDataUrl,
      permanentQrDataUrl,
      localQrDataUrl,
      printers: printerInfo.printers,
      defaultPrinter: printerInfo.defaultPrinter,
      todayBs: `${tBs.year}/${tBs.month}/${tBs.day}`,
      tunnel,
      firebaseSync,
      user: req.user || null,
      settings: safeSettings
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Direct QR PNG image (supports ?mode=public or ?mode=local)
app.get('/api/qr.png', async (req, res) => {
  try {
    const settings = getSettings();
    const tunnel = getTunnelStatus();
    const mode = String(req.query.mode || '').toLowerCase();
    let targetUrl;
    if (mode === 'local') {
      targetUrl = getLocalUploadUrl(settings);
    } else if (mode === 'public') {
      targetUrl = (tunnel.permanentUrl || 'https://ward-qr.web.app').replace(/\/+$/, '');
    } else {
      const base = getUploadBaseUrl(settings);
      targetUrl = base.endsWith('ward-qr.web.app') ? base : `${base}/upload`;
    }
    const buf = await QRCode.toBuffer(targetUrl, { width: 640, margin: 2 });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings
app.get('/api/settings', (req, res) => {
  res.json(getSettings());
});

app.put('/api/settings', (req, res) => {
  const updated = saveSettings(req.body || {});
  broadcast('settings_updated', updated);
  res.json(updated);
});

// Printers
app.get('/api/printers', async (req, res) => {
  const info = await listPrinters();
  res.json(info);
});

// Submissions list
app.get('/api/submissions', (req, res) => {
  const list = getSubmissions().map(toPublicSubmission);
  res.json(list);
});

app.get('/api/submissions/:id', (req, res) => {
  const sub = getSubmissionById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });
  res.json(toPublicSubmission(sub));
});

// Async AI + PDF + Optional Auto-Print pipeline
function withTimeout(promise, ms, label = 'operation') {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    )
  ]);
}

async function processSubmission(id, opts = {}) {
  const sub = getSubmissionById(id);
  if (!sub) return;
  const settings = getSettings();

  try {
    // PHOTOCOPY: Completely bypass AI (0 AI calls, instant multi-photo A4 PDF + direct print!)
    if (sub.serviceType === 'photocopy') {
      const extra = sub.userHints?.extraInputs || {};
      const copies = Math.min(5, Math.max(1, parseInt(extra.copies || '1', 10) || 1));
      const layoutMode = extra.layoutMode || 'auto';
      const bwMode = extra.bwMode !== false;
      const allFiles = [
        ...(Array.isArray(sub.photocopyPaths) ? sub.photocopyPaths : []),
        sub.frontImagePath,
        sub.backImagePath
      ].filter((p) => p && fs.existsSync(p));
      const imagePaths = allFiles.filter((p) => !p.toLowerCase().endsWith('.pdf'));
      const pdfUploads = allFiles.filter((p) => p.toLowerCase().endsWith('.pdf'));

      const formData = {
        serviceType: 'photocopy',
        isPhotocopy: true,
        aiSkipped: true,
        fullNameNp: `फोटोकपी (${allFiles.length} फाइल)`,
        fullNameEn: `Photocopy (${allFiles.length} file${allFiles.length === 1 ? '' : 's'})`,
        citizenshipNo: `${copies} ${copies === 1 ? 'copy' : 'copies'} · ${layoutMode}${bwMode ? ' · B&W' : ''}`,
        phone: sub.userHints?.phone || '',
        photocopyPaths: imagePaths,
        copies,
        layoutMode,
        bwMode,
        confidenceNotes: `🖨️ Direct Photocopy (${allFiles.length} file${allFiles.length === 1 ? '' : 's'}, ${copies} ${copies === 1 ? 'copy' : 'copies'}) — 0 AI calls!`,
        staffInsights: {
          summaryNp: `फोटोकपी — ${allFiles.length} फाइल · ${copies} प्रति (AI बिना सिधै प्रिन्ट)`,
          criticalFlags: [],
          documentQuality: 'good',
          recommendedAction: 'सिधै प्रिन्ट हुँदैछ — पुन: प्रिन्ट गर्न Print Directly थिच्नुहोस् ।'
        }
      };

      const latestSettings = getSettings();
      let mainPdfPath = null;
      if (imagePaths.length > 0) {
        mainPdfPath = await generatePdfForSubmission(id, formData);
      } else if (pdfUploads.length > 0) {
        mainPdfPath = pdfUploads[0];
      }

      updateSubmission(id, {
        status: 'printing',
        formData,
        pdfPath: mainPdfPath,
        errorMessage: null
      });
      broadcast('submission_updated', toPublicSubmission(getSubmissionById(id)));

      let lastPrinter = latestSettings.printerName || '(System Default Printer)';
      if (imagePaths.length > 0 && mainPdfPath) {
        const pr = await printPdfDirectly(mainPdfPath, latestSettings.printerName, copies);
        lastPrinter = pr.printer;
      }
      for (const upPdf of pdfUploads) {
        const pr = await printPdfDirectly(upPdf, latestSettings.printerName, copies);
        lastPrinter = pr.printer;
      }

      const done = updateSubmission(id, {
        status: 'printed',
        printedAt: new Date().toISOString(),
        printedOn: lastPrinter,
        printMode: 'photocopy_direct',
        printCount: (sub.printCount || 0) + copies
      });
      broadcast('submission_updated', toPublicSubmission(done));
      return;
    }

    const prefillId = !opts.forceAi ? sub.userHints?.extraInputs?.prefillId : null;
    const cachedPrefill = prefillId ? clientPrefillCache.get(prefillId) : null;
    let formData;
    if (cachedPrefill && cachedPrefill.formData) {
      formData = applyClientEditsOverPrefill(cachedPrefill.formData, sub.userHints?.extraInputs || {}, sub.userHints?.phone || '');
      formData.confidenceNotes = formData.confidenceNotes || '✓ AI Pre-filled on client & reviewed by applicant (no duplicate AI call).';
      clientPrefillCache.delete(prefillId);
    } else {
      formData = await extractCitizenshipData({
        frontImagePath: sub.frontImagePath,
        backImagePath: sub.backImagePath,
        supportingImagePath: sub.supportingImagePath,
        parentsImagePath: sub.parentsImagePath,
        familyDocPaths: sub.familyDocPaths || [],
        userHints: sub.userHints || {},
        settings,
        forceAi: Boolean(opts.forceAi)
      });
    }

    // If AI was skipped (e.g. Direct Entry Birth Registration with no photo), mark ready_for_review IMMEDIATELY
    // so the UI never hangs on "Analyzing..." while optional DONIDCR/Marriage/CIMS lookups run!
    if (formData?.aiSkipped) {
      const quickReady = updateSubmission(id, {
        status: 'ready_for_review',
        formData,
        errorMessage: null
      });
      broadcast('submission_updated', toPublicSubmission(quickReady));
    }

    // Auto-check CIMS as READ-ONLY verification (never overwrite AI/user-typed fields!)
    const isBirthLike = formData?.serviceType === 'birth_registration' || formData?.serviceType === 'birth_copy';
    const isMarriage = formData?.serviceType === 'marriage_registration';
    const isMigration = formData?.serviceType === 'migration_registration';
    if ((isBirthLike || isMarriage || isMigration) && !formData.demoMode) {
      try {
        const st = await withTimeout(getDonidcrStatus(), 4000, 'DONIDCR status check');
        if (st.browserConnected && st.donidcrOpen) {
          const mkDate = (y, m, d) => (y && m && d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');
          const cimsNotes = [];
          const cimsMissed = [];
          const cimsCheck = {};
          const checkCimsForRole = async (prefix, label) => {
            const ctzNo = formData[`${prefix}CtzNo`];
            const issueDateBs = mkDate(
              formData[`${prefix}CtzIssueYearLoc`],
              formData[`${prefix}CtzIssueMonthLoc`],
              formData[`${prefix}CtzIssueDayLoc`]
            );
            if (!ctzNo || !issueDateBs) return;
            try {
              const res = await withTimeout(
                verifyCimsWithDonidcr({
                  citizenshipNo: ctzNo,
                  issueDateBs,
                  issueDistrict: formData[`${prefix}CtzIssueDistrictNp`] || settings.officeDistrictNp
                }, settings),
                10000,
                `CIMS ${label}`
              );
              if (res.ok && res.normalized) {
                const n = res.normalized;
                cimsCheck[prefix] = {
                  verified: true,
                  ok: true,
                  normalized: n,
                  fullNameNe: n.fullNameNe,
                  fullNameEn: n.fullNameEn,
                  dobBs: n.dobBsRaw,
                  fatherNameNe: n.fatherNameNe
                };
                // Fill ONLY blank parent/spouse fields from CIMS (never overwrite AI or user-typed values!)
                if (!formData[`${prefix}FnameLoc`] && n.firstNameLoc) {
                  formData[`${prefix}FnameLoc`] = n.firstNameLoc;
                  formData[`${prefix}MnameLoc`] = n.middleNameLoc || '';
                  formData[`${prefix}LnameLoc`] = n.lastNameLoc || '';
                }
                if (!formData[`${prefix}FnameEng`] && n.firstNameEng) {
                  formData[`${prefix}FnameEng`] = n.firstNameEng;
                  formData[`${prefix}MnameEng`] = n.middleNameEng || '';
                  formData[`${prefix}LnameEng`] = n.lastNameEng || '';
                }
                if (!formData[`${prefix}DobYearLoc`] && n.dobYearLoc) {
                  formData[`${prefix}DobYearLoc`] = n.dobYearLoc;
                  formData[`${prefix}DobMonthLoc`] = n.dobMonthLoc || '';
                  formData[`${prefix}DobDayLoc`] = n.dobDayLoc || '';
                }
                cimsNotes.push(`${label}: ${n.fullNameNe || n.fullNameEn}`);
              } else {
                cimsCheck[prefix] = { verified: false };
                cimsMissed.push(label);
              }
            } catch (roleErr) {
              console.warn(`[Auto CIMS ${label} skipped]:`, roleErr.message);
              cimsMissed.push(label);
            }
          };

          if (isBirthLike) {
            // If Parents' Online Marriage Reg No. was provided, auto-pull Father, Mother & Grandfather from DONIDCR /Common/GetMarriageDetail!
            if (formData.marriageRegNo && (!formData.fatherFnameLoc || !formData.motherFnameLoc)) {
              try {
                const marDetail = await withTimeout(
                  fetchMarriageDetailFromDonidcr(formData.marriageRegNo, settings),
                  10000,
                  'DONIDCR Marriage lookup'
                );
                if (marDetail) {
                  const fillIfBlank = (k) => { if (!formData[k] && marDetail[k]) formData[k] = marDetail[k]; };
                  [
                    'marriageYearLoc', 'marriageMonthLoc', 'marriageDayLoc',
                    'gfatherFnameLoc', 'gfatherMnameLoc', 'gfatherLnameLoc',
                    'gfatherFnameEng', 'gfatherMnameEng', 'gfatherLnameEng',
                    'fatherFnameLoc', 'fatherMnameLoc', 'fatherLnameLoc',
                    'fatherFnameEng', 'fatherMnameEng', 'fatherLnameEng',
                    'fatherDobYearLoc', 'fatherDobMonthLoc', 'fatherDobDayLoc',
                    'fatherCtzNo', 'fatherCtzIssueYearLoc', 'fatherCtzIssueMonthLoc', 'fatherCtzIssueDayLoc',
                    'motherFnameLoc', 'motherMnameLoc', 'motherLnameLoc',
                    'motherFnameEng', 'motherMnameEng', 'motherLnameEng',
                    'motherDobYearLoc', 'motherDobMonthLoc', 'motherDobDayLoc',
                    'motherCtzNo', 'motherCtzIssueYearLoc', 'motherCtzIssueMonthLoc', 'motherCtzIssueDayLoc'
                  ].forEach(fillIfBlank);
                  if (!formData.marriageDateBs && formData.marriageYearLoc && formData.marriageMonthLoc && formData.marriageDayLoc) {
                    formData.marriageDateBs = `${formData.marriageYearLoc}-${formData.marriageMonthLoc}-${formData.marriageDayLoc}`;
                  }
                  const faDisp = [formData.fatherFnameLoc, formData.fatherLnameLoc].filter(Boolean).join(' ');
                  const moDisp = [formData.motherFnameLoc, formData.motherLnameLoc].filter(Boolean).join(' ');
                  cimsNotes.push(`Marriage #${formData.marriageRegNo}: ${faDisp} & ${moDisp}`);
                }
              } catch (marErr) {
                console.warn('[Auto MarriageDetail lookup skipped]:', marErr.message);
              }
            }
            await checkCimsForRole('father', 'Father');
            await checkCimsForRole('mother', 'Mother');
          } else if (isMarriage) {
            await checkCimsForRole('husband', 'Husband');
            await checkCimsForRole('wife', 'Wife');
          } else if (isMigration) {
            await checkCimsForRole('head', 'Household Head');
          }

          formData.cimsCheck = cimsCheck;
          if (cimsNotes.length > 0) {
            formData.cimsVerified = true;
            const missedPart = cimsMissed.length > 0 ? ` · Not in CIMS: ${cimsMissed.join(', ')}` : '';
            formData.confidenceNotes = `✓ CIMS Check (Read-Only): ${cimsNotes.join(' | ')}${missedPart} — AI/User details kept.`;
          } else if (cimsMissed.length > 0 && !formData.confidenceNotes) {
            formData.confidenceNotes = `ℹ️ CIMS returned no record for ${cimsMissed.join(', ')} — using AI/User details.`;
          }
        }
      } catch (cimsErr) {
        console.warn('[Auto CIMS skipped]:', cimsErr.message);
      }
    }

    const isPhotocopy = formData?.serviceType === 'photocopy';
    const isDonidcr = formData?.serviceType === 'birth_registration'
      || formData?.serviceType === 'birth_copy'
      || formData?.serviceType === 'marriage_registration'
      || formData?.serviceType === 'migration_registration';
    const frontIsPdf = isPhotocopy && sub.frontImagePath && sub.frontImagePath.toLowerCase().endsWith('.pdf') && fs.existsSync(sub.frontImagePath);
    // Skip slow headless-Chrome PDF rendering on intake for DONIDCR forms (generated on-demand if Open PDF is clicked)
    const pdfPath = frontIsPdf
      ? sub.frontImagePath
      : (isDonidcr ? null : await generatePdfForSubmission(id, formData));

    // Re-read settings in case the user toggled autoPrint while AI was running
    const latestSettings = getSettings();

    // Photocopy ALWAYS prints directly to the office printer (even if Review Mode is on for other forms)
    if ((latestSettings.autoPrint || isPhotocopy) && !isDonidcr) {
      updateSubmission(id, {
        status: 'printing',
        formData,
        pdfPath,
        errorMessage: null
      });
      broadcast('submission_updated', toPublicSubmission(getSubmissionById(id)));

      const copies = isPhotocopy ? (formData.copies || 1) : 1;
      const printResult = await printPdfDirectly(pdfPath, latestSettings.printerName, copies);
      const done = updateSubmission(id, {
        status: 'printed',
        printedAt: new Date().toISOString(),
        printedOn: printResult.printer,
        printMode: isPhotocopy ? 'photocopy_direct' : 'auto',
        printCount: (sub.printCount || 0) + copies
      });
      broadcast('submission_updated', toPublicSubmission(done));
    } else {
      const ready = updateSubmission(id, {
        status: 'ready_for_review',
        formData,
        pdfPath,
        errorMessage: null
      });
      broadcast('submission_updated', toPublicSubmission(ready));
    }
  } catch (err) {
    console.error(`[Submission ${id}] Processing error:`, err);
    const failed = updateSubmission(id, {
      status: 'error',
      errorMessage: err.message || 'Processing failed'
    });
    broadcast('submission_updated', toPublicSubmission(failed));
  }
}

// Client Step 2 -> Step 3 AI Pre-fill endpoint (controlled by settings.clientAiAutoFill)
app.post(
  '/api/client-prefill',
  upload.fields([
    { name: 'frontPhoto', maxCount: 1 },
    { name: 'backPhoto', maxCount: 1 },
    { name: 'supportingPhoto', maxCount: 1 },
    { name: 'parentsPhoto', maxCount: 1 },
    { name: 'familyDocs', maxCount: 10 }
  ]),
  async (req, res) => {
    const tempFiles = [];
    const cleanup = () => {
      for (const p of tempFiles) {
        try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch {}
      }
    };
    try {
      const settings = getSettings();
      const frontFile = req.files?.frontPhoto?.[0];
      const backFile = req.files?.backPhoto?.[0];
      const supportingFile = req.files?.supportingPhoto?.[0];
      const parentsFile = req.files?.parentsPhoto?.[0];
      const familyFiles = req.files?.familyDocs || [];
      for (const f of [frontFile, backFile, supportingFile, parentsFile, ...familyFiles]) {
        if (f?.path) tempFiles.push(f.path);
      }

      const serviceType = (req.body.serviceType || 'citizenship_copy').trim();
      if (settings.clientAiAutoFill === false || serviceType === 'photocopy' || tempFiles.length === 0) {
        cleanup();
        return res.json({ ok: false, skipped: true, fields: {} });
      }

      let extraInputs = {};
      if (req.body.extraInputs) {
        try { extraInputs = JSON.parse(req.body.extraInputs); } catch {}
      }

      const formData = await extractCitizenshipData({
        frontImagePath: frontFile ? frontFile.path : null,
        backImagePath: backFile ? backFile.path : null,
        supportingImagePath: supportingFile ? supportingFile.path : null,
        parentsImagePath: parentsFile ? parentsFile.path : null,
        familyDocPaths: familyFiles.map((f) => f.path),
        userHints: { serviceType, extraInputs },
        settings
      });

      cleanup();
      prunePrefillCache();
      const prefillId = uuidv4();
      clientPrefillCache.set(prefillId, { formData, createdAt: Date.now() });

      res.json({
        ok: true,
        prefillId,
        aiSkipped: Boolean(formData.aiSkipped),
        demoMode: Boolean(formData.demoMode),
        fields: mapFormDataToClientFields(formData),
        familyMembers: Array.isArray(formData.familyMembers) ? formData.familyMembers : []
      });
    } catch (err) {
      cleanup();
      res.status(500).json({ ok: false, error: err.message });
    }
  }
);

// Unified JSON upload endpoint (used by local /upload — same exact payload as ward-qr.web.app!)
app.post('/api/upload-json', (req, res) => {
  try {
    const body = req.body || {};
    const serviceType = String(body.serviceType || 'citizenship_copy').trim();
    const extraInputs = body.extraInputs && typeof body.extraInputs === 'object' ? body.extraInputs : {};
    const saveB64 = (dataUrl, prefix) => {
      if (!dataUrl || typeof dataUrl !== 'string') return null;
      const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
      if (!m) return null;
      const mime = m[1].toLowerCase();
      const ext = mime.includes('png') ? '.png' : mime.includes('pdf') ? '.pdf' : '.jpg';
      const buf = Buffer.from(m[2], 'base64');
      if (!buf.length) return null;
      const fullPath = path.join(UPLOADS_DIR, `${Date.now()}-${prefix}-${uuidv4().slice(0, 8)}${ext}`);
      fs.writeFileSync(fullPath, buf);
      return fullPath;
    };

    const frontImagePath = saveB64(body.frontPhoto, 'front');
    const backImagePath = saveB64(body.backPhoto, 'back');
    const supportingImagePath = saveB64(body.supportingPhoto, 'support');
    const parentsImagePath = saveB64(body.parentsPhoto, 'parents');
    const familyDocPaths = Array.isArray(body.familyDocs)
      ? body.familyDocs.map((d, i) => saveB64(d, `fam${i + 1}`)).filter(Boolean)
      : [];
    const photocopyPaths = Array.isArray(body.photocopyFiles)
      ? body.photocopyFiles.map((d, i) => saveB64(d, `copy${i + 1}`)).filter(Boolean)
      : [];

    const settings = getSettings();
    const id = uuidv4();
    const tokenNumber = getNextTokenNumber();
    const submission = {
      id,
      tokenNumber,
      serviceType,
      serviceTitleNp: getServiceById(serviceType).titleNp,
      status: serviceType === 'photocopy' ? 'printing' : 'analyzing',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      frontImagePath,
      backImagePath,
      supportingImagePath,
      parentsImagePath,
      familyDocPaths,
      photocopyPaths,
      userHints: {
        serviceType,
        phone: String(body.phone || '').trim(),
        reason: String(extraInputs.reason || 'हराएको').trim(),
        extraInputs
      },
      formData: null,
      pdfPath: null,
      printedAt: null,
      printedOn: null,
      printCount: 0,
      errorMessage: null,
      source: 'local_lan'
    };

    addSubmission(submission);
    broadcast('submission_created', toPublicSubmission(submission));
    setImmediate(() => processSubmission(id));

    res.json({
      ok: true,
      id,
      tokenNumber,
      autoPrint: Boolean(settings.autoPrint || serviceType === 'photocopy')
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Mobile upload endpoint
app.post(
  '/api/upload',
  upload.fields([
    { name: 'frontPhoto', maxCount: 1 },
    { name: 'backPhoto', maxCount: 1 },
    { name: 'supportingPhoto', maxCount: 1 },
    { name: 'parentsPhoto', maxCount: 1 },
    { name: 'familyDocs', maxCount: 10 },
    { name: 'photocopyFiles', maxCount: 15 }
  ]),
  (req, res) => {
    try {
      const frontFile = req.files?.frontPhoto?.[0];
      const backFile = req.files?.backPhoto?.[0];
      const supportingFile = req.files?.supportingPhoto?.[0];
      const parentsFile = req.files?.parentsPhoto?.[0];
      const familyFiles = req.files?.familyDocs || [];
      const photocopyFiles = req.files?.photocopyFiles || [];

      const serviceType = (req.body.serviceType || 'citizenship_copy').trim();
      let extraInputs = {};
      if (req.body.extraInputs) {
        try { extraInputs = JSON.parse(req.body.extraInputs); } catch {}
      }

      const isRelService = serviceType === 'english_relationship' || serviceType === 'nepali_relationship';
      const hasManualRelData = isRelService && (
        Boolean((extraInputs.applicantName || '').trim())
        || (Array.isArray(extraInputs.familyMembersStructured) && extraInputs.familyMembersStructured.some((m) => m && String(m.name || '').trim()))
      );
      const hasManualBirthData = serviceType === 'birth_registration' && Boolean(
        (extraInputs.childFullNameNp || '').trim()
        || (extraInputs.childFullNameEn || '').trim()
        || (extraInputs.fatherFullNameNp || '').trim()
        || (extraInputs.motherFullNameNp || '').trim()
      );

      if (!frontFile && !backFile && !supportingFile && !parentsFile && familyFiles.length === 0 && photocopyFiles.length === 0 && !hasManualRelData && !hasManualBirthData) {
        return res.status(400).json({ error: 'Please upload at least one document photo (or enter details for Birth Registration / Relationship Verification).' });
      }

      const settings = getSettings();
      const id = uuidv4();
      const tokenNumber = getNextTokenNumber();

      const submission = {
        id,
        tokenNumber,
        serviceType,
        serviceTitleNp: getServiceById(serviceType).titleNp,
        status: serviceType === 'photocopy' ? 'printing' : 'analyzing',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        frontImagePath: frontFile ? frontFile.path : null,
        backImagePath: backFile ? backFile.path : null,
        supportingImagePath: supportingFile ? supportingFile.path : null,
        parentsImagePath: parentsFile ? parentsFile.path : null,
        familyDocPaths: familyFiles.map((f) => f.path),
        photocopyPaths: photocopyFiles.map((f) => f.path),
        userHints: {
          serviceType,
          phone: (req.body.phone || '').trim(),
          reason: (extraInputs.reason || req.body.reason || 'हराएको').trim(),
          extraInputs
        },
        formData: null,
        pdfPath: null,
        printedAt: null,
        printedOn: null,
        printCount: 0,
        errorMessage: null
      };

      addSubmission(submission);
      broadcast('submission_created', toPublicSubmission(submission));

      // Trigger async AI analysis (and auto-print if enabled)
      setImmediate(() => processSubmission(id));

      res.json({
        ok: true,
        id,
        tokenNumber,
        autoPrint: Boolean(settings.autoPrint || serviceType === 'photocopy'),
        message: serviceType === 'photocopy'
          ? 'Photocopy received! Printing directly now.'
          : 'Citizenship photo received! Processing now.'
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Create a demo/test submission right from the dashboard
app.post('/api/submissions/demo', (req, res) => {
  const id = uuidv4();
  const tokenNumber = getNextTokenNumber();
  const serviceType = (req.body?.serviceType || 'citizenship_copy').trim();
  const submission = {
    id,
    tokenNumber,
    serviceType,
    serviceTitleNp: getServiceById(serviceType).titleNp,
    status: 'analyzing',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    frontImagePath: null,
    backImagePath: null,
    userHints: {
      serviceType,
      phone: '9800000000',
      reason: 'हराएको',
      extraInputs: req.body?.extraInputs || {}
    },
    formData: null,
    pdfPath: null,
    printedAt: null,
    printedOn: null,
    printCount: 0,
    errorMessage: null,
    isDemoTest: true
  };
  addSubmission(submission);
  broadcast('submission_created', toPublicSubmission(submission));
  setImmediate(() => processSubmission(id));
  res.json(toPublicSubmission(submission));
});

// Save edited form fields (Review Mode)
app.put('/api/submissions/:id/form', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const updatedFormData = { ...(sub.formData || {}), ...(req.body || {}) };
    const newServiceType = updatedFormData.serviceType || sub.serviceType || 'citizenship_copy';
    const pdfPath = await generatePdfForSubmission(sub.id, updatedFormData);

    const updated = updateSubmission(sub.id, {
      serviceType: newServiceType,
      serviceTitleNp: getServiceById(newServiceType).titleNp,
      formData: updatedFormData,
      pdfPath,
      errorMessage: null
    });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json(toPublicSubmission(updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Re-run AI analysis (forces AI even if client entered details manually; never runs on Photocopy)
app.post('/api/submissions/:id/reanalyze', (req, res) => {
  const sub = getSubmissionById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });
  if (sub.serviceType === 'photocopy') {
    return res.json(toPublicSubmission(sub));
  }

  const updated = updateSubmission(sub.id, { status: 'analyzing', errorMessage: null });
  broadcast('submission_updated', toPublicSubmission(updated));
  setImmediate(() => processSubmission(sub.id, { forceAi: true }));
  res.json(toPublicSubmission(updated));
});

// Print directly to the computer's printer
app.post('/api/submissions/:id/print', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const settings = getSettings();
    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : sub.formData;
    const printerName = req.body?.printerName !== undefined ? req.body.printerName : settings.printerName;
    const pageMode = ['front', 'back', 'both'].includes(req.body?.pageMode) ? req.body.pageMode : 'both';

    const renderData = pageMode === 'both' ? (formData || {}) : { ...(formData || {}), _pageMode: pageMode };
    const pdfPath = await generatePdfForSubmission(sub.id, renderData, pageMode === 'both' ? '' : pageMode);
    const copies = formData?.serviceType === 'photocopy' ? (parseInt(formData.copies, 10) || 1) : 1;
    const printResult = await printPdfDirectly(pdfPath, printerName, copies);

    const updated = updateSubmission(sub.id, {
      formData,
      pdfPath,
      status: 'printed',
      printedAt: new Date().toISOString(),
      printedOn: printResult.printer,
      printMode: 'manual',
      printCount: (sub.printCount || 0) + 1,
      errorMessage: null
    });

    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({ ok: true, submission: toPublicSubmission(updated), printResult });
  } catch (err) {
    console.error('[Print Error]:', err);
    res.status(500).json({ error: err.message });
  }
});

// Live HTML preview of the A4 Nepali form
app.get('/api/submissions/:id/preview', (req, res) => {
  const sub = getSubmissionById(req.params.id);
  if (!sub) return res.status(404).send('Submission not found');
  const pageMode = ['front', 'back', 'both'].includes(req.query.page) ? req.query.page : 'both';
  const html = renderCitizenshipFormHtml({ ...(sub.formData || {}), _pageMode: pageMode });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// Download / view generated PDF
app.get('/api/submissions/:id/pdf', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    let pdfPath = sub.pdfPath;
    if (req.query.refresh === '1' || !pdfPath || !fs.existsSync(pdfPath)) {
      pdfPath = await generatePdfForSubmission(sub.id, sub.formData || {});
      updateSubmission(sub.id, { pdfPath });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Disposition', `inline; filename="citizenship-copy-${sub.tokenNumber}.pdf"`);
    fs.createReadStream(pdfPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/firebase-sync/status', (req, res) => {
  res.json(getFirebaseSyncStatus());
});

app.post('/api/firebase-sync/toggle', (req, res) => {
  const cur = getFirebaseSyncStatus();
  if (cur.enabled) {
    const st = stopFirebaseQueueListener();
    broadcast('firebase_sync_updated', st);
    return res.json({ ok: true, ...st });
  }
  const st = startOfficeFirebaseSync();
  broadcast('firebase_sync_updated', st);
  return res.json({ ok: true, ...st });
});

// Public Internet Tunnel (Optional legacy fallback)
app.get('/api/tunnel/status', (req, res) => {
  res.json(getTunnelStatus());
});

app.post('/api/tunnel/start', async (req, res) => {
  try {
    const s = getSettings();
    const st = await startTunnel({
      port: process.env.PORT || s.port || 3847,
      token: s.cloudflareTunnelToken || '',
      customPublicUrl: s.publicBaseUrl || '',
      onChange: (next) => broadcast('tunnel_updated', next)
    });
    broadcast('tunnel_updated', st);
    res.json({ ok: Boolean(st.running), ...st });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/tunnel/stop', (req, res) => {
  const st = stopTunnel((next) => broadcast('tunnel_updated', next));
  broadcast('tunnel_updated', st);
  res.json({ ok: true, ...st });
});

// DONIDCR Chrome/Edge Debug Portal Automation Endpoints
app.get('/api/donidcr/status', async (req, res) => {
  const status = await getDonidcrStatus();
  res.json(status);
});

app.post('/api/donidcr/launch', async (req, res) => {
  try {
    const result = await launchOrOpenDonidcrBrowser();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/donidcr/login', async (req, res) => {
  try {
    const result = await autoLoginDonidcr(getSettings());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Direct CIMS Citizenship Verification (/Common/GetDataFromCIMS via Chrome fetch)
app.post('/api/donidcr/cims', async (req, res) => {
  try {
    const { citizenshipNo, issueDateBs, issueDistrict } = req.body || {};
    const result = await verifyCimsWithDonidcr({ citizenshipNo, issueDateBs, issueDistrict }, getSettings());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Direct Online Birth Registration Lookup (/Common/GetBirthDetailFromMember) — used for Nabalak Parichayapatra auto-fill
app.post('/api/donidcr/birth-detail', async (req, res) => {
  try {
    const birthRegNo = String(req.body?.birthRegNo || req.body?.birthId || '').trim();
    if (!birthRegNo) return res.status(400).json({ ok: false, error: 'Birth Registration No. is required.' });
    const raw = await fetchBirthDetailFromMember(birthRegNo, getSettings());
    if (!raw || (!raw.firstNameLoc && !raw.firstNameEng && !raw.fatherFnameLoc)) {
      return res.json({ ok: false, notFound: true, message: 'No birth registration record found in DONIDCR for this number.' });
    }
    const joinName = (...parts) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');
    const pad2 = (v) => (v ? String(v).trim().padStart(2, '0') : '');
    const mkDate = (y, m, d) => (y && m && d ? `${String(y).trim()}/${pad2(m)}/${pad2(d)}` : '');
    const genderCd = String(raw.genderCd || raw.gender || '').trim();
    const genderNp = genderCd === '2' ? 'महिला' : genderCd === '3' ? 'अन्य' : 'पुरुष';
    const settings = getSettings();
    const distNp = districtCodeToNameNp(raw.birthDistrictCd) || settings.officeDistrictNp || 'सुनसरी';
    const distEn = districtCodeToNameEn(raw.birthDistrictCd) || 'SUNSARI';
    const munNp = (settings.municipalityNameNp || 'इनरुवा नगरपालिका').replace(/\s+(नगरपालिका|गाउँपालिका|उपमहानगरपालिका|महानगरपालिका)$/, '').trim() || 'इनरुवा';
    const munEn = (settings.municipalityNameEn || 'INARUWA').replace(/\s+(MUNICIPALITY|RURAL MUNICIPALITY|METROPOLITAN CITY)$/i, '').trim() || 'INARUWA';
    const ward = String(raw.birthWardNo || settings.wardNoEn || '2').trim();

    const normalized = {
      birthRegNo,
      nameNp: joinName(raw.firstNameLoc, raw.middleNameLoc, raw.lastNameLoc),
      nameEn: joinName(raw.firstNameEng, raw.middleNameEng, raw.lastNameEng).toUpperCase(),
      genderNp,
      dobBs: mkDate(raw.birthYearLoc, raw.birthMonthLoc, raw.birthDayLoc),
      birthPlaceNp: String(raw.birthAddressLoc || `${munNp}-${ward}`).trim(),
      birthPlaceEn: String(raw.birthAddressEng || `${munEn}-${ward}`).trim().toUpperCase(),
      districtNp: distNp,
      districtEn: distEn,
      municipalityNp: munNp,
      municipalityEn: munEn,
      wardNo: ward,
      father: {
        nameNp: joinName(raw.fatherFnameLoc, raw.fatherMnameLoc, raw.fatherLnameLoc),
        nameEn: joinName(raw.fatherFnameEng, raw.fatherMnameEng, raw.fatherLnameEng).toUpperCase(),
        ctzNo: String(raw.fatherCtzNo || raw.fatherCitizenshipNo || '').trim(),
        ctzIssueDateBs: mkDate(raw.fatherCtzIssueYearLoc, raw.fatherCtzIssueMonthLoc, raw.fatherCtzIssueDayLoc),
        ctzIssueDistrictNp: districtCodeToNameNp(raw.fatherCtzIssueDistrictCd) || ''
      },
      mother: {
        nameNp: joinName(raw.motherFnameLoc, raw.motherMnameLoc, raw.motherLnameLoc),
        nameEn: joinName(raw.motherFnameEng, raw.motherMnameEng, raw.motherLnameEng).toUpperCase(),
        ctzNo: String(raw.motherCtzNo || raw.motherCitizenshipNo || '').trim(),
        ctzIssueDateBs: mkDate(raw.motherCtzIssueYearLoc, raw.motherCtzIssueMonthLoc, raw.motherCtzIssueDayLoc),
        ctzIssueDistrictNp: districtCodeToNameNp(raw.motherCtzIssueDistrictCd) || ''
      },
      grandfatherNameNp: joinName(raw.gfatherFnameLoc, raw.gfatherMnameLoc, raw.gfatherLnameLoc)
    };
    res.json({ ok: true, normalized, raw });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Verify & enrich a submission's citizenship fields directly from CIMS
app.post('/api/submissions/:id/cims-verify', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const settings = getSettings();
    const fd = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : { ...(sub.formData || {}) };
    const svc = fd.serviceType || sub.serviceType || 'citizenship_copy';
    const verifiedParts = [];
    const missedParts = [];
    const results = {};

    const mkDate = (y, m, d) => (y && m && d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');
    const safeVerify = async (key, label, params) => {
      try {
        const r = await verifyCimsWithDonidcr(params, settings);
        results[key] = r;
        if (r.ok && r.normalized) {
          const n = r.normalized;
          // Fill ONLY blank parent/spouse fields from CIMS (never overwrite existing AI/staff values)
          if (['father', 'mother', 'husband', 'wife', 'head'].includes(key)) {
            if (!fd[`${key}FnameLoc`] && n.firstNameLoc) {
              fd[`${key}FnameLoc`] = n.firstNameLoc;
              fd[`${key}MnameLoc`] = n.middleNameLoc || '';
              fd[`${key}LnameLoc`] = n.lastNameLoc || '';
            }
            if (!fd[`${key}FnameEng`] && n.firstNameEng) {
              fd[`${key}FnameEng`] = n.firstNameEng;
              fd[`${key}MnameEng`] = n.middleNameEng || '';
              fd[`${key}LnameEng`] = n.lastNameEng || '';
            }
            if (!fd[`${key}DobYearLoc`] && n.dobYearLoc) {
              fd[`${key}DobYearLoc`] = n.dobYearLoc;
              fd[`${key}DobMonthLoc`] = n.dobMonthLoc || '';
              fd[`${key}DobDayLoc`] = n.dobDayLoc || '';
            }
          }
          verifiedParts.push(`${label}: ${n.fullNameNe || n.fullNameEn}${n.dobBsRaw ? ` (DOB: ${n.dobBsRaw})` : ''}`);
        } else {
          missedParts.push(label);
        }
        return r;
      } catch (e) {
        results[key] = { ok: false, notFound: true, error: e.message };
        missedParts.push(label);
        return results[key];
      }
    };

    // VERIFY-ONLY: Never overwrite AI or user-typed form fields with CIMS data!
    if (svc === 'birth_registration' || svc === 'birth_copy') {
      if (fd.marriageRegNo) {
        try {
          const marDetail = await fetchMarriageDetailFromDonidcr(fd.marriageRegNo, settings);
          if (marDetail) {
            const fillIfBlank = (k) => { if (!fd[k] && marDetail[k]) fd[k] = marDetail[k]; };
            [
              'marriageYearLoc', 'marriageMonthLoc', 'marriageDayLoc',
              'gfatherFnameLoc', 'gfatherMnameLoc', 'gfatherLnameLoc',
              'gfatherFnameEng', 'gfatherMnameEng', 'gfatherLnameEng',
              'fatherFnameLoc', 'fatherMnameLoc', 'fatherLnameLoc',
              'fatherFnameEng', 'fatherMnameEng', 'fatherLnameEng',
              'fatherDobYearLoc', 'fatherDobMonthLoc', 'fatherDobDayLoc',
              'fatherCtzNo', 'fatherCtzIssueYearLoc', 'fatherCtzIssueMonthLoc', 'fatherCtzIssueDayLoc',
              'motherFnameLoc', 'motherMnameLoc', 'motherLnameLoc',
              'motherFnameEng', 'motherMnameEng', 'motherLnameEng',
              'motherDobYearLoc', 'motherDobMonthLoc', 'motherDobDayLoc',
              'motherCtzNo', 'motherCtzIssueYearLoc', 'motherCtzIssueMonthLoc', 'motherCtzIssueDayLoc'
            ].forEach(fillIfBlank);
            if (!fd.marriageDateBs && fd.marriageYearLoc && fd.marriageMonthLoc && fd.marriageDayLoc) {
              fd.marriageDateBs = `${fd.marriageYearLoc}-${fd.marriageMonthLoc}-${fd.marriageDayLoc}`;
            }
            verifiedParts.push(`Marriage #${fd.marriageRegNo}: ${[fd.fatherFnameLoc, fd.fatherLnameLoc].filter(Boolean).join(' ')} & ${[fd.motherFnameLoc, fd.motherLnameLoc].filter(Boolean).join(' ')}`);
          }
        } catch (marErr) {
          missedParts.push(`Marriage #${fd.marriageRegNo}`);
        }
      }
      if (fd.fatherCtzNo && mkDate(fd.fatherCtzIssueYearLoc, fd.fatherCtzIssueMonthLoc, fd.fatherCtzIssueDayLoc)) {
        await safeVerify('father', 'Father', {
          citizenshipNo: fd.fatherCtzNo,
          issueDateBs: mkDate(fd.fatherCtzIssueYearLoc, fd.fatherCtzIssueMonthLoc, fd.fatherCtzIssueDayLoc),
          issueDistrict: fd.fatherCtzIssueDistrictNp || settings.officeDistrictNp
        });
      }
      if (fd.motherCtzNo && mkDate(fd.motherCtzIssueYearLoc, fd.motherCtzIssueMonthLoc, fd.motherCtzIssueDayLoc)) {
        await safeVerify('mother', 'Mother', {
          citizenshipNo: fd.motherCtzNo,
          issueDateBs: mkDate(fd.motherCtzIssueYearLoc, fd.motherCtzIssueMonthLoc, fd.motherCtzIssueDayLoc),
          issueDistrict: fd.motherCtzIssueDistrictNp || settings.officeDistrictNp
        });
      }
    } else if (svc === 'marriage_registration') {
      if (fd.husbandCtzNo && mkDate(fd.husbandCtzIssueYearLoc, fd.husbandCtzIssueMonthLoc, fd.husbandCtzIssueDayLoc)) {
        await safeVerify('husband', 'Husband', {
          citizenshipNo: fd.husbandCtzNo,
          issueDateBs: mkDate(fd.husbandCtzIssueYearLoc, fd.husbandCtzIssueMonthLoc, fd.husbandCtzIssueDayLoc),
          issueDistrict: fd.husbandCtzIssueDistrictNp || settings.officeDistrictNp
        });
      }
      if (fd.wifeCtzNo && mkDate(fd.wifeCtzIssueYearLoc, fd.wifeCtzIssueMonthLoc, fd.wifeCtzIssueDayLoc)) {
        await safeVerify('wife', 'Wife', {
          citizenshipNo: fd.wifeCtzNo,
          issueDateBs: mkDate(fd.wifeCtzIssueYearLoc, fd.wifeCtzIssueMonthLoc, fd.wifeCtzIssueDayLoc),
          issueDistrict: fd.wifeCtzIssueDistrictNp || settings.officeDistrictNp
        });
      }
    } else if (svc === 'migration_registration') {
      if (fd.headCtzNo && mkDate(fd.headCtzIssueYearLoc, fd.headCtzIssueMonthLoc, fd.headCtzIssueDayLoc)) {
        await safeVerify('head', 'Household Head', {
          citizenshipNo: fd.headCtzNo,
          issueDateBs: mkDate(fd.headCtzIssueYearLoc, fd.headCtzIssueMonthLoc, fd.headCtzIssueDayLoc),
          issueDistrict: fd.headCtzIssueDistrictNp || settings.officeDistrictNp
        });
      }
    } else {
      await safeVerify('applicant', 'Applicant', {
        citizenshipNo: fd.citizenshipNo,
        issueDateBs: fd.issueDateBs,
        issueDistrict: fd.issueDistrictNp || settings.officeDistrictNp
      });
    }

    if (verifiedParts.length === 0) {
      return res.json({
        ok: false,
        notFound: true,
        results,
        message: 'CIMS returned no data for this citizenship. Your AI/user-typed details were NOT modified.'
      });
    }

    const missedMsg = missedParts.length > 0 ? ` · Not in CIMS: ${missedParts.join(', ')}` : '';
    fd.cimsVerified = true;
    fd.cimsCheck = results;
    fd.confidenceNotes = `✓ CIMS Check (Verify-Only, fields NOT overwritten): ${verifiedParts.join(' | ')}${missedMsg}`;
    const updated = updateSubmission(sub.id, { formData: fd, errorMessage: null });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({
      ok: true,
      results,
      message: `Verify-Only (no overwrite): ${verifiedParts.join(' | ')}${missedMsg}`,
      submission: toPublicSubmission(updated)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1-Shot Direct HTTP POST for Birth Registration (~0.8s-2.5s, skips slow form load)
app.post('/api/submissions/:id/donidcr-birth-direct', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : (sub.formData || {});
    updateSubmission(sub.id, { formData });

    const result = await submitDonidcrBirthDirect(formData, getSettings(), { dryRun: Boolean(req.body?.dryRun) });
    if (result.ok && !result.dryRun) {
      const updated = updateSubmission(sub.id, {
        status: 'printed',
        printedAt: new Date().toISOString(),
        printedOn: `DONIDCR Direct POST (${(result.elapsedMs / 1000).toFixed(1)}s)`,
        printMode: 'donidcr-direct',
        errorMessage: null
      });
      broadcast('submission_updated', toPublicSubmission(updated));
      return res.json({ ...result, submission: toPublicSubmission(updated) });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chained Marriage Registration (विवाह दर्ता) — submitForm=true uses zero-UI Direct HTTP POST!
app.post('/api/submissions/:id/donidcr-marriage', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : (sub.formData || {});
    updateSubmission(sub.id, { formData });

    const submitForm = Boolean(req.body?.submitForm);
    const result = submitForm
      ? await submitDonidcrMarriageDirect(formData, getSettings(), { dryRun: Boolean(req.body?.dryRun) })
      : await fillDonidcrMarriageForm(formData, getSettings(), { submitForm: false });
    const nextFormData = {
      ...formData,
      husbandBirthId: result.husbandBirthId || formData.husbandBirthId || '',
      wifeBirthId: result.wifeBirthId || formData.wifeBirthId || ''
    };
    const updated = updateSubmission(sub.id, {
      formData: nextFormData,
      status: result.ok && !result.dryRun ? 'printed' : sub.status,
      printedAt: result.ok && !result.dryRun ? new Date().toISOString() : sub.printedAt,
      printedOn: result.submitted
        ? `DONIDCR Marriage Direct POST (${((result.elapsedMs || 0) / 1000).toFixed(1)}s)`
        : 'DONIDCR Marriage (Auto-Filled)',
      printMode: result.submitted ? 'donidcr-marriage-direct' : 'donidcr-marriage',
      errorMessage: null
    });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({ ...result, submission: toPublicSubmission(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Explicit 1-Shot Direct Marriage Registration endpoint
app.post('/api/submissions/:id/donidcr-marriage-direct', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : (sub.formData || {});
    updateSubmission(sub.id, { formData });

    const result = await submitDonidcrMarriageDirect(formData, getSettings(), { dryRun: Boolean(req.body?.dryRun) });
    const nextFormData = {
      ...formData,
      husbandBirthId: result.husbandBirthId || formData.husbandBirthId || '',
      wifeBirthId: result.wifeBirthId || formData.wifeBirthId || ''
    };
    const updated = updateSubmission(sub.id, {
      formData: nextFormData,
      status: result.ok && !result.dryRun ? 'printed' : sub.status,
      printedAt: result.ok && !result.dryRun ? new Date().toISOString() : sub.printedAt,
      printedOn: result.ok ? `DONIDCR Marriage Direct POST (${((result.elapsedMs || 0) / 1000).toFixed(1)}s)` : sub.printedOn,
      printMode: 'donidcr-marriage-direct',
      errorMessage: null
    });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({ ...result, submission: toPublicSubmission(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1-Shot Direct Migration Registration (बसाइँ सराइ दर्ता — Birth-first + Direct POST)
app.post('/api/submissions/:id/donidcr-migration-direct', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : (sub.formData || {});
    updateSubmission(sub.id, { formData });

    const result = await submitDonidcrMigrationDirect(formData, getSettings(), { dryRun: Boolean(req.body?.dryRun) });
    const nextFormData = {
      ...formData,
      headBirthId: result.headBirthId || formData.headBirthId || ''
    };
    const updated = updateSubmission(sub.id, {
      formData: nextFormData,
      status: result.ok && !result.dryRun ? 'printed' : sub.status,
      printedAt: result.ok && !result.dryRun ? new Date().toISOString() : sub.printedAt,
      printedOn: result.ok ? `DONIDCR Migration Direct POST (${((result.elapsedMs || 0) / 1000).toFixed(1)}s)` : sub.printedOn,
      printMode: 'donidcr-migration-direct',
      errorMessage: null
    });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({ ...result, submission: toPublicSubmission(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/submissions/:id/autofill-donidcr', async (req, res) => {
  try {
    const sub = getSubmissionById(req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    const formData = req.body?.formData ? { ...(sub.formData || {}), ...req.body.formData } : (sub.formData || {});
    updateSubmission(sub.id, { formData });

    const result = await fillDonidcrBirthForm(formData, getSettings());
    const updated = updateSubmission(sub.id, {
      status: 'printed',
      printedAt: new Date().toISOString(),
      printedOn: 'DONIDCR Portal (Auto-Filled)',
      printMode: 'donidcr',
      errorMessage: null
    });
    broadcast('submission_updated', toPublicSubmission(updated));
    res.json({ ok: true, ...result, submission: toPublicSubmission(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// MultiTechSys NPS (Official Municipality Online Chalani) APIs
app.get('/api/multitechsys/status', (req, res) => {
  const s = getSettings();
  res.json({
    configured: Boolean(s.mtsUsername && s.mtsPassword),
    username: s.mtsUsername || ''
  });
});

app.post('/api/multitechsys/preview', async (req, res) => {
  try {
    const result = await previewMtsChalani(getSettings(), req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/multitechsys/submit', async (req, res) => {
  try {
    const result = await submitMtsChalani(getSettings(), req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/multitechsys/list', async (req, res) => {
  try {
    const result = await listMtsChalanis(getSettings(), req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/multitechsys/edit/:id', async (req, res) => {
  try {
    const result = await getMtsChalaniForEdit(getSettings(), req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/multitechsys/print/:id', async (req, res) => {
  try {
    const s = getSettings();
    const sigName = req.query.signatoryName || s.wardChairNameNp || '';
    const result = await printMtsChalaniById(s, req.params.id, sigName);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/multitechsys/open-browser', async (req, res) => {
  try {
    const result = await openAndAutoLoginMtsBrowser(getSettings());
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/multitechsys/recommendations/list', async (req, res) => {
  try {
    const result = await listMtsRecommendations(getSettings(), req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/multitechsys/recommendations/edit/:id', async (req, res) => {
  try {
    const result = await getMtsRecommendationForEdit(getSettings(), req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/multitechsys/recommendations/save', async (req, res) => {
  try {
    const s = getSettings();
    const body = { ...(req.body || {}) };
    if (!body.signatoryName && s.wardChairNameNp) {
      body.signatoryName = s.wardChairNameNp;
    }
    const result = await saveMtsRecommendation(s, body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/multitechsys/recommendations/print/:id', async (req, res) => {
  try {
    const s = getSettings();
    const sigName = req.query.signatoryName || s.wardChairNameNp || '';
    const result = await printMtsRecommendationById(s, req.params.id, sigName);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete submission
app.delete('/api/submissions/:id', (req, res) => {
  const ok = deleteSubmission(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Submission not found' });
  broadcast('submission_deleted', { id: req.params.id });
  res.json({ ok: true });
});

const settings = getSettings();
const PORT = process.env.PORT || settings.port || 3847;

function startOfficeFirebaseSync() {
  return startFirebaseQueueListener({
    getDbUrl: () => getSettings().firebaseDbUrl || DEFAULT_FIREBASE_DB_URL,
    uploadsDir: UPLOADS_DIR,
    onStatusChange: (st) => broadcast('firebase_sync_updated', st),
    onSubmissionReceived: async ({
      shortRef,
      serviceType,
      phone,
      extraInputs,
      frontImagePath,
      backImagePath,
      supportingImagePath,
      parentsImagePath,
      familyDocPaths,
      photocopyPaths
    }) => {
      const id = uuidv4();
      const tokenNumber = getNextTokenNumber();
      const submission = {
        id,
        tokenNumber,
        shortRef: shortRef || ('W2-' + id.slice(0, 4).toUpperCase()),
        serviceType,
        serviceTitleNp: getServiceById(serviceType).titleNp,
        status: serviceType === 'photocopy' ? 'printing' : 'analyzing',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        frontImagePath: frontImagePath || null,
        backImagePath: backImagePath || null,
        supportingImagePath: supportingImagePath || null,
        parentsImagePath: parentsImagePath || null,
        familyDocPaths: familyDocPaths || [],
        photocopyPaths: photocopyPaths || [],
        userHints: {
          serviceType,
          phone: (phone || '').trim(),
          reason: (extraInputs?.reason || 'हराएको').trim(),
          extraInputs: extraInputs || {}
        },
        formData: null,
        pdfPath: null,
        printedAt: null,
        printedOn: null,
        printCount: 0,
        errorMessage: null,
        source: 'firebase_cloud'
      };
      addSubmission(submission);
      broadcast('submission_created', toPublicSubmission(submission));
      setImmediate(() => processSubmission(id));
      return submission;
    }
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLocalLanIp();
  console.log('============================================================');
  console.log('  Citizenship QR Upload & AI Auto-Print System Running!');
  console.log('============================================================');
  console.log(`  Office Dashboard : http://localhost:${PORT}`);
  console.log(`  QR Wall Poster   : http://localhost:${PORT}/poster`);
  console.log(`  Local Wi-Fi URL  : http://${lanIp}:${PORT}/upload`);
  console.log(`  Permanent Wall QR: ${PERMANENT_PUBLIC_URL} (24/7 Firebase Cloud Queue)`);
  console.log('============================================================');

  // Auto-start Firebase Cloud Queue listener (works independently on ANY staff PC, no tunnel needed!)
  startOfficeFirebaseSync();

  // Recover any submissions left stuck in 'analyzing' from before a restart/timeout
  const stuck = getSubmissions().filter((s) => s.status === 'analyzing');
  for (const s of stuck) {
    setImmediate(() => processSubmission(s.id));
  }
});
