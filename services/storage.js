const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = path.join(__dirname, '..', 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PDFS_DIR = path.join(DATA_DIR, 'pdfs');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const SUBMISSIONS_PATH = path.join(DATA_DIR, 'submissions.json');

function ensureDirs() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, PDFS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

const DEFAULT_SETTINGS = {
  aiProvider: 'gemini', // 'gemini' | 'openai' | 'demo'
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  openaiApiKey: '',
  openaiModel: 'gpt-4o',
  autoPrint: false, // false = Review before printing, true = Auto-print directly
  showPhotocopyOnClient: true, // toggle whether Photocopy button appears on client /upload UI
  clientAiAutoFill: true, // toggle whether AI auto-fills Step 3 form on client when moving from Upload -> Step 3
  printerName: '',
  officeNameNp: 'जिल्ला प्रशासन कार्यालय',
  officeDistrictNp: 'सुनसरी',
  municipalityNameNp: 'इनरुवा नगरपालिका',
  municipalityNameEn: 'INARUWA MUNICIPALITY',
  wardNoNp: '२',
  wardNoEn: '2',
  provinceNameNp: 'कोशी प्रदेश, नेपाल',
  provinceNameEn: 'Koshi Province, Nepal',
  fiscalYearNp: '२०८३/०८४',
  usePreprintedLetterhead: false,
  wardChairNameNp: 'विश्वनाथ ठाकुर',
  wardChairNameEn: 'Bishwanath Thakur',
  wardChairTitleNp: 'वडा अध्यक्ष',
  wardChairTitleEn: 'Ward Chairman',
  wardSignatories: [
    {
      id: 'chair-1',
      role: 'chair',
      nameNp: 'विश्वनाथ ठाकुर',
      nameEn: 'Bishwanath Thakur'
    },
    {
      id: 'member-1',
      role: 'member',
      nameNp: 'बिरेन्द्र कुमार मेहता',
      nameEn: 'Birendra Kumar Mehta'
    }
  ],
  frequentReceivers: [
    {
      id: 'rec-1',
      post: '',
      office: 'जिल्ला प्रशासन कार्यालय',
      address: 'इनरुवा, सुनसरी'
    },
    {
      id: 'rec-2',
      post: '',
      office: 'इनरुवा नगरपालिका, नगर कार्यपालिकाको कार्यालय',
      address: 'इनरुवा, सुनसरी'
    },
    {
      id: 'rec-3',
      post: '',
      office: 'भूमिसुधार तथा मालपोत कार्यालय',
      address: 'इनरुवा, सुनसरी'
    }
  ],
  defaultApplicationDateBs: '',
  publicBaseUrl: '',
  wifiName: '',
  wifiPassword: '',
  donidcrUsername: '',
  donidcrPassword: '',
  mtsUsername: '',
  mtsPassword: '',
  port: 3847
};

function getSettings() {
  ensureDirs();
  if (!fs.existsSync(SETTINGS_PATH)) {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(DEFAULT_SETTINGS, null, 2), 'utf8');
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = fs.readFileSync(SETTINGS_PATH, 'utf8');
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(partial) {
  ensureDirs();
  const current = getSettings();
  const merged = { ...current, ...partial };
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

function getSubmissions() {
  ensureDirs();
  if (!fs.existsSync(SUBMISSIONS_PATH)) {
    fs.writeFileSync(SUBMISSIONS_PATH, '[]', 'utf8');
    return [];
  }
  try {
    const raw = fs.readFileSync(SUBMISSIONS_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function saveSubmissions(list) {
  ensureDirs();
  fs.writeFileSync(SUBMISSIONS_PATH, JSON.stringify(list, null, 2), 'utf8');
}

function addSubmission(sub) {
  const list = getSubmissions();
  list.unshift(sub);
  saveSubmissions(list);
  return sub;
}

function updateSubmission(id, patch) {
  const list = getSubmissions();
  const idx = list.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], ...patch, updatedAt: new Date().toISOString() };
  saveSubmissions(list);
  return list[idx];
}

function getSubmissionById(id) {
  return getSubmissions().find((s) => s.id === id) || null;
}

function deleteSubmission(id) {
  const list = getSubmissions();
  const target = list.find((s) => s.id === id);
  if (!target) return false;
  const remaining = list.filter((s) => s.id !== id);
  saveSubmissions(remaining);
  // Clean up files best-effort
  for (const file of [target.frontImagePath, target.backImagePath, target.supportingImagePath, target.pdfPath]) {
    if (file && fs.existsSync(file)) {
      try { fs.unlinkSync(file); } catch {}
    }
  }
  return true;
}

function getNextTokenNumber() {
  const list = getSubmissions();
  const max = list.reduce((acc, s) => Math.max(acc, s.tokenNumber || 0), 0);
  return max + 1;
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        const score =
          name.toLowerCase().includes('wi-fi') || name.toLowerCase().includes('wlan') ? 3 :
          name.toLowerCase().includes('ethernet') ? 2 :
          net.address.startsWith('192.168.') ? 1 : 0;
        candidates.push({ address: net.address, name, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.length > 0 ? candidates[0].address : '127.0.0.1';
}

module.exports = {
  DATA_DIR,
  UPLOADS_DIR,
  PDFS_DIR,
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
};
