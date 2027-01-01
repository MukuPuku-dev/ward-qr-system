const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const {
  nepaliToAsciiDigits,
  inferDemographics,
  bsToAd,
  todayBsApprox,
  computeFiscalYearFromBs,
  districtNameToCode,
  mapGenderToCd,
  mapBirthSiteToCd,
  mapBirthHelperToCd,
  mapBirthProcessToCd,
  mapReligionToCd,
  mapEducationToCd
} = require('./smartDefaults');
const {
  buildLocalPersonKeys,
  lookupBirthCache,
  saveBirthCache
} = require('./birthIdCache');

const DEBUG_PORT = 9222;
const DEBUG_BASE = `http://127.0.0.1:${DEBUG_PORT}`;
const PROFILE_DIR = path.join(os.homedir(), '.donidcr-debug-profile');

const BROWSER_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

function findBrowserExe() {
  for (const p of BROWSER_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function getDebugTargets() {
  try {
    const res = await fetch(`${DEBUG_BASE}/json`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function isTabLoggedIn(wsUrl) {
  if (!wsUrl) return false;
  try {
    return Boolean(await evalInTab(wsUrl, `Array.from(document.querySelectorAll('a')).some(a => /लग आउट|logout/i.test(a.textContent || ''))`));
  } catch {
    return false;
  }
}

async function getDonidcrStatus() {
  const targets = await getDebugTargets();
  if (targets.length === 0) {
    return {
      browserConnected: false,
      donidcrOpen: false,
      loggedIn: false,
      onBirthForm: false,
      onMarriageForm: false,
      currentUrl: null,
      message: 'Debug browser is not open. Click "Open & Login DONIDCR" to start.'
    };
  }
  const pageTargets = targets.filter((t) => t.type === 'page');
  const donidcrTab = pageTargets.find((t) => (t.url || '').includes('online.donidcr.gov.np'));
  if (!donidcrTab) {
    return {
      browserConnected: true,
      donidcrOpen: false,
      loggedIn: false,
      onBirthForm: false,
      onMarriageForm: false,
      currentUrl: pageTargets[0]?.url || null,
      message: 'Debug browser is open, but online.donidcr.gov.np tab was not found.'
    };
  }
  const url = donidcrTab.url || '';
  const loggedIn = await isTabLoggedIn(donidcrTab.webSocketDebuggerUrl);
  const onBirthForm = loggedIn && /BirthRegistrationMain\/BirthRegistrationMain/i.test(url);
  const onMarriageForm = loggedIn && /MarriageRegistrationMain\/MarriageRegistrationMain/i.test(url);
  return {
    browserConnected: true,
    donidcrOpen: true,
    loggedIn,
    onBirthForm,
    onMarriageForm,
    currentUrl: url,
    targetId: donidcrTab.id,
    wsUrl: donidcrTab.webSocketDebuggerUrl,
    message: !loggedIn
      ? 'DONIDCR is on Login page (not logged in yet). Click to auto-login.'
      : onBirthForm
        ? 'Logged In & Ready on Birth Registration Form!'
        : onMarriageForm
          ? 'Logged In & Ready on Marriage Registration Form!'
          : 'Logged In to DONIDCR (ready for CIMS, 1-Click Birth, Backlog & Marriage).'
  };
}

async function openDonidcrTabInExistingBrowser(url = 'https://online.donidcr.gov.np/') {
  const endpoint = `${DEBUG_BASE}/json/new?${url}`;
  try {
    let res = await fetch(endpoint, { method: 'PUT', signal: AbortSignal.timeout(4000) });
    if (!res.ok) {
      res = await fetch(endpoint, { method: 'GET', signal: AbortSignal.timeout(4000) });
    }
    if (res.ok) {
      const target = await res.json();
      if (target?.id) {
        try { await fetch(`${DEBUG_BASE}/json/activate/${target.id}`); } catch {}
      }
      return { launched: true, openedInExisting: true, targetId: target?.id || null, debugPort: DEBUG_PORT };
    }
  } catch {}
  return { launched: false, openedInExisting: false, debugPort: DEBUG_PORT };
}

async function launchOrOpenDonidcrBrowser() {
  const status = await getDonidcrStatus();
  if (status.browserConnected && status.donidcrOpen) {
    await bringDonidcrTabToFront(status);
    return { launched: true, alreadyOpen: true, debugPort: DEBUG_PORT };
  }
  if (status.browserConnected && !status.donidcrOpen) {
    const opened = await openDonidcrTabInExistingBrowser('https://online.donidcr.gov.np/');
    if (opened.launched) return opened;
  }
  return launchDebugBrowser();
}

function launchDebugBrowser() {
  const exe = findBrowserExe();
  if (!exe) {
    throw new Error('Google Chrome or Microsoft Edge was not found on this PC.');
  }
  if (!fs.existsSync(PROFILE_DIR)) {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
  }
  const helperVbs = path.join(__dirname, '..', 'scripts', 'open-donidcr.vbs');
  const child = spawn('wscript.exe', ['//nologo', helperVbs], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.unref();
  return { launched: true, browser: path.basename(exe), debugPort: DEBUG_PORT };
}

function cdpSend(wsUrl, method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!wsUrl || typeof wsUrl !== 'string' || !wsUrl.startsWith('ws')) {
      return reject(new Error(`Invalid CDP WebSocket URL for ${method}`));
    }
    const ws = new WebSocket(wsUrl);
    const reqId = 1;
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`CDP timeout on ${method}`));
    }, 15000);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: reqId, method, params }));
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === reqId) {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
          else resolve(msg.result);
        }
      } catch {}
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(new Error('Failed to connect to Chrome/Edge Debug WebSocket: ' + (err.message || 'error')));
    });
  });
}

async function evalInTab(wsUrl, expression) {
  const res = await cdpSend(wsUrl, 'Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (res?.exceptionDetails) {
    throw new Error(res.exceptionDetails.text || 'Page script error');
  }
  return res?.result?.value;
}

const bsToAdServerCache = new Map();
const vdcMunListCache = new Map();

const MONTH_NAME_TO_MM = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12'
};

function parseDonidcrEnglishDate(str) {
  const raw = String(str || '').trim();
  if (!raw) return null;
  const parts = raw.split(/[-/\s]+/).filter(Boolean);
  if (parts.length < 3) return null;
  // Format from /Home/ChangeDateToEnglish: "DD-MonthName-YYYY" (e.g. "04-September-2025")
  const day = nepaliToAsciiDigits(parts[0]).padStart(2, '0');
  const monRaw = parts[1].toLowerCase();
  const month = MONTH_NAME_TO_MM[monRaw] || (/^\d{1,2}$/.test(monRaw) ? monRaw.padStart(2, '0') : '');
  const year = nepaliToAsciiDigits(parts[2]);
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day)) return null;
  return { year, month, day };
}

// Official DONIDCR server BS -> AD batch converter (/Home/ChangeDateToEnglish?id=YYYY-MM-DD)
// Matches pressing Tab in DONIDCR forms 100% identically! Falls back to local bsToAd() only if offline.
async function resolveBsDatesViaDonidcr(wsUrl, bsMap = {}) {
  const out = {};
  const toFetch = new Set();
  const normKeys = {};

  for (const [k, dt] of Object.entries(bsMap)) {
    const y = nepaliToAsciiDigits(String(dt?.y || '').trim());
    const m = nepaliToAsciiDigits(String(dt?.m || '').trim());
    const d = nepaliToAsciiDigits(String(dt?.d || '').trim());
    if (!y || !m || !d) {
      out[k] = { year: '', month: '', day: '' };
      continue;
    }
    const bsKey = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    normKeys[k] = { bsKey, y, m: m.padStart(2, '0'), d: d.padStart(2, '0') };
    if (bsToAdServerCache.has(bsKey)) {
      out[k] = bsToAdServerCache.get(bsKey);
    } else {
      toFetch.add(bsKey);
    }
  }

  if (wsUrl && toFetch.size > 0) {
    try {
      const uniqueDates = Array.from(toFetch);
      const fetched = await evalInTab(wsUrl, `(async () => {
        const list = ${JSON.stringify(uniqueDates)};
        const pairs = await Promise.all(list.map(async (bs) => {
          try {
            const r = await fetch('/Home/ChangeDateToEnglish?id=' + encodeURIComponent(bs), {
              method: 'POST',
              credentials: 'include',
              headers: { 'X-Requested-With': 'XMLHttpRequest' }
            });
            const j = await r.json();
            return [bs, j && j.newEnglishDate ? String(j.newEnglishDate) : ''];
          } catch {
            return [bs, ''];
          }
        }));
        return Object.fromEntries(pairs);
      })()`);
      if (fetched && typeof fetched === 'object') {
        for (const [bsKey, engStr] of Object.entries(fetched)) {
          const parsed = parseDonidcrEnglishDate(engStr);
          if (parsed) bsToAdServerCache.set(bsKey, parsed);
        }
      }
    } catch (err) {
      console.warn('[DONIDCR ChangeDateToEnglish fallback]:', err.message);
    }
  }

  for (const [k, info] of Object.entries(normKeys)) {
    if (!out[k]) {
      out[k] = bsToAdServerCache.get(info.bsKey) || bsToAd(info.y, info.m, info.d);
    }
  }
  return out;
}

// Resolve DONIDCR VDC/Municipality code (e.g. "10-100" for Itahari, "10-102" for Inaruwa) via /Common/FillVDCMun
async function resolveVdcMunCodeViaDonidcr(wsUrl, districtCd, munName, fallback = '') {
  const cleanName = String(munName || '').trim();
  if (/^\d{1,2}-\d{2,4}$/.test(cleanName)) return cleanName;
  const dist = String(districtCd || '').trim();
  if (!dist || !cleanName || !wsUrl) return fallback;

  let options = vdcMunListCache.get(dist);
  if (!options) {
    try {
      const raw = await evalInTab(wsUrl, `(async () => {
        const r = await fetch('/Common/FillVDCMun?isPopup=false&districtDefCd=' + encodeURIComponent(${JSON.stringify(dist)}), {
          method: 'GET',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' }
        });
        const txt = await r.text();
        try { return JSON.parse(txt); } catch { return txt; }
      })()`);
      if (Array.isArray(raw)) {
        options = raw.map((o) => ({
          v: String(o.Value ?? o.value ?? o.VDC_MUN_CD ?? o.Id ?? '').trim(),
          t: String(o.Text ?? o.text ?? o.DESC_LOC ?? o.Name ?? '').trim()
        })).filter((o) => o.v);
      } else if (typeof raw === 'string') {
        const matches = [...raw.matchAll(/<option[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/gi)];
        options = matches.map((m) => ({ v: m[1].trim(), t: m[2].trim() })).filter((o) => o.v);
      }
      if (Array.isArray(options) && options.length > 0) {
        vdcMunListCache.set(dist, options);
      }
    } catch {}
  }

  if (!Array.isArray(options) || options.length === 0) return fallback;
  const norm = (str) => String(str || '')
    .toLowerCase()
    .replace(/उपमहानगरपालिका|महानगरपालिका|नगरपालिका|गाउँपालिका|गा\.पा\.|न\.पा\.|municipality|sub-metropolitan|metropolitan|rural/gi, '')
    .replace(/[ईइ]/g, 'इ')
    .replace(/[ऊउ]/g, 'उ')
    .replace(/[शषस]/g, 'स')
    .replace(/[\s\-.,\d०-९]+/g, '')
    .trim();

  const needle = norm(cleanName);
  if (!needle) return fallback;
  const exact = options.find((o) => norm(o.t) === needle);
  if (exact) return exact.v;
  const partial = options.find((o) => {
    const nt = norm(o.t);
    return nt && (nt.includes(needle) || needle.includes(nt));
  });
  return partial ? partial.v : fallback;
}

function splitBsDateFallback(str) {
  const ascii = nepaliToAsciiDigits(String(str || '').trim());
  const m = ascii.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return { y: '', m: '', d: '' };
  return { y: m[1], m: m[2].padStart(2, '0'), d: m[3].padStart(2, '0') };
}

function normalizeBirthFormData(raw = {}) {
  const d = { ...raw };
  const cDob = splitBsDateFallback(d.childDobBs);
  if (!String(d.birthYearLoc || '').trim() && cDob.y) d.birthYearLoc = cDob.y;
  if (!String(d.birthMonthLoc || '').trim() && cDob.m) d.birthMonthLoc = cDob.m;
  if (!String(d.birthDayLoc || '').trim() && cDob.d) d.birthDayLoc = cDob.d;

  const mDob = splitBsDateFallback(d.marriageDateBs);
  if (!String(d.marriageYearLoc || '').trim() && mDob.y) d.marriageYearLoc = mDob.y;
  if (!String(d.marriageMonthLoc || '').trim() && mDob.m) d.marriageMonthLoc = mDob.m;
  if (!String(d.marriageDayLoc || '').trim() && mDob.d) d.marriageDayLoc = mDob.d;

  if (!String(d.genderNp || '').trim() && d.childGender) d.genderNp = d.childGender;
  return d;
}

function buildBirthFillScript(rawFormData, precomputedAdOverride = null) {
  const formData = normalizeBirthFormData(rawFormData || {});
  const precomputedAd = precomputedAdOverride || {
    birth: bsToAd(formData.birthYearLoc, formData.birthMonthLoc, formData.birthDayLoc),
    marriage: bsToAd(formData.marriageYearLoc, formData.marriageMonthLoc, formData.marriageDayLoc),
    fatherDob: bsToAd(
      formData.fatherDobYearLoc || '2025',
      formData.fatherDobMonthLoc || (formData.fatherDobYearLoc ? '01' : '12'),
      formData.fatherDobDayLoc || (formData.fatherDobYearLoc ? '01' : '30')
    ),
    fatherCtz: bsToAd(formData.fatherCtzIssueYearLoc, formData.fatherCtzIssueMonthLoc, formData.fatherCtzIssueDayLoc),
    motherDob: bsToAd(
      formData.motherDobYearLoc || '2030',
      formData.motherDobMonthLoc || '01',
      formData.motherDobDayLoc || (formData.motherDobYearLoc ? '01' : '02')
    ),
    motherCtz: bsToAd(formData.motherCtzIssueYearLoc, formData.motherCtzIssueMonthLoc, formData.motherCtzIssueDayLoc),
    regdt: bsToAd(formData.regdtYearLoc, formData.regdtMonthLoc, formData.regdtDayLoc)
  };
  const payloadJson = JSON.stringify(formData);
  const adJson = JSON.stringify(precomputedAd);
  return `(async function() {
    const d = ${payloadJson};
    const adMap = ${adJson};
    const filled = [];
    const missing = [];

    function highlight(el) {
      if (!el) return;
      el.style.transition = 'background-color 0.4s';
      el.style.backgroundColor = '#dcfce7';
      setTimeout(() => { el.style.backgroundColor = ''; }, 3500);
    }

    function setVal(id, val) {
      const v = String(val || '').trim();
      if (!v) return false;
      const el = document.getElementById(id);
      if (!el || el.disabled) return false;
      el.focus();
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.$j) {
        try { window.$j(el).val(v).trigger('change'); } catch(e) {}
      }
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      highlight(el);
      filled.push(id);
      return true;
    }

    function toAscii(str) {
      const m = { '०':'0','१':'1','२':'2','३':'3','४':'4','५':'5','६':'6','७':'7','८':'8','९':'9' };
      return String(str || '').replace(/[०-९]/g, ch => m[ch] || ch);
    }

    function setBsDate(yId, mId, dId, y, m, day, exactAd, adYId, adMId, adDId) {
      if (!y || !m || !day) return false;
      const ys = toAscii(y).trim();
      const ms = toAscii(m).trim().padStart(2, '0');
      const ds = toAscii(day).trim().padStart(2, '0');

      const yEl = document.getElementById(yId);
      const mEl = document.getElementById(mId);
      const dEl = document.getElementById(dId);
      if (!yEl || !mEl || !dEl || yEl.disabled || mEl.disabled || dEl.disabled) return false;

      const yAdId = adYId || yId.replace(/YearLoc$|YrLoc$/, 'Year');
      const mAdId = adMId || mId.replace(/MonthLoc$|MonLoc$/, 'Month');
      const dAdId = adDId || dId.replace(/DayLoc$/, 'Day');
      const yAdEl = document.getElementById(yAdId);
      const mAdEl = document.getElementById(mAdId);
      const dAdEl = document.getElementById(dAdId);

      // Set exact BS values cleanly
      yEl.value = ys;
      mEl.value = ms;
      dEl.value = ds;
      highlight(yEl);
      highlight(mEl);
      highlight(dEl);
      filled.push(yId, mId, dId);

      // If we already resolved exact AD from DONIDCR's /Home/ChangeDateToEnglish, set AD directly (no race, no reverse AD->BS!)
      if (exactAd && exactAd.year && exactAd.month && exactAd.day) {
        if (yAdEl) { yAdEl.value = exactAd.year; highlight(yAdEl); }
        if (mAdEl) { mAdEl.value = exactAd.month; highlight(mAdEl); }
        if (dAdEl) { dAdEl.value = exactAd.day; highlight(dAdEl); }
      } else {
        // Fallback: trigger DONIDCR's native .date1LOC change handler (same as pressing Tab)
        if (yAdEl) yAdEl.value = '';
        if (mAdEl) mAdEl.value = '';
        if (dAdEl) dAdEl.value = '';
        dEl.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.$j) {
          try { window.$j(dEl).val(ds).trigger('change'); } catch(e) {}
        }
      }
      return true;
    }

    function selectOption(selectId, textOrVal, fallbackVal) {
      const sel = document.getElementById(selectId);
      if (!sel || sel.disabled) return false;
      const needle = String(textOrVal || '').trim().toLowerCase();
      let matchedVal = '';
      if (needle) {
        // Exact value or text match first
        for (const opt of sel.options) {
          const ov = String(opt.value || '').trim().toLowerCase();
          const ot = String(opt.text || '').trim().toLowerCase();
          if (ov === needle || ot === needle) {
            matchedVal = opt.value;
            break;
          }
        }
        // Partial text match
        if (!matchedVal) {
          for (const opt of sel.options) {
            const ot = String(opt.text || '').trim().toLowerCase();
            if (ot && (ot.includes(needle) || needle.includes(ot))) {
              matchedVal = opt.value;
              break;
            }
          }
        }
      }
      if (!matchedVal && fallbackVal !== undefined) matchedVal = String(fallbackVal);
      if (!matchedVal) return false;

      sel.value = matchedVal;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.$j) {
        try { window.$j(sel).val(matchedVal).trigger('change'); } catch(e) {}
      }
      // Sync paired friend code input
      const friendId = sel.getAttribute('friend');
      if (friendId) {
        const friendEl = document.getElementById(friendId);
        if (friendEl) {
          friendEl.value = matchedVal;
          highlight(friendEl);
        }
      }
      highlight(sel);
      filled.push(selectId);
      return true;
    }

    // Verify we are on the Birth Registration Form
    if (!document.getElementById('firstNameLoc')) {
      return { ok: false, notOnForm: true, url: location.href };
    }

    // 1. Child Details (Compulsory)
    setVal('firstNameLoc', d.firstNameLoc);
    setVal('middleNameLoc', d.middleNameLoc);
    setVal('lastNameLoc', d.lastNameLoc);
    setVal('firstNameEng', d.firstNameEng);
    setVal('middleNameEng', d.middleNameEng);
    setVal('lastNameEng', d.lastNameEng);
    setBsDate('birthYearLoc', 'birthMonthLoc', 'birthDayLoc', d.birthYearLoc, d.birthMonthLoc, d.birthDayLoc, adMap.birth);

    selectOption('ddl_BirthSite', d.birthSiteNp || 'अस्पताल', '1');
    const birthAddrLoc = d.hospitalNameLoc || d.birthAddressLoc || 'नेपाल';
    const birthAddrEng = d.hospitalNameEng || d.birthAddressEng || 'Nepal';
    setVal('BirthAddressLoc', birthAddrLoc);
    setVal('BirthAddressEng', birthAddrEng);
    if ((d.birthSiteNp || 'अस्पताल').includes('अस्पताल')) {
      setTimeout(() => {
        setVal('txtHospitalLoc', birthAddrLoc);
        setVal('txtHospitalEng', birthAddrEng);
      }, 150);
    }
    selectOption('ddl_BirthHelper', d.birthHelperNp || 'डाक्टर', '4');
    selectOption('ddl_BirthProcess', d.birthProcessNp || 'सामान्य', '1');
    selectOption('ddl_Gender', d.genderNp || d.childGender || 'पुरूष', '1');
    selectOption('ddl_Caste', d.casteNp || 'कोइरी/कुशवाहा', '0');
    selectOption('ddl_BirthType', d.birthTypeNp || 'एकल', '1');

    // 2. Parents' Marriage Registration (Optional — only if provided)
    if (d.marriageRegNo) setVal('marriageRegNo', d.marriageRegNo);
    if (d.marriageYearLoc && d.marriageMonthLoc && d.marriageDayLoc) {
      setBsDate('marriageYearLoc', 'marriageMonthLoc', 'marriageDayLoc', d.marriageYearLoc, d.marriageMonthLoc, d.marriageDayLoc, adMap.marriage);
    }

    // 2b. Grandfather (Optional but helpful)
    setVal('gfatherFnameLoc', d.gfatherFnameLoc);
    setVal('gfatherMnameLoc', d.gfatherMnameLoc);
    setVal('gfatherLnameLoc', d.gfatherLnameLoc);
    setVal('gfatherFnameEng', d.gfatherFnameEng);
    setVal('gfatherMnameEng', d.gfatherMnameEng);
    setVal('gfatherLnameEng', d.gfatherLnameEng);

    // 3. Father (Compulsory)
    setVal('fatherFnameLoc', d.fatherFnameLoc);
    setVal('fatherMnameLoc', d.fatherMnameLoc);
    setVal('fatherLnameLoc', d.fatherLnameLoc);
    setVal('fatherFnameEng', d.fatherFnameEng);
    setVal('fatherMnameEng', d.fatherMnameEng);
    setVal('fatherLnameEng', d.fatherLnameEng);
    setBsDate(
      'fatherDobYearLoc', 'fatherDobMonthLoc', 'fatherDobDayLoc',
      d.fatherDobYearLoc || '2025', d.fatherDobMonthLoc || (d.fatherDobYearLoc ? '01' : '12'), d.fatherDobDayLoc || (d.fatherDobYearLoc ? '01' : '30'),
      adMap.fatherDob
    );
    selectOption('ddl_EducationFather', d.fatherEducationNp || 'साक्षर', '21');
    selectOption('ddl_ReligionFather', d.fatherReligionNp || d.religionNp || 'हिन्दू', '1');
    selectOption('ddl_FatherCaste', d.fatherCasteNp || d.casteNp || 'कोइरी/कुशवाहा', '0');
    if (d.fatherCtzNo) {
      setVal('fatherCtzNo', d.fatherCtzNo);
      setBsDate('fatherCtzIssueYearLoc', 'fatherCtzIssueMonthLoc', 'fatherCtzIssueDayLoc', d.fatherCtzIssueYearLoc, d.fatherCtzIssueMonthLoc, d.fatherCtzIssueDayLoc, adMap.fatherCtz);
      selectOption('ddl_DistrictsIssueFather', d.fatherCtzIssueDistrictNp || 'सुनसरी', '10');
    }

    // 4. Mother (Compulsory)
    setVal('motherFnameLoc', d.motherFnameLoc);
    setVal('motherMnameLoc', d.motherMnameLoc);
    setVal('motherLnameLoc', d.motherLnameLoc);
    setVal('motherFnameEng', d.motherFnameEng);
    setVal('motherMnameEng', d.motherMnameEng);
    setVal('motherLnameEng', d.motherLnameEng);
    setBsDate(
      'motherDobYearLoc', 'motherDobMonthLoc', 'motherDobDayLoc',
      d.motherDobYearLoc || '2030', d.motherDobMonthLoc || '01', d.motherDobDayLoc || (d.motherDobYearLoc ? '01' : '02'),
      adMap.motherDob
    );
    selectOption('ddl_EducationMother', d.motherEducationNp || 'साक्षर', '21');
    selectOption('ddl_ReligionMother', d.motherReligionNp || d.religionNp || 'हिन्दू', '1');
    selectOption('ddl_MotherCaste', d.motherCasteNp || d.casteNp || 'कोइरी/कुशवाहा', '0');
    if (d.motherCtzNo) {
      setVal('motherCtzNo', d.motherCtzNo);
      setBsDate('motherCtzIssueYearLoc', 'motherCtzIssueMonthLoc', 'motherCtzIssueDayLoc', d.motherCtzIssueYearLoc, d.motherCtzIssueMonthLoc, d.motherCtzIssueDayLoc, adMap.motherCtz);
      selectOption('ddl_DistrictsIssueMother', d.motherCtzIssueDistrictNp || 'सुनसरी', '10');
    }

    // 5. Informant / सूचक (Compulsory — filled directly without triggering DONIDCR's ChkFather alert bug)
    const role = d.informantRole || 'बाबु';
    if (role === 'आमा') {
      setVal('txt_applicantFirstNameLoc', d.motherFnameLoc);
      setVal('txt_applicantMiddleNameLoc', d.motherMnameLoc);
      setVal('txt_applicantLastNameLoc', d.motherLnameLoc);
      setVal('txt_applicantFirstName', d.motherFnameEng);
      setVal('txt_applicantMiddleName', d.motherMnameEng);
      setVal('txt_applicantLastName', d.motherLnameEng);
      selectOption('ddl_Relation', '21', '21');
      if (d.motherCtzNo) {
        setVal('applicantCtzNo', d.motherCtzNo);
        setBsDate('applicantInfo_applicantCtzIssueYrLoc', 'applicantInfo_applicantCtzIssueMonLoc', 'applicantInfo_applicantCtzIssueDayLoc', d.motherCtzIssueYearLoc, d.motherCtzIssueMonthLoc, d.motherCtzIssueDayLoc, adMap.motherCtz);
        selectOption('ddl_DistrictsIssueApplicant', d.motherCtzIssueDistrictNp || 'सुनसरी', '10');
      }
    } else if (role === 'बाजे') {
      setVal('txt_applicantFirstNameLoc', d.gfatherFnameLoc);
      setVal('txt_applicantMiddleNameLoc', d.gfatherMnameLoc);
      setVal('txt_applicantLastNameLoc', d.gfatherLnameLoc);
      setVal('txt_applicantFirstName', d.gfatherFnameEng);
      setVal('txt_applicantMiddleName', d.gfatherMnameEng);
      setVal('txt_applicantLastName', d.gfatherLnameEng);
      selectOption('ddl_Relation', '22', '22');
    } else {
      // Default: Father (बाबु)
      setVal('txt_applicantFirstNameLoc', d.fatherFnameLoc);
      setVal('txt_applicantMiddleNameLoc', d.fatherMnameLoc);
      setVal('txt_applicantLastNameLoc', d.fatherLnameLoc);
      setVal('txt_applicantFirstName', d.fatherFnameEng);
      setVal('txt_applicantMiddleName', d.fatherMnameEng);
      setVal('txt_applicantLastName', d.fatherLnameEng);
      selectOption('ddl_Relation', '20', '20');
      if (d.fatherCtzNo) {
        setVal('applicantCtzNo', d.fatherCtzNo);
        setBsDate('applicantInfo_applicantCtzIssueYrLoc', 'applicantInfo_applicantCtzIssueMonLoc', 'applicantInfo_applicantCtzIssueDayLoc', d.fatherCtzIssueYearLoc, d.fatherCtzIssueMonthLoc, d.fatherCtzIssueDayLoc, adMap.fatherCtz);
        selectOption('ddl_DistrictsIssueApplicant', d.fatherCtzIssueDistrictNp || 'सुनसरी', '10');
      }
    }
    setVal('applicantInfo_applicantContactNo', d.phone);

    // 6. Backlog / Old Registration (पुरानो दर्ता हो भने — Is BackLog)
    const isBacklog = Boolean(d.isBacklog || d.serviceType === 'birth_copy');
    if (isBacklog) {
      if (d.regdtYearLoc && d.regdtMonthLoc && d.regdtDayLoc) {
        setBsDate('regdtYearLoc', 'regdtMonthLoc', 'regdtDayLoc', d.regdtYearLoc, d.regdtMonthLoc, d.regdtDayLoc, adMap.regdt);
      }
      const chk = document.getElementById('chkIsBackLog');
      if (chk && !chk.checked) {
        chk.click();
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.$j) try { window.$j(chk).trigger('change'); } catch(e) {}
      }
      setTimeout(() => {
        setVal('oldRegFormNo', d.oldRegFormNo);
        if (d.backlogFiscalYear) selectOption('fiscalYear', d.backlogFiscalYear);
        setVal('vdcSecretaryFnameLoc', d.vdcSecretaryFnameLoc);
        setVal('vdcSecretaryMnameLoc', d.vdcSecretaryMnameLoc);
        setVal('vdcSecretaryLnameLoc', d.vdcSecretaryLnameLoc);
        setVal('vdcSecretaryFnameEng', d.vdcSecretaryFnameEng);
        setVal('vdcSecretaryMnameEng', d.vdcSecretaryMnameEng);
        setVal('vdcSecretaryLnameEng', d.vdcSecretaryLnameEng);
      }, 250);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    return { ok: true, filledCount: filled.length, filled, isBacklog };
  })()`;
}

async function autoLoginDonidcr(settings = {}, { forceRelogin = false } = {}) {
  const username = (settings.donidcrUsername || '').trim();
  const password = (settings.donidcrPassword || '').trim();
  if (!username || !password) {
    throw new Error('DONIDCR Username & Password are not saved in Settings.');
  }

  let status = await getDonidcrStatus();
  if (!status.browserConnected || !status.donidcrOpen) {
    if (status.browserConnected && !status.donidcrOpen) {
      await openDonidcrTabInExistingBrowser('https://online.donidcr.gov.np/');
    } else {
      launchDebugBrowser();
    }
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = await getDonidcrStatus();
      if (status.browserConnected && status.donidcrOpen && status.wsUrl) break;
    }
  }
  if (!status.browserConnected || !status.donidcrOpen || !status.wsUrl) {
    throw new Error('DONIDCR Debug Browser is not open. Click "Open & Login DONIDCR" first.');
  }

  // Wait briefly for initial page load if the tab was just opened
  for (let i = 0; i < 15; i++) {
    try {
      const stateReady = await evalInTab(status.wsUrl, `document.readyState === 'complete' || Boolean(document.getElementById('txtUsername') || document.getElementById('mobileToken') || Array.from(document.querySelectorAll('a')).some(a => /लग आउट|logout/i.test(a.textContent || '')))`);
      if (stateReady) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }

  // Detect Chrome SSL/Privacy interstitial so staff gets an immediate, clear prompt instead of a 30s timeout
  const isPrivacyErr = await evalInTab(status.wsUrl, `/privacy error|connection is not private/i.test(document.title + ' ' + (document.body?.innerText || '').slice(0, 300))`).catch(() => false);
  if (isPrivacyErr) {
    await bringDonidcrTabToFront(status);
    throw new Error('Chrome is showing a Privacy/SSL warning on online.donidcr.gov.np. Click "Advanced → Proceed to online.donidcr.gov.np" in the Chrome tab, then click DONIDCR Login again.');
  }

  // Already confirmed logged in (unless forceRelogin was requested after a server session timeout)
  if (!forceRelogin && await isTabLoggedIn(status.wsUrl)) {
    return { ok: true, alreadyLoggedIn: true, currentUrl: status.currentUrl, message: 'Already logged in to DONIDCR!' };
  }

  try { await fetch(`${DEBUG_BASE}/json/activate/${status.targetId}`); } catch {}

  // If forceRelogin or neither login form nor token input is present, navigate to DONIDCR root to get fresh login page
  const hasLoginOrToken = !forceRelogin && await evalInTab(status.wsUrl, `Boolean(document.getElementById('txtUsername') || document.getElementById('mobileToken'))`);
  if (!hasLoginOrToken) {
    await evalInTab(status.wsUrl, `location.href = 'https://online.donidcr.gov.np/'`);
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = await getDonidcrStatus();
      if (!status.wsUrl) continue;
      try {
        const ready = await evalInTab(status.wsUrl, `Boolean(document.getElementById('txtUsername') || document.getElementById('mobileToken'))`);
        if (ready) break;
      } catch {}
    }
  }

  // Step 1: If on Login page (#txtUsername), fill credentials & click Login
  const onLogin = await evalInTab(status.wsUrl, `Boolean(document.getElementById('txtUsername') && document.getElementById('btnLogin'))`);
  if (onLogin) {
    await evalInTab(status.wsUrl, `(() => {
      document.getElementById('txtUsername').value = ${JSON.stringify(username)};
      document.getElementById('txtPassword').value = ${JSON.stringify(password)};
      document.getElementById('btnLogin').click();
      return true;
    })()`);

    // Wait up to 35s for MobileToken page or logged-in dashboard
    for (let i = 0; i < 35; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = await getDonidcrStatus();
      if (!status.wsUrl) continue;
      if (status.loggedIn) break;
      if (/MobileToken|SendNewToken|BirthRegistrationMain/i.test(status.currentUrl || '')) {
        try {
          const ready = await evalInTab(status.wsUrl, `Boolean(document.getElementById('mobileToken') || document.getElementById('firstNameLoc') || document.querySelector('li.add a'))`);
          if (ready) break;
        } catch {}
      }
    }
  }

  // Step 2: If on MobileToken page without filled token, click "Generate token"
  status = await getDonidcrStatus();
  if (status.wsUrl && !status.loggedIn && /MobileToken|SendNewToken/i.test(status.currentUrl || '')) {
    const tokenState = await evalInTab(status.wsUrl, `(() => {
      const t = document.getElementById('mobileToken');
      return { hasInput: Boolean(t), val: t ? t.value.trim() : '' };
    })()`);

    if (tokenState?.hasInput && !tokenState.val) {
      await evalInTab(status.wsUrl, `(() => {
        const a = Array.from(document.querySelectorAll('a')).find(el => /generate token/i.test(el.textContent || ''));
        if (a) a.click();
      })()`);

      // Wait up to 40s for #mobileToken to auto-fill on SendNewToken
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        status = await getDonidcrStatus();
        if (!status.wsUrl) continue;
        try {
          const val = await evalInTab(status.wsUrl, `document.getElementById('mobileToken')?.value?.trim() || ''`);
          if (val) break;
        } catch {}
      }
    }

    // Step 3: Submit auto-filled token
    status = await getDonidcrStatus();
    if (status.wsUrl) {
      await evalInTab(status.wsUrl, `(() => {
        const t = document.getElementById('mobileToken');
        const b = document.getElementById('btn_Submit');
        if (t && t.value.trim() && b) { b.click(); return true; }
        return false;
      })()`);

      // Wait up to 40s for confirmed logged-in dashboard (Logout link visible)
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        status = await getDonidcrStatus();
        if (status.loggedIn) break;
      }
    }
  }

  status = await getDonidcrStatus();
  if (!status.loggedIn) {
    throw new Error(`DONIDCR login could not be confirmed (current URL: ${status.currentUrl || 'unknown'}). Check credentials or network.`);
  }
  return { ok: true, alreadyLoggedIn: false, loggedIn: true, currentUrl: status.currentUrl, message: 'Logged in to DONIDCR successfully (confirmed)!' };
}

function focusDonidcrOsWindow() {
  if (process.platform !== 'win32') return;
  try {
    const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinFocus {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
$procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'remote-debugging-port=9222' -and $_.CommandLine -notmatch '--type=' }
foreach ($p in $procs) {
  $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
  if ($gp -and $gp.MainWindowHandle -ne 0) {
    [WinFocus]::ShowWindow($gp.MainWindowHandle, 9) | Out-Null
    [WinFocus]::SetForegroundWindow($gp.MainWindowHandle) | Out-Null
  }
}
`;
    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
  } catch {}
}

async function bringDonidcrTabToFront(status) {
  if (!status) return;
  try {
    if (status.targetId) await fetch(`${DEBUG_BASE}/json/activate/${status.targetId}`);
  } catch {}
  try {
    if (status.wsUrl) await cdpSend(status.wsUrl, 'Page.bringToFront');
  } catch {}
  focusDonidcrOsWindow();
}

async function fillDonidcrBirthForm(formData, settings = {}) {
  let status = await ensureDonidcrSession(settings);

  // Bring DONIDCR tab & OS browser window visibly to front
  await bringDonidcrTabToFront(status);

  // If not on the Birth Registration Add form yet, try clicking "नयाँ थप्नुहोस्" automatically
  if (!status.onBirthForm) {
    const navResult = await evalInTab(status.wsUrl, `(function() {
      const addLink = document.querySelector('li.add a[href*="BirthRegistrationMain/BirthRegistrationMain"]')
        || Array.from(document.querySelectorAll('a')).find(a => (a.textContent || '').trim() === 'नयाँ थप्नुहोस्');
      if (addLink) {
        addLink.click();
        return { clicked: true };
      }
      return { clicked: false, url: location.href };
    })()`);

    if (!navResult?.clicked) {
      throw new Error('Please log in to DONIDCR and open "ब्यक्तिगत घटना → जन्म दर्ता → नयाँ थप्नुहोस्", then click Auto-Fill again.');
    }

    // Wait up to 35 seconds for the Birth Registration form DOM (#firstNameLoc) to finish loading
    let formReady = false;
    for (let i = 0; i < 35; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = await getDonidcrStatus();
      if (status.onBirthForm && status.wsUrl) {
        try {
          const hasInput = await evalInTab(status.wsUrl, `Boolean(document.getElementById('firstNameLoc'))`);
          if (hasInput) {
            formReady = true;
            break;
          }
        } catch {}
      }
    }
    if (!formReady) {
      throw new Error('Navigated to नयाँ थप्नुहोस्, but the form took too long to load. Please click Auto-Fill again once the form finishes loading.');
    }
  }

  // Resolve exact AD dates directly from DONIDCR's own /Home/ChangeDateToEnglish endpoint
  const normBirth = normalizeBirthFormData(formData || {});
  const officialAdMap = await resolveBsDatesViaDonidcr(status.wsUrl, {
    birth: { y: normBirth.birthYearLoc, m: normBirth.birthMonthLoc, d: normBirth.birthDayLoc },
    marriage: { y: normBirth.marriageYearLoc, m: normBirth.marriageMonthLoc, d: normBirth.marriageDayLoc },
    fatherDob: {
      y: normBirth.fatherDobYearLoc || '2025',
      m: normBirth.fatherDobMonthLoc || (normBirth.fatherDobYearLoc ? '01' : '12'),
      d: normBirth.fatherDobDayLoc || (normBirth.fatherDobYearLoc ? '01' : '30')
    },
    fatherCtz: { y: normBirth.fatherCtzIssueYearLoc, m: normBirth.fatherCtzIssueMonthLoc, d: normBirth.fatherCtzIssueDayLoc },
    motherDob: {
      y: normBirth.motherDobYearLoc || '2030',
      m: normBirth.motherDobMonthLoc || '01',
      d: normBirth.motherDobDayLoc || (normBirth.motherDobYearLoc ? '01' : '02')
    },
    motherCtz: { y: normBirth.motherCtzIssueYearLoc, m: normBirth.motherCtzIssueMonthLoc, d: normBirth.motherCtzIssueDayLoc },
    regdt: { y: normBirth.regdtYearLoc, m: normBirth.regdtMonthLoc, d: normBirth.regdtDayLoc }
  });

  const result = await evalInTab(status.wsUrl, buildBirthFillScript(normBirth, officialAdMap));
  if (!result || !result.ok) {
    throw new Error('Could not find the Birth Registration form fields on the active DONIDCR tab.');
  }

  // Ensure Chrome window is restored and brought visibly to foreground for staff review
  await bringDonidcrTabToFront(status);

  return {
    ok: true,
    filledCount: result.filledCount,
    message: `Auto-filled ${result.filledCount} compulsory fields in DONIDCR! Review the form in the browser and click "पेश गर्नुहोस्" when ready.`
  };
}

async function ensureDonidcrSession(settings = {}) {
  let status = await getDonidcrStatus();
  if (!status.browserConnected || !status.donidcrOpen || !status.loggedIn) {
    await autoLoginDonidcr(settings);
    status = await getDonidcrStatus();
  }
  if (!status.loggedIn || !status.wsUrl) {
    throw new Error('DONIDCR login is not confirmed. Please click "DONIDCR Login" and check credentials.');
  }
  return status;
}

// --- 1. DIRECT CIMS CITIZENSHIP VERIFICATION (/Common/GetDataFromCIMS) ---
function buildCitizenshipCimsVariants(ctzNo, distCode = '') {
  const raw = String(ctzNo || '').trim().replace(/\s+/g, '');
  if (!raw) return [];
  // Normalize stray punctuation (., \, _, –, —) into '/' and '-' as well
  const base = raw.replace(/[–—]/g, '-');
  const seen = new Set();
  const list = [];
  const add = (v) => {
    const clean = String(v || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      list.push(clean);
    }
  };

  add(base);

  // If user entered '.', '\', or '_' as separator, try both '/' and '-'
  if (/[.\\_]/.test(base)) {
    add(base.replace(/[.\\_]+/g, '/'));
    add(base.replace(/[.\\_]+/g, '-'));
  }

  // Swap '/' <-> '-'
  if (base.includes('/')) add(base.replace(/\//g, '-'));
  if (base.includes('-')) add(base.replace(/-/g, '/'));

  // For multi-part numbers like 06-01-71-02712, try last separator as '/' or '-'
  if ((base.match(/-/g) || []).length >= 2) {
    add(base.replace(/-([^-]+)$/, '/$1'));
  }
  if ((base.match(/\//g) || []).length >= 2) {
    add(base.replace(/\/([^/]+)$/, '-$1'));
  }

  // Strip leading zeros on numeric segments (e.g. 061037/120131 -> 61037/120131, 61037-120131)
  const noLeadZero = base.replace(/(^|[/-])0+(\d)/g, '$1$2');
  if (noLeadZero !== base) {
    add(noLeadZero);
    if (noLeadZero.includes('/')) add(noLeadZero.replace(/\//g, '-'));
    if (noLeadZero.includes('-')) add(noLeadZero.replace(/-/g, '/'));
  }

  // Plain numeric citizenship number (no '/' or '-'): also try leading zero & district prefix
  if (/^\d{3,7}$/.test(base)) {
    if (!base.startsWith('0')) add(`0${base}`);
    const dc = String(distCode || '').trim();
    if (dc) {
      add(`${dc}-${base}`);
      add(`${dc}/${base}`);
    }
  }

  // Cap at 8 fast variants (stops immediately on first match)
  return list.slice(0, 8);
}

async function verifyCimsWithDonidcr({ citizenshipNo, issueDateBs, issueDistrict = '10' }, settings = {}, _retried = false) {
  const ctzNo = nepaliToAsciiDigits(String(citizenshipNo || '').trim()).replace(/\s+/g, '');
  const rawDtInput = nepaliToAsciiDigits(String(issueDateBs || '').trim()).replace(/[/.]/g, '-');
  const dtMatch = rawDtInput.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const rawDt = dtMatch
    ? `${dtMatch[1]}-${dtMatch[2].padStart(2, '0')}-${dtMatch[3].padStart(2, '0')}`
    : rawDtInput;
  const dist = districtNameToCode(issueDistrict || settings.officeDistrictNp || 'सुनसरी', '10');

  if (!ctzNo || !rawDt) {
    throw new Error('Citizenship No. and Issue Date (BS, e.g. 2070-03-22) are required for CIMS verification.');
  }

  const variants = buildCitizenshipCimsVariants(ctzNo, dist);
  const status = await ensureDonidcrSession(settings);
  const t0 = Date.now();

  // Always run fetch() inside Chrome so it uses Chrome's TLS store & DONIDCR session cookies.
  // Automatically tries separator ('/' <-> '-') and leading-zero variants if exact match is not found!
  const raw = await evalInTab(status.wsUrl, `(async () => {
    const variants = ${JSON.stringify(variants)};
    let lastResult = { status: 0, finalUrl: '', text: '', triedVariant: variants[0] || '', triedCount: 0 };
    for (let i = 0; i < variants.length; i++) {
      const candidate = variants[i];
      const params = new URLSearchParams({
        citizenship_no: candidate,
        dob: '',
        issue_district: ${JSON.stringify(dist)},
        issue_date: ${JSON.stringify(rawDt)}
      });
      const r = await fetch('/Common/GetDataFromCIMS', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: params.toString(),
        credentials: 'include'
      });
      const text = await r.text();
      lastResult = { status: r.status, finalUrl: r.url, text, triedVariant: candidate, triedCount: i + 1 };
      if (/txtUsername|btnLogin|Please enter your username/i.test(text)) {
        return lastResult;
      }
      try {
        const first = JSON.parse(text);
        const parsed = typeof first === 'string' ? JSON.parse(first) : first;
        const ne = parsed?.cims?.ne || {};
        const en = parsed?.cims?.en || {};
        const hasData = Boolean(
          String(ne.fulL_NAME || '').trim()
          || String(en.fulL_NAME || '').trim()
          || String(ne.dob || '').trim()
          || String(en.dob || '').trim()
        );
        if (parsed?.statusmsg === 'OK' && parsed?.cims && hasData) {
          return lastResult;
        }
      } catch {}
    }
    return lastResult;
  })()`);

  // Detect stale server cookie redirect to login page -> force fresh auto-login & retry once!
  const textStr = String(raw?.text || '');
  const bouncedToLogin = /txtUsername|btnLogin|Please enter your username/i.test(textStr);
  if (bouncedToLogin && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return verifyCimsWithDonidcr({ citizenshipNo, issueDateBs, issueDistrict }, settings, true);
  }

  const elapsedMs = Date.now() - t0;
  let parsed = null;
  try {
    const first = JSON.parse(raw.text);
    parsed = typeof first === 'string' ? JSON.parse(first) : first;
  } catch {
    parsed = { raw: String(raw?.text || '').slice(0, 500) };
  }

  const neObj = parsed?.cims?.ne && typeof parsed.cims.ne === 'object' ? parsed.cims.ne : {};
  const enObj = parsed?.cims?.en && typeof parsed.cims.en === 'object' ? parsed.cims.en : {};
  const hasAnyRecordData = Boolean(
    String(neObj.fulL_NAME || '').trim()
    || String(enObj.fulL_NAME || '').trim()
    || String(neObj.dob || '').trim()
    || String(enObj.dob || '').trim()
  );
  const verified = parsed?.statusmsg === 'OK' && Boolean(parsed?.cims) && hasAnyRecordData;
  const splitName = (full) => {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { first: '', middle: '', last: '' };
    if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
    if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
    return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
  };
  const splitDate = (dStr) => {
    const ascii = nepaliToAsciiDigits(dStr || '');
    const m = ascii.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    return m ? { year: m[1], month: m[2].padStart(2, '0'), day: m[3].padStart(2, '0') } : { year: '', month: '', day: '' };
  };

  let normalized = null;
  if (verified) {
    const ne = neObj;
    const en = enObj;
    const nameNe = splitName(ne.fulL_NAME);
    const nameEn = splitName(en.fulL_NAME);
    const dobBs = splitDate(ne.dob);
    const dobAd = splitDate(en.dob);
    normalized = {
      citizenshipNo: raw?.triedVariant || ctzNo,
      matchedCitizenshipNo: raw?.triedVariant || ctzNo,
      triedVariantsCount: raw?.triedCount || 1,
      issueDateBs: rawDt,
      issueDistrictCd: dist,
      fullNameNe: ne.fulL_NAME || '',
      fullNameEn: en.fulL_NAME || '',
      firstNameLoc: nameNe.first,
      middleNameLoc: nameNe.middle,
      lastNameLoc: nameNe.last,
      firstNameEng: nameEn.first,
      middleNameEng: nameEn.middle,
      lastNameEng: nameEn.last,
      dobBsRaw: ne.dob || '',
      dobAdRaw: en.dob || '',
      dobYearLoc: dobBs.year,
      dobMonthLoc: dobBs.month,
      dobDayLoc: dobBs.day,
      dobAdYear: dobAd.year,
      dobAdMonth: dobAd.month,
      dobAdDay: dobAd.day,
      genderNe: ne.gender || '',
      genderEn: en.gender || '',
      districtNe: ne.DISTRICT || '',
      districtEn: en.DISTRICT || '',
      localLevelNe: ne.vdC_MUNICIPALITY || '',
      localLevelEn: en.vdC_MUNICIPALITY || '',
      ward: nepaliToAsciiDigits(ne.ward || en.ward || ''),
      fatherNameNe: ne.fatheR_NAME || '',
      fatherNameEn: en.fatheR_NAME || '',
      motherNameNe: ne.motheR_NAME || '',
      motherNameEn: en.motheR_NAME || '',
      spouseNameNe: ne.spousE_NAME || '',
      spouseNameEn: en.spousE_NAME || '',
      citizenshipTypeNe: ne.citizenshiP_TYPE || '',
      citizenshipTypeEn: en.citizenshiP_TYPE || ''
    };
  }

  return {
    ok: verified,
    notFound: !verified,
    status: raw?.status || 0,
    elapsedMs,
    statusmsg: parsed?.statusmsg || null,
    triedVariants: variants,
    triedCount: raw?.triedCount || variants.length,
    message: verified
      ? `Verified: ${normalized.fullNameNe || normalized.fullNameEn}`
      : 'No record returned by CIMS (older or unindexed citizenship — existing OCR/manual details kept intact).',
    normalized,
    cims: verified ? (parsed?.cims || null) : null
  };
}

// --- 2. 1-SHOT DIRECT HTTP POST FOR BIRTH REGISTRATION (~0.8s-2.5s) ---
function buildBirthDirectPayload(rawD = {}, settings = {}, officialAd = {}) {
  const d = normalizeBirthFormData(rawD);
  const s = (v) => (v === undefined || v === null ? '' : String(v).trim());
  const num = (v) => nepaliToAsciiDigits(s(v));
  const pad2 = (v) => {
    const n = num(v);
    return n ? n.padStart(2, '0') : '';
  };
  const today = todayBsApprox();
  const now = new Date();
  const todayAd = {
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1).padStart(2, '0'),
    day: String(now.getDate()).padStart(2, '0')
  };

  const regY = num(d.regdtYearLoc) || today.year;
  const regM = pad2(d.regdtMonthLoc) || today.month;
  const regD = pad2(d.regdtDayLoc) || today.day;
  const regAd = officialAd.regdt?.year
    ? officialAd.regdt
    : ((regY === today.year && regM === today.month && regD === today.day) ? todayAd : bsToAd(regY, regM, regD));

  const lastHint = d.lastNameEng || d.lastNameLoc || d.fatherLnameEng || d.fatherLnameLoc || '';
  const childDemo = inferDemographics(lastHint, 'child');
  const fatherDemo = inferDemographics(d.fatherLnameEng || d.fatherLnameLoc || lastHint, 'father');
  const motherDemo = inferDemographics(d.motherLnameEng || d.motherLnameLoc || lastHint, 'mother');

  const birthY = num(d.birthYearLoc);
  const birthM = pad2(d.birthMonthLoc);
  const birthD = pad2(d.birthDayLoc);

  // Default parent DOBs whenever not provided: Father 2025-12-30 BS, Mother 2030-01-02 BS
  const faDobY = num(d.fatherDobYearLoc) || '2025';
  const faDobM = (num(d.fatherDobMonthLoc) || (num(d.fatherDobYearLoc) ? '01' : '12')).padStart(2, '0');
  const faDobD = (num(d.fatherDobDayLoc) || (num(d.fatherDobYearLoc) ? '01' : '30')).padStart(2, '0');
  const moDobY = num(d.motherDobYearLoc) || '2030';
  const moDobM = (num(d.motherDobMonthLoc) || '01').padStart(2, '0');
  const moDobD = (num(d.motherDobDayLoc) || (num(d.motherDobYearLoc) ? '01' : '02')).padStart(2, '0');

  const birthAd = officialAd.birth?.year ? officialAd.birth : bsToAd(birthY, birthM, birthD);
  const marY = num(d.marriageYearLoc);
  const marM = pad2(d.marriageMonthLoc);
  const marD = pad2(d.marriageDayLoc);
  const marAd = (marY && marM && marD)
    ? (officialAd.marriage?.year ? officialAd.marriage : bsToAd(marY, marM, marD))
    : { year: '', month: '', day: '' };
  const faDobAd = officialAd.fatherDob?.year ? officialAd.fatherDob : bsToAd(faDobY, faDobM, faDobD);
  const faCtzAd = officialAd.fatherCtz?.year ? officialAd.fatherCtz : bsToAd(num(d.fatherCtzIssueYearLoc), pad2(d.fatherCtzIssueMonthLoc), pad2(d.fatherCtzIssueDayLoc));
  const moDobAd = officialAd.motherDob?.year ? officialAd.motherDob : bsToAd(moDobY, moDobM, moDobD);
  const moCtzAd = officialAd.motherCtz?.year ? officialAd.motherCtz : bsToAd(num(d.motherCtzIssueYearLoc), pad2(d.motherCtzIssueMonthLoc), pad2(d.motherCtzIssueDayLoc));

  const faIssueDistCd = districtNameToCode(d.fatherCtzIssueDistrictCd || d.fatherCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');
  const moIssueDistCd = districtNameToCode(d.motherCtzIssueDistrictCd || d.motherCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');
  const regDistCd = districtNameToCode(settings.officeDistrictNp || 'सुनसरी', '10');
  const regWard = nepaliToAsciiDigits(settings.wardNoEn || settings.wardNoNp || '2') || '2';

  const role = s(d.informantRole || 'बाबु');
  const isMotherApp = role === 'आमा' || role === 'mother';
  const appSrc = isMotherApp
    ? {
        fLoc: d.motherFnameLoc, mLoc: d.motherMnameLoc, lLoc: d.motherLnameLoc,
        fEng: d.motherFnameEng, mEng: d.motherMnameEng, lEng: d.motherLnameEng,
        ctzNo: d.motherCtzNo,
        ctzY: d.motherCtzIssueYearLoc, ctzM: d.motherCtzIssueMonthLoc, ctzD: d.motherCtzIssueDayLoc,
        ctzAd: moCtzAd, distCd: moIssueDistCd, relCd: '21'
      }
    : {
        fLoc: d.fatherFnameLoc, mLoc: d.fatherMnameLoc, lLoc: d.fatherLnameLoc,
        fEng: d.fatherFnameEng, mEng: d.fatherMnameEng, lEng: d.fatherLnameEng,
        ctzNo: d.fatherCtzNo,
        ctzY: d.fatherCtzIssueYearLoc, ctzM: d.fatherCtzIssueMonthLoc, ctzD: d.fatherCtzIssueDayLoc,
        ctzAd: faCtzAd, distCd: faIssueDistCd, relCd: '20'
      };

  const birthSiteCd = mapBirthSiteToCd(d.birthSiteCd || d.birthSiteNp || 'अस्पताल');
  const birthHelperCd = mapBirthHelperToCd(d.birthHelperCd || d.birthHelperNp || (birthSiteCd === '1' ? 'डाक्टर' : 'परिवार सदस्य'));
  const birthProcessCd = mapBirthProcessToCd(d.birthProcessCd || d.birthProcessNp || 'सामान्य');
  const genderCd = mapGenderToCd(d.genderCd || d.genderNp || d.childGender || 'पुरूष');
  const faRelCd = mapReligionToCd(d.fatherReligionCd || d.fatherReligionNp || d.religionNp || fatherDemo.religionCd);
  const moRelCd = mapReligionToCd(d.motherReligionCd || d.motherReligionNp || d.religionNp || motherDemo.religionCd);
  const faEduCd = mapEducationToCd(d.fatherEducationCd || d.fatherEducationNp, fatherDemo.educationCd);
  const moEduCd = mapEducationToCd(d.motherEducationCd || d.motherEducationNp, motherDemo.educationCd);

  const isBacklog = Boolean(d.isBacklog || d.serviceType === 'birth_copy');
  const backlogFy = isBacklog
    ? (s(d.backlogFiscalYear) || computeFiscalYearFromBs(regY, regM) || '2083/84')
    : '2083/84';

  return {
    // Ward 2 Inaruwa defaults (verified live against online.donidcr.gov.np)
    defRegFormNo: '0',
    pidNo: '28010730-00556',
    regCountryCd: '1',
    regZoneCd: '2',
    regDistrictCd: regDistCd,
    regVdcMunCd: '10-102',
    regWardNo: regWard,
    fiscalYear: backlogFy,
    tempFiscalYear: isBacklog ? backlogFy : '',
    tempFiscalYear1: '2083/84',
    defFiscalYear: isBacklog ? backlogFy : '',
    oldRegFormNo: isBacklog ? nepaliToAsciiDigits(s(d.oldRegFormNo)) : '',
    vdcSecretaryCd: '34543',
    tmpVdcSecretaryFnameLoc: 'मुकेश',
    tmpVdcSecretaryMnameLoc: '',
    tmpVdcSecretaryLnameLoc: 'पोखरेल',
    tmpVdcSecretaryFnameEng: 'Mukesh',
    tmpVdcSecretaryMnameEng: '',
    tmpVdcSecretaryLnameEng: 'Pokharel',
    vdcSecretaryFnameLoc: isBacklog ? (s(d.vdcSecretaryFnameLoc) || 'मुकेश') : 'मुकेश',
    vdcSecretaryMnameLoc: isBacklog ? s(d.vdcSecretaryMnameLoc) : '',
    vdcSecretaryLnameLoc: isBacklog ? (s(d.vdcSecretaryLnameLoc) || 'पोखरेल') : 'पोखरेल',
    vdcSecretaryFnameEng: isBacklog ? (s(d.vdcSecretaryFnameEng) || 'Mukesh') : 'Mukesh',
    vdcSecretaryMnameEng: isBacklog ? s(d.vdcSecretaryMnameEng) : '',
    vdcSecretaryLnameEng: isBacklog ? (s(d.vdcSecretaryLnameEng) || 'Pokharel') : 'Pokharel',

    // Registration (BS + AD)
    registrationForCd: '1',
    ddl_RegistrationFor: '1',
    familyFormNo: s(d.familyFormNo),
    regdtYearLoc: regY,
    regdtMonthLoc: regM,
    regdtDayLoc: regD,
    regdtYear: regAd.year,
    regdtMonth: regAd.month,
    regdtDay: regAd.day,
    tokenNo: '',
    socialPersonalId: '',
    radCircumstance: '',

    // Child (BS + AD)
    firstNameLoc: s(d.firstNameLoc),
    middleNameLoc: s(d.middleNameLoc),
    lastNameLoc: s(d.lastNameLoc),
    firstNameEng: s(d.firstNameEng),
    middleNameEng: s(d.middleNameEng),
    lastNameEng: s(d.lastNameEng),
    birthYearLoc: birthY,
    birthMonthLoc: birthM,
    birthDayLoc: birthD,
    birthYear: birthAd.year,
    birthMonth: birthAd.month,
    birthDay: birthAd.day,
    birthSiteCd,
    ddl_BirthSite: birthSiteCd,
    birthHelperCd,
    ddl_BirthHelper: birthHelperCd,
    birthProcessCd,
    ddl_BirthProcess: birthProcessCd,
    genderCd,
    ddl_Gender: genderCd,
    casteCd: s(d.casteCd || childDemo.casteCd || '0'),
    ddl_Caste: s(d.casteCd || childDemo.casteCd || '0'),
    birthTypeCd: '1',
    ddl_BirthType: '1',
    babyWeight: s(d.babyWeight),
    dd_unit: '6',
    physicallyDisable: 'false',
    newbornIsForeign: 'false',
    birthDistrictCd: regDistCd,
    ddl_BirthDistrict: regDistCd,
    birthVdcMunCd: '10-102',
    ddl_BirthVDCMun: '10-102',
    birthWardNo: regWard,
    ddl_BirthWard: regWard,
    BirthAddressLoc: s(d.hospitalNameLoc || d.birthAddressLoc || 'नेपाल'),
    BirthAddressEng: s(d.hospitalNameEng || d.birthAddressEng || 'Nepal'),

    // Compulsory-only rule: omit parents' marriage & grandfather/grandmother unless explicitly provided
    marriageRegNo: num(d.marriageRegNo),
    marriageYearLoc: marY,
    marriageMonthLoc: marM,
    marriageDayLoc: marD,
    marriageYear: marAd.year,
    marriageMonth: marAd.month,
    marriageDay: marAd.day,

    gfatherFnameLoc: s(d.gfatherFnameLoc),
    gfatherMnameLoc: s(d.gfatherMnameLoc),
    gfatherLnameLoc: s(d.gfatherLnameLoc),
    gfatherFnameEng: s(d.gfatherFnameEng),
    gfatherMnameEng: s(d.gfatherMnameEng),
    gfatherLnameEng: s(d.gfatherLnameEng),
    gfatherIsForeign: 'false',
    gfatherCtzNo: '',
    gfatherCtzIssueYrLoc: '',
    gfatherCtzIssueMonLoc: '',
    gfatherCtzIssueDayLoc: '',
    gfatherCtzIssueYear: '',
    gfatherCtzIssueMonth: '',
    gfatherCtzIssueDay: '',
    gfatherCtzIssueDistrictCd: regDistCd,
    ddl_DistrictsIssueGFather: regDistCd,
    gmotherFnameLoc: '',
    gmotherMnameLoc: '',
    gmotherLnameLoc: '',
    gmotherFnameEng: '',
    gmotherMnameEng: '',
    gmotherLnameEng: '',

    // Father (BS + AD)
    fatherFnameLoc: s(d.fatherFnameLoc),
    fatherMnameLoc: s(d.fatherMnameLoc),
    fatherLnameLoc: s(d.fatherLnameLoc),
    fatherFnameEng: s(d.fatherFnameEng),
    fatherMnameEng: s(d.fatherMnameEng),
    fatherLnameEng: s(d.fatherLnameEng),
    fatherDobYearLoc: faDobY,
    fatherDobMonthLoc: faDobM,
    fatherDobDayLoc: faDobD,
    fatherDobYear: faDobAd.year,
    fatherDobMonth: faDobAd.month,
    fatherDobDay: faDobAd.day,
    fatherBirthCountryCd: '1',
    ddl_CountryFather: '1',
    fatherEducationCd: faEduCd,
    ddl_EducationFather: faEduCd,
    fatherOccupationCd: fatherDemo.occupationCd,
    ddl_OccupationFather: fatherDemo.occupationCd,
    fatherReligionCd: faRelCd,
    ddl_ReligionFather: faRelCd,
    fatherMotherTongueCd: fatherDemo.motherTongueCd,
    ddl_MotherTongueFather: fatherDemo.motherTongueCd,
    fatherCasteCd: s(d.fatherCasteCd || fatherDemo.casteCd || '0'),
    ddl_FatherCaste: s(d.fatherCasteCd || fatherDemo.casteCd || '0'),
    fatherNidNo: '',
    fatherIsForeign: 'false',
    fatherCtzNo: num(d.fatherCtzNo),
    fatherCtzIssueYearLoc: num(d.fatherCtzIssueYearLoc),
    fatherCtzIssueMonthLoc: pad2(d.fatherCtzIssueMonthLoc),
    fatherCtzIssueDayLoc: pad2(d.fatherCtzIssueDayLoc),
    fatherCtzIssueYear: faCtzAd.year,
    fatherCtzIssueMonth: faCtzAd.month,
    fatherCtzIssueDay: faCtzAd.day,
    fatherCtzIssueDistrictCd: faIssueDistCd,
    ddl_DistrictsIssueFather: faIssueDistCd,
    fatherDistrictCd: regDistCd,
    ddl_DistrictFather: regDistCd,
    fatherVdcMunCd: '10-102',
    ddl_VDCMunFather: '10-102',
    fatherWardNo: regWard,
    ddl_WardFather: regWard,
    fatherStreetLoc: '',
    fatherStreetEng: '',
    fatherHouseNo: '',
    fatherVillageLoc: '',
    fatherVillageEng: '',

    // Mother (BS + AD)
    motherFnameLoc: s(d.motherFnameLoc),
    motherMnameLoc: s(d.motherMnameLoc),
    motherLnameLoc: s(d.motherLnameLoc),
    motherFnameEng: s(d.motherFnameEng),
    motherMnameEng: s(d.motherMnameEng),
    motherLnameEng: s(d.motherLnameEng),
    motherDobYearLoc: moDobY,
    motherDobMonthLoc: moDobM,
    motherDobDayLoc: moDobD,
    motherDobYear: moDobAd.year,
    motherDobMonth: moDobAd.month,
    motherDobDay: moDobAd.day,
    motherBirthCountryCd: '1',
    ddl_CountryMother: '1',
    motherEducationCd: moEduCd,
    ddl_EducationMother: moEduCd,
    motherOccupationCd: motherDemo.occupationCd,
    ddl_OccupationMother: motherDemo.occupationCd,
    motherReligionCd: moRelCd,
    ddl_ReligionMother: moRelCd,
    motherMotherTongueCd: motherDemo.motherTongueCd,
    ddl_MotherTongueMother: motherDemo.motherTongueCd,
    motherCasteCd: s(d.motherCasteCd || motherDemo.casteCd || '0'),
    ddl_MotherCaste: s(d.motherCasteCd || motherDemo.casteCd || '0'),
    motherNidNo: '',
    motherIsForeign: 'false',
    motherCtzNo: num(d.motherCtzNo),
    motherCtzIssueYearLoc: num(d.motherCtzIssueYearLoc),
    motherCtzIssueMonthLoc: pad2(d.motherCtzIssueMonthLoc),
    motherCtzIssueDayLoc: pad2(d.motherCtzIssueDayLoc),
    motherCtzIssueYear: moCtzAd.year,
    motherCtzIssueMonth: moCtzAd.month,
    motherCtzIssueDay: moCtzAd.day,
    motherCtzIssueDistrictCd: moIssueDistCd,
    ddl_DistrictsIssueMother: moIssueDistCd,
    motherDistrictCd: regDistCd,
    ddl_DistrictMother: regDistCd,
    motherVdcMunCd: '10-102',
    ddl_VDCMunMother: '10-102',
    motherWardNo: regWard,
    ddl_WardMother: regWard,
    motherStreetLoc: '',
    motherStreetEng: '',
    motherHouseNo: '',
    motherVillageLoc: '',
    motherVillageEng: '',

    // Applicant / Informant (BS + AD)
    ChkFather: isMotherApp ? 'false' : 'true',
    ChkMother: isMotherApp ? 'true' : 'false',
    ChkGrandFather: 'false',
    ChkAdhikritWarishnama: 'false',
    'applicantInfo.applicantFirstNameLoc': s(appSrc.fLoc),
    'applicantInfo.applicantMiddleNameLoc': s(appSrc.mLoc),
    'applicantInfo.applicantLastNameLoc': s(appSrc.lLoc),
    'applicantInfo.applicantFirstName': s(appSrc.fEng),
    'applicantInfo.applicantMiddleName': s(appSrc.mEng),
    'applicantInfo.applicantLastName': s(appSrc.lEng),
    'applicantInfo.applicantRelationTypeCd': appSrc.relCd,
    ddl_Relation: appSrc.relCd,
    'applicantInfo.applicantContactNo': nepaliToAsciiDigits(s(d.phone)),
    'applicantInfo.applicantEmail': '',
    'applicantInfo.applicantIsForeign': 'false',
    'applicantInfo.applicantCtzNo': num(appSrc.ctzNo),
    'applicantInfo.applicantCtzIssueYrLoc': num(appSrc.ctzY),
    'applicantInfo.applicantCtzIssueMonLoc': pad2(appSrc.ctzM),
    'applicantInfo.applicantCtzIssueDayLoc': pad2(appSrc.ctzD),
    'applicantInfo.applicantCtzIssueYear': appSrc.ctzAd.year,
    'applicantInfo.applicantCtzIssueMonth': appSrc.ctzAd.month,
    'applicantInfo.applicantCtzIssueDay': appSrc.ctzAd.day,
    'applicantInfo.applicantCtzIssueDistrictCd': appSrc.distCd,
    ddl_DistrictsIssueApplicant: appSrc.distCd,
    'applicantInfo.applicantDistrictCd': regDistCd,
    ddl_DistrictApplicant: regDistCd,
    'applicantInfo.applicantVdcMunCd': '10-102',
    ddl_VDCMunApplicant: '10-102',
    'applicantInfo.applicantWardNo': regWard,
    ddl_WardApplicant: regWard,
    'applicantInfo.applicantStreetLoc': '',
    'applicantInfo.applicantStreetEng': '',
    'applicantInfo.applicantHouseNo': '',
    'applicantInfo.applicantVillageLoc': '',
    'applicantInfo.applicantVillageEng': '',
    'applicantInfo.appdtYearLoc': regY,
    'applicantInfo.appdtMonthLoc': regM,
    'applicantInfo.appdtDayLoc': regD,
    'applicantInfo.appdtYear': regAd.year,
    'applicantInfo.appdtMonth': regAd.month,
    'applicantInfo.appdtDay': regAd.day,

    remarksLoc: s(d.remarksLoc) || (!num(d.fatherCtzNo) && !num(d.motherCtzNo) ? 'अभिभावकको नागरिकता उपलब्ध नभएको' : ''),
    remarks: s(d.remarksEng) || (!num(d.fatherCtzNo) && !num(d.motherCtzNo) ? 'Parents citizenship not available' : ''),
    isBacklog: isBacklog ? 'true' : 'false',
    btn_Submit: 'पेश गर्नुहोस्'
  };
}

async function submitDonidcrBirthDirect(formData, settings = {}, { dryRun = false, _retried = false } = {}) {
  const endpoint = 'https://online.donidcr.gov.np/BirthRegistrationMain/BirthRegistrationMain';
  let status = null;
  let officialAd = {};
  if (!dryRun) {
    status = await ensureDonidcrSession(settings);
    const normD = normalizeBirthFormData(formData || {});
    const today = todayBsApprox();
    const num = (v) => nepaliToAsciiDigits(String(v || '').trim());
    const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };
    officialAd = await resolveBsDatesViaDonidcr(status.wsUrl, {
      regdt: { y: num(normD.regdtYearLoc) || today.year, m: pad2(normD.regdtMonthLoc) || today.month, d: pad2(normD.regdtDayLoc) || today.day },
      birth: { y: normD.birthYearLoc, m: normD.birthMonthLoc, d: normD.birthDayLoc },
      marriage: { y: normD.marriageYearLoc, m: normD.marriageMonthLoc, d: normD.marriageDayLoc },
      fatherDob: {
        y: num(normD.fatherDobYearLoc) || '2025',
        m: num(normD.fatherDobMonthLoc) || (num(normD.fatherDobYearLoc) ? '01' : '12'),
        d: num(normD.fatherDobDayLoc) || (num(normD.fatherDobYearLoc) ? '01' : '30')
      },
      fatherCtz: { y: normD.fatherCtzIssueYearLoc, m: normD.fatherCtzIssueMonthLoc, d: normD.fatherCtzIssueDayLoc },
      motherDob: {
        y: num(normD.motherDobYearLoc) || '2030',
        m: num(normD.motherDobMonthLoc) || '01',
        d: num(normD.motherDobDayLoc) || (num(normD.motherDobYearLoc) ? '01' : '02')
      },
      motherCtz: { y: normD.motherCtzIssueYearLoc, m: normD.motherCtzIssueMonthLoc, d: normD.motherCtzIssueDayLoc }
    });
  }
  const payload = buildBirthDirectPayload(formData, settings, officialAd);

  // Pre-flight check for compulsory DONIDCR fields so errors are crystal clear
  const missing = [];
  if (!payload.firstNameLoc || !payload.lastNameLoc) missing.push('Child Name (Nepali)');
  if (!payload.firstNameEng || !payload.lastNameEng) missing.push('Child Name (English)');
  if (!payload.birthYearLoc || !payload.birthMonthLoc || !payload.birthDayLoc) missing.push('Child DOB (BS)');
  if (!payload.fatherFnameLoc || !payload.fatherLnameLoc) missing.push('Father Name');
  if (!payload.fatherDobYearLoc) missing.push('Father DOB Year (BS)');
  if (!payload.motherFnameLoc || !payload.motherLnameLoc) missing.push('Mother Name');
  if (!payload.motherDobYearLoc) missing.push('Mother DOB Year (BS)');
  if (payload.isBacklog === 'true') {
    if (!payload.oldRegFormNo) missing.push('Old Reg Form No. (पुरानो दर्ता नं.)');
    if (!payload.fiscalYear) missing.push('Fiscal Year (आर्थिक वर्ष)');
    if (!payload.vdcSecretaryFnameLoc || !payload.vdcSecretaryLnameLoc) missing.push('Old Local Registrar Name (Nepali)');
  }
  if (missing.length > 0 && !dryRun) {
    return {
      ok: false,
      status: 400,
      validationErrors: missing,
      message: `Missing required fields: ${missing.join(', ')}. Fill them (or click Re-Analyze AI) and try again.`
    };
  }

  if (dryRun) {
    return { ok: true, dryRun: true, endpoint, fieldCount: Object.keys(payload).length, payload };
  }

  const t0 = Date.now();

  const resp = await evalInTab(status.wsUrl, `(async () => {
    const fd = new FormData();
    const data = ${JSON.stringify(payload)};
    for (const [k, v] of Object.entries(data)) {
      fd.append(k, v == null ? '' : String(v));
    }
    const r = await fetch(${JSON.stringify(endpoint)}, {
      method: 'POST',
      body: fd,
      credentials: 'include',
      redirect: 'follow'
    });
    const html = await r.text();
    return { status: r.status, finalUrl: r.url, html };
  })()`);

  const elapsedMs = Date.now() - t0;
  const html = resp?.html || '';
  const finalUrl = resp?.finalUrl || '';
  try {
    fs.writeFileSync(path.join(__dirname, '..', 'data', 'last-direct-response.html'), html, 'utf8');
  } catch {}

  // If DONIDCR server cookie expired while the browser tab still showed stale HTML,
  // auto-relogin cleanly and retry the Direct POST once!
  const bouncedToLogin = /txtUsername|btnLogin|Please enter your username/i.test(html)
    || /^https:\/\/online\.donidcr\.gov\.np\/?(?:Login|Account)?$/i.test(finalUrl);
  if (bouncedToLogin && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return submitDonidcrBirthDirect(formData, settings, { dryRun, _retried: true });
  }

  const cleanHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const validationErrors = [
    ...cleanHtml.matchAll(/class="[^"]*(?:validation-summary-errors|field-validation-error|errorMessage|alert-danger)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|ul|p)>/gi)
  ]
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const alerts = [
    ...cleanHtml.matchAll(/class="[^"]*(?:success|alert-success|message)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|p)>/gi)
  ]
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const redirectedToList = /BirthRegistrationList|BirthRegistrationView|Success|Print|View/i.test(finalUrl);
  const ok = redirectedToList || (resp.status >= 200 && resp.status < 400 && validationErrors.length === 0 && alerts.length > 0);

  return {
    ok,
    status: resp.status,
    elapsedMs,
    finalUrl,
    redirectedToList,
    validationErrors,
    alerts,
    fieldCount: Object.keys(payload).length,
    message: ok
      ? `1-Shot Birth Registration submitted in ${(elapsedMs / 1000).toFixed(1)}s! (${finalUrl})`
      : `Direct POST returned HTTP ${resp.status}: ${validationErrors.join('; ') || 'Please check required fields.'}`
  };
}

// --- 3. SAFE BIRTH ID LOOKUP (LOCAL CACHE ONLY + AUTO-CREATE FOR MARRIAGE) ---
async function fetchNewlyCreatedBirthId(wsUrl, fullNameEng, dobPrefixBs) {
  // Only called immediately after OUR OWN Direct POST created a new Birth record.
  // Matches BOTH full name AND exact 8-digit BS DOB prefix (YYYYMMDD) so it can never pick a namesake.
  await evalInTab(wsUrl, `(() => {
    const birthTab = Array.from(document.querySelectorAll('a')).find(a => (a.textContent || '').includes('जन्म दर्ता'));
    if (birthTab) birthTab.click();
  })()`);
  await new Promise((r) => setTimeout(r, 1500));

  let status = await getDonidcrStatus();
  if (status.wsUrl && !/BirthRegistrationList/i.test(status.currentUrl || '')) {
    await evalInTab(status.wsUrl, `(() => {
      const listTab = Array.from(document.querySelectorAll('a')).find(a => (a.textContent || '').includes('सूची'));
      if (listTab) listTab.click();
    })()`);
    await new Promise((r) => setTimeout(r, 1500));
  }

  status = await getDonidcrStatus();
  if (!status.wsUrl) return '';

  await evalInTab(status.wsUrl, `(() => {
    const nameInput = document.querySelector('input[name*="NameEng" i], input[id*="NameEng" i], input[id*="ChildName" i]');
    if (nameInput) {
      nameInput.value = ${JSON.stringify(fullNameEng)};
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const searchBtn = document.querySelector('input[value*="खोज्नुहोस्"], #btnSearch')
      || Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('खोज्नुहोस्'));
    if (searchBtn) searchBtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 2000));

  status = await getDonidcrStatus();
  if (!status.wsUrl) return '';

  return await evalInTab(status.wsUrl, `(() => {
    const toAscii = s => String(s || '').replace(/[०-९]/g, ch => '0123456789'['०१२३४५६७८९'.indexOf(ch)]);
    const lower = ${JSON.stringify(fullNameEng.toLowerCase())};
    const dobPrefix = ${JSON.stringify(dobPrefixBs)};
    for (const tr of document.querySelectorAll('table tr')) {
      const txt = (tr.innerText || '').trim();
      if (!txt.toLowerCase().includes(lower)) continue;
      const asciiTxt = toAscii(txt);
      const ids = asciiTxt.match(/\\b\\d{10,16}\\b/g) || [];
      const exact = ids.find(id => !dobPrefix || id.startsWith(dobPrefix));
      if (exact) return exact;
    }
    return '';
  })()`);
}

async function ensureBirthIdForSpouse(person, settings = {}) {
  if (person.birthId && String(person.birthId).trim()) {
    return String(person.birthId).trim();
  }

  const distCd = districtNameToCode(person.ctzIssueDistrictCd || person.ctzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');
  const cacheKeys = buildLocalPersonKeys({
    ctzNo: person.ctzNo,
    ctzIssueDistrictCd: distCd,
    firstNameEng: person.firstNameEng,
    lastNameEng: person.lastNameEng,
    dobYearLoc: person.dobYearLoc,
    dobMonthLoc: person.dobMonthLoc,
    dobDayLoc: person.dobDayLoc,
    fatherFirstNameEng: person.fatherFnameEng,
    fatherLastNameEng: person.fatherLnameEng
  });

  const cached = lookupBirthCache(cacheKeys);
  if (cached?.birthId) {
    return cached.birthId;
  }

  // Only auto-create if we have enough birth data (name + DOB + parents)
  if (!person.firstNameEng || !person.dobYearLoc || !person.fatherFnameLoc) {
    return '';
  }

  const splitNameParts3 = (full, explicitMid, explicitLast, fallbackLast) => {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (explicitMid || explicitLast) {
      return {
        first: parts[0] || '',
        middle: String(explicitMid || (parts.length >= 3 ? parts.slice(1, -1).join(' ') : '')).trim(),
        last: String(explicitLast || (parts.length >= 2 ? parts[parts.length - 1] : fallbackLast || '')).trim()
      };
    }
    if (parts.length >= 3) {
      return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
    }
    if (parts.length === 2) {
      return { first: parts[0], middle: '', last: parts[1] };
    }
    return { first: parts[0] || '', middle: '', last: fallbackLast || '' };
  };
  const faLoc = splitNameParts3(person.fatherFnameLoc, person.fatherMnameLoc, person.fatherLnameLoc, person.lastNameLoc);
  const faEng = splitNameParts3(person.fatherFnameEng, person.fatherMnameEng, person.fatherLnameEng, person.lastNameEng);
  const moLoc = splitNameParts3(person.motherFnameLoc, person.motherMnameLoc, person.motherLnameLoc, person.lastNameLoc);
  const moEng = splitNameParts3(person.motherFnameEng, person.motherMnameEng, person.motherLnameEng, person.lastNameEng);

  const birthPayloadData = {
    firstNameLoc: person.firstNameLoc,
    middleNameLoc: person.middleNameLoc,
    lastNameLoc: person.lastNameLoc,
    firstNameEng: person.firstNameEng,
    middleNameEng: person.middleNameEng,
    lastNameEng: person.lastNameEng,
    birthYearLoc: nepaliToAsciiDigits(person.dobYearLoc),
    birthMonthLoc: nepaliToAsciiDigits(person.dobMonthLoc),
    birthDayLoc: nepaliToAsciiDigits(person.dobDayLoc),
    genderNp: person.genderNp || (person.role === 'wife' ? 'महिला' : 'पुरूष'),
    fatherFnameLoc: faLoc.first,
    fatherMnameLoc: faLoc.middle,
    fatherLnameLoc: faLoc.last || person.lastNameLoc,
    fatherFnameEng: faEng.first,
    fatherMnameEng: faEng.middle,
    fatherLnameEng: faEng.last || person.lastNameEng,
    fatherDobYearLoc: person.fatherDobYearLoc || '2025',
    fatherDobMonthLoc: person.fatherDobMonthLoc || '12',
    fatherDobDayLoc: person.fatherDobDayLoc || '30',
    motherFnameLoc: moLoc.first || 'श्रीमती',
    motherMnameLoc: moLoc.middle,
    motherLnameLoc: moLoc.last || person.lastNameLoc,
    motherFnameEng: moEng.first || 'Smt',
    motherMnameEng: moEng.middle,
    motherLnameEng: moEng.last || person.lastNameEng,
    motherDobYearLoc: person.motherDobYearLoc || '2030',
    motherDobMonthLoc: person.motherDobMonthLoc || '01',
    motherDobDayLoc: person.motherDobDayLoc || '02',
    phone: person.phone || ''
  };

  const postRes = await submitDonidcrBirthDirect(birthPayloadData, settings, { dryRun: false });
  if (!postRes.ok) {
    throw new Error(`Auto Birth Registration failed for ${person.firstNameEng}: ${postRes.message}`);
  }

  const status = await getDonidcrStatus();
  const fullNameEng = `${person.firstNameEng} ${person.lastNameEng || ''}`.trim();
  const dobPrefix = `${nepaliToAsciiDigits(person.dobYearLoc)}${nepaliToAsciiDigits(person.dobMonthLoc).padStart(2, '0')}${nepaliToAsciiDigits(person.dobDayLoc).padStart(2, '0')}`;
  const createdId = await fetchNewlyCreatedBirthId(status.wsUrl, fullNameEng, dobPrefix);
  if (createdId) {
    saveBirthCache(cacheKeys, createdId, { name: fullNameEng, dobPrefix });
  }
  return createdId;
}

// --- 4. CHAINED MARRIAGE REGISTRATION (विवाह दर्ता) — REVIEW OR 1-CLICK DIRECT SUBMIT ---
async function fillDonidcrMarriageForm(d = {}, settings = {}, { submitForm = false } = {}) {
  let status = await ensureDonidcrSession(settings);

  const num = (v) => nepaliToAsciiDigits(String(v || '').trim());
  const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };

  const hus = {
    role: 'husband',
    birthId: num(d.husbandBirthId),
    firstNameLoc: d.husbandFnameLoc || '',
    middleNameLoc: d.husbandMnameLoc || '',
    lastNameLoc: d.husbandLnameLoc || '',
    firstNameEng: d.husbandFnameEng || '',
    middleNameEng: d.husbandMnameEng || '',
    lastNameEng: d.husbandLnameEng || '',
    dobYearLoc: num(d.husbandDobYearLoc),
    dobMonthLoc: pad2(d.husbandDobMonthLoc),
    dobDayLoc: pad2(d.husbandDobDayLoc),
    ctzNo: num(d.husbandCtzNo),
    ctzIssueYearLoc: num(d.husbandCtzIssueYearLoc),
    ctzIssueMonthLoc: pad2(d.husbandCtzIssueMonthLoc),
    ctzIssueDayLoc: pad2(d.husbandCtzIssueDayLoc),
    ctzIssueDistrictNp: d.husbandCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    ctzIssueDistrictCd: districtNameToCode(d.husbandCtzIssueDistrictCd || d.husbandCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10'),
    fatherFnameLoc: d.husbandFatherFnameLoc || '',
    fatherMnameLoc: d.husbandFatherMnameLoc || '',
    fatherLnameLoc: d.husbandFatherLnameLoc || d.husbandLnameLoc || '',
    fatherFnameEng: d.husbandFatherFnameEng || '',
    fatherMnameEng: d.husbandFatherMnameEng || '',
    fatherLnameEng: d.husbandFatherLnameEng || d.husbandLnameEng || '',
    motherFnameLoc: d.husbandMotherFnameLoc || '',
    motherMnameLoc: d.husbandMotherMnameLoc || '',
    motherLnameLoc: d.husbandMotherLnameLoc || '',
    motherFnameEng: d.husbandMotherFnameEng || '',
    motherMnameEng: d.husbandMotherMnameEng || '',
    motherLnameEng: d.husbandMotherLnameEng || '',
    phone: num(d.phone)
  };

  const wife = {
    role: 'wife',
    birthId: num(d.wifeBirthId),
    firstNameLoc: d.wifeFnameLoc || '',
    middleNameLoc: d.wifeMnameLoc || '',
    lastNameLoc: d.wifeLnameLoc || '',
    firstNameEng: d.wifeFnameEng || '',
    middleNameEng: d.wifeMnameEng || '',
    lastNameEng: d.wifeLnameEng || '',
    dobYearLoc: num(d.wifeDobYearLoc),
    dobMonthLoc: pad2(d.wifeDobMonthLoc),
    dobDayLoc: pad2(d.wifeDobDayLoc),
    ctzNo: num(d.wifeCtzNo),
    ctzIssueYearLoc: num(d.wifeCtzIssueYearLoc),
    ctzIssueMonthLoc: pad2(d.wifeCtzIssueMonthLoc),
    ctzIssueDayLoc: pad2(d.wifeCtzIssueDayLoc),
    ctzIssueDistrictNp: d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    ctzIssueDistrictCd: districtNameToCode(d.wifeCtzIssueDistrictCd || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10'),
    fatherFnameLoc: d.wifeFatherFnameLoc || '',
    fatherMnameLoc: d.wifeFatherMnameLoc || '',
    fatherLnameLoc: d.wifeFatherLnameLoc || d.wifeLnameLoc || '',
    fatherFnameEng: d.wifeFatherFnameEng || '',
    fatherMnameEng: d.wifeFatherMnameEng || '',
    fatherLnameEng: d.wifeFatherLnameEng || d.wifeLnameEng || '',
    motherFnameLoc: d.wifeMotherFnameLoc || '',
    motherMnameLoc: d.wifeMotherMnameLoc || '',
    motherLnameLoc: d.wifeMotherLnameLoc || '',
    motherFnameEng: d.wifeMotherFnameEng || '',
    motherMnameEng: d.wifeMotherMnameEng || '',
    motherLnameEng: d.wifeMotherLnameEng || '',
    phone: num(d.phone)
  };

  // Auto-resolve/create Birth IDs safely (provided -> local cache -> 1-shot Birth POST)
  if (!hus.birthId && d.autoCreateBirthIds !== false) {
    hus.birthId = await ensureBirthIdForSpouse(hus, settings);
  }
  if (!wife.birthId && d.autoCreateBirthIds !== false) {
    wife.birthId = await ensureBirthIdForSpouse(wife, settings);
  }

  status = await getDonidcrStatus();
  try { await fetch(`${DEBUG_BASE}/json/activate/${status.targetId}`); } catch {}

  // Navigate to विवाह दर्ता -> नयाँ थप्नुहोस् if not already there
  if (!status.onMarriageForm) {
    await evalInTab(status.wsUrl, `(() => {
      const mTab = Array.from(document.querySelectorAll('a')).find(a => (a.textContent || '').includes('विवाह दर्ता'));
      if (mTab) mTab.click();
    })()`);
    await new Promise((r) => setTimeout(r, 1500));

    status = await getDonidcrStatus();
    if (status.wsUrl && !status.onMarriageForm) {
      await evalInTab(status.wsUrl, `(() => {
        const addLink = document.querySelector('li.add a[href*="MarriageRegistrationMain"]')
          || Array.from(document.querySelectorAll('a')).find(a => (a.textContent || '').trim() === 'नयाँ थप्नुहोस्');
        if (addLink) addLink.click();
      })()`);
    }

    let formReady = false;
    for (let i = 0; i < 35; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = await getDonidcrStatus();
      if (status.wsUrl) {
        try {
          const hasInput = await evalInTab(status.wsUrl, `Boolean(document.getElementById('HusbandbirthDefRegFormNo'))`);
          if (hasInput) { formReady = true; break; }
        } catch {}
      }
    }
    if (!formReady) {
      throw new Error('Could not open Marriage Registration form (विवाह दर्ता → नयाँ थप्नुहोस्). Please open it and click again.');
    }
  }

  // Trigger server-side Birth ID auto-fill if Birth IDs are available
  if (hus.birthId) {
    await evalInTab(status.wsUrl, `(() => {
      const el = document.getElementById('HusbandbirthDefRegFormNo');
      if (el) {
        el.focus();
        el.value = ${JSON.stringify(hus.birthId)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        if (window.$j) try { window.$j(el).trigger('change').trigger('blur'); } catch {}
      }
    })()`);
    await new Promise((r) => setTimeout(r, 1800));
  }
  if (wife.birthId) {
    await evalInTab(status.wsUrl, `(() => {
      const el = document.getElementById('WifebirthDefRegFormNo');
      if (el) {
        el.focus();
        el.value = ${JSON.stringify(wife.birthId)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        if (window.$j) try { window.$j(el).trigger('change').trigger('blur'); } catch {}
      }
    })()`);
    await new Promise((r) => setTimeout(r, 1800));
  }

  const marDateParts = nepaliToAsciiDigits(d.marriageDateBs || '').match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  const marY = (marDateParts ? marDateParts[1] : '') || nepaliToAsciiDigits(d.marriageYrLoc || '');
  const marM = (marDateParts ? marDateParts[2].padStart(2, '0') : '') || nepaliToAsciiDigits(d.marriageMonLoc || '').padStart(2, '0');
  const marD = (marDateParts ? marDateParts[3].padStart(2, '0') : '') || nepaliToAsciiDigits(d.marriageDayLoc || '').padStart(2, '0');

  const husDemo = inferDemographics(hus.lastNameEng || hus.lastNameLoc, 'husband');
  const wifeDemo = inferDemographics(wife.lastNameEng || wife.lastNameLoc, 'wife');

  const isBacklog = Boolean(d.isBacklog || d.oldRegFormNo);
  const regY = nepaliToAsciiDigits(d.regdtYearLoc || '');
  const regM = nepaliToAsciiDigits(d.regdtMonthLoc || '').padStart(2, '0');
  const regD = nepaliToAsciiDigits(d.regdtDayLoc || '').padStart(2, '0');
  const backlogFiscalYear = d.backlogFiscalYear || (isBacklog && regY && regM ? computeFiscalYearFromBs(regY, regM) : '');

  // Resolve ALL dates via DONIDCR's own /Home/ChangeDateToEnglish endpoint (100% exact!)
  const officialMarAd = await resolveBsDatesViaDonidcr(status.wsUrl, {
    mar: { y: marY, m: marM, d: marD },
    husCtz: { y: hus.ctzIssueYearLoc, m: hus.ctzIssueMonthLoc, d: hus.ctzIssueDayLoc },
    wifeCtz: { y: wife.ctzIssueYearLoc, m: wife.ctzIssueMonthLoc, d: wife.ctzIssueDayLoc },
    reg: { y: regY, m: regM, d: regD }
  });
  const marAd = officialMarAd.mar;
  const husCtzAd = officialMarAd.husCtz;
  const wifeCtzAd = officialMarAd.wifeCtz;
  const regAd = officialMarAd.reg;

  // Marriage Place defaults to the bride's (girl's) address in Nepal
  const regDistCd = districtNameToCode(settings.officeDistrictNp || 'सुनसरी', '10');
  const regWard = nepaliToAsciiDigits(settings.wardNoEn || settings.wardNoNp || '2') || '2';
  const marDistrictCd = districtNameToCode(
    d.marriageDistrictCd || d.marriageDistrictNp || d.wifeDistrictNp || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    regDistCd
  );
  const marMunName = d.marriageMunicipalityNp || d.wifeMunicipalityNp || '';
  const marVdcMunCd = await resolveVdcMunCodeViaDonidcr(
    status.wsUrl,
    marDistrictCd,
    d.marriageVdcMunCd || marMunName,
    marDistrictCd === regDistCd ? '10-102' : ''
  );
  const marWardNo = nepaliToAsciiDigits(d.marriageWardNo || d.wifeWardNo || '') || (marVdcMunCd === '10-102' ? regWard : '');

  // Bride's Permanent Address from her own citizenship (NOT the groom's/male's address!)
  const wifePerDistrictCd = districtNameToCode(
    d.wifeDistrictNp || d.wifeCtzIssueDistrictNp || '',
    ''
  );
  const wifePerVdcMunCd = wifePerDistrictCd
    ? await resolveVdcMunCodeViaDonidcr(
      status.wsUrl,
      wifePerDistrictCd,
      d.wifeMunicipalityNp || '',
      ''
    )
    : '';
  const wifePerWardNo = nepaliToAsciiDigits(d.wifeWardNo || '');

  const payload = {
    isBacklog,
    wifePerm: {
      districtCd: wifePerDistrictCd,
      vdcMunCd: wifePerVdcMunCd,
      wardNo: wifePerWardNo
    },
    backlog: {
      oldRegFormNo: nepaliToAsciiDigits(d.oldRegFormNo || ''),
      fiscalYear1: backlogFiscalYear,
      regdtYearLoc: regY,
      regdtMonthLoc: regY ? regM : '',
      regdtDayLoc: regY ? regD : '',
      regAd,
      vdcSecretaryFnameLoc: d.vdcSecretaryFnameLoc || '',
      vdcSecretaryMnameLoc: d.vdcSecretaryMnameLoc || '',
      vdcSecretaryLnameLoc: d.vdcSecretaryLnameLoc || '',
      vdcSecretaryFnameEng: d.vdcSecretaryFnameEng || '',
      vdcSecretaryMnameEng: d.vdcSecretaryMnameEng || '',
      vdcSecretaryLnameEng: d.vdcSecretaryLnameEng || ''
    },
    mar: {
      marriageTypeCd: d.marriageTypeCd || '1',
      marriageYrLoc: marY,
      marriageMonLoc: marM,
      marriageDayLoc: marD,
      marriageDistrictCd: marDistrictCd,
      marriageVdcMunCd: marVdcMunCd,
      marriageWardNo: marWardNo,
      marriageVillageLoc: d.marriageVillageLoc || d.wifeToleNp || '',
      marriageVillage: d.marriageVillage || d.wifeToleEn || '',
      remarksLoc: d.remarksLoc || '',
      remarksEng: d.remarksEng || ''
    },
    marAd,
    hus: {
      ...hus,
      educationCd: d.husbandEducationNp ? mapEducationToCd(d.husbandEducationNp, '') : '',
      occupationCd: String(d.husbandOccupationCd || d.husbandOccupationNp || '').trim(),
      religionCd: mapReligionToCd(d.religionNp || husDemo.religionCd),
      motherTongueCd: husDemo.motherTongueCd,
      casteCd: husDemo.casteCd
    },
    husCtzAd,
    wife: {
      ...wife,
      educationCd: d.wifeEducationNp ? mapEducationToCd(d.wifeEducationNp, '') : '',
      occupationCd: String(d.wifeOccupationCd || d.wifeOccupationNp || '').trim(),
      religionCd: mapReligionToCd(d.religionNp || wifeDemo.religionCd),
      motherTongueCd: wifeDemo.motherTongueCd,
      casteCd: wifeDemo.casteCd
    },
    wifeCtzAd,
    applicantWho: d.applicantWho || 'husband',
    phone: nepaliToAsciiDigits(d.phone || '')
  };

  const result = await evalInTab(status.wsUrl, `(async () => {
    const p = ${JSON.stringify(payload)};
    let n = 0;
    const setText = (id, val) => {
      if (val === undefined || val === null || val === '') return;
      const el = document.getElementById(id);
      if (!el || el.disabled || el.readOnly) return;
      el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.$j) try { window.$j(el).val(String(val)).trigger('change'); } catch {}
      n++;
    };
    // Safe BS + Official AD date setter (never triggers .date1 reverse AD->BS!)
    const setBsDatePair = (yId, mId, dId, y, m, d, ad, adYId, adMId, adDId) => {
      if (!y || !m || !d) return;
      const yEl = document.getElementById(yId);
      const mEl = document.getElementById(mId);
      const dEl = document.getElementById(dId);
      if (yEl && !yEl.disabled) { yEl.value = String(y); n++; }
      if (mEl && !mEl.disabled) { mEl.value = String(m).padStart(2, '0'); n++; }
      if (dEl && !dEl.disabled) { dEl.value = String(d).padStart(2, '0'); n++; }
      if (ad && ad.year && ad.month && ad.day) {
        const ay = document.getElementById(adYId);
        const am = document.getElementById(adMId);
        const adEl = document.getElementById(adDId);
        if (ay && !ay.disabled) ay.value = String(ad.year);
        if (am && !am.disabled) am.value = String(ad.month);
        if (adEl && !adEl.disabled) adEl.value = String(ad.day);
      } else if (dEl) {
        dEl.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.$j) try { window.$j(dEl).trigger('change'); } catch {}
      }
    };
    const setSel = (selId, codeId, val) => {
      if (val === undefined || val === null || val === '') return;
      const t = String(val);
      const sel = document.getElementById(selId);
      if (sel && sel.tagName === 'SELECT' && Array.from(sel.options).some(o => o.value === t)) {
        sel.value = t;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.$j) try { window.$j(sel).val(t).trigger('change'); } catch {}
        n++;
      }
      if (codeId) setText(codeId, t);
    };

    // Auto-select "अविवाहित" for any empty Previous Marital Status dropdowns (पूर्व वैवाहिक स्थिति)
    for (const sel of document.querySelectorAll('select')) {
      if (sel.value) continue;
      const opt = Array.from(sel.options).find(o => /अविवाहित|unmarried|single/i.test(o.textContent || ''));
      if (opt) {
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        n++;
      }
    }

    // Marriage event info (Place defaults to bride's / girl's address)
    setSel('ddl_MarriageType', 'txt_MarriageTypeCd', p.mar.marriageTypeCd);
    setBsDatePair('marriageYrLoc', 'marriageMonLoc', 'marriageDayLoc', p.mar.marriageYrLoc, p.mar.marriageMonLoc, p.mar.marriageDayLoc, p.marAd, 'marriageYear', 'marriageMonth', 'marriageDay');
    if (p.mar.marriageDistrictCd) {
      const distSel = document.getElementById('ddl_DistrictMarriage');
      if (distSel && distSel.value !== p.mar.marriageDistrictCd) {
        setSel('ddl_DistrictMarriage', 'txt_DistrictMarriageCd', p.mar.marriageDistrictCd);
        await new Promise(r => setTimeout(r, 650));
      }
    }
    if (p.mar.marriageVdcMunCd) {
      setSel('ddl_VDCMunMarriage', 'txt_VDCMunMarriageCd', p.mar.marriageVdcMunCd);
      await new Promise(r => setTimeout(r, 450));
    }
    if (p.mar.marriageWardNo) {
      setSel('ddl_WardMarriage', 'txt_WardMarriage', p.mar.marriageWardNo);
    }
    setText('marriageVillageLoc', p.mar.marriageVillageLoc);
    setText('marriageVillage', p.mar.marriageVillage);

    // Husband
    setText('husCtzNo', p.hus.ctzNo);
    setBsDatePair('husCtzIssueYrLoc', 'husCtzIssueMonLoc', 'husCtzIssueDayLoc', p.hus.ctzIssueYearLoc, p.hus.ctzIssueMonthLoc, p.hus.ctzIssueDayLoc, p.husCtzAd, 'husCtzIssueYear', 'husCtzIssueMonth', 'husCtzIssueDay');
    setText('husCtzIssueDistrictCd', p.hus.ctzIssueDistrictCd);
    if (p.hus.educationCd) setSel('ddl_EducationHusband', 'husEducationCd', p.hus.educationCd);
    if (p.hus.occupationCd) setSel('ddl_OccupationHusband', 'husOccupationCd', p.hus.occupationCd);
    setSel('ddl_ReligionHusband', 'husReligionCd', p.hus.religionCd);
    setSel('ddl_MotherTongueHusband', 'husMotherTongueCd', p.hus.motherTongueCd);
    if (!document.getElementById('txt_HusbandCasteCd')?.value) {
      setSel('ddl_HusbandCaste', 'txt_HusbandCasteCd', p.hus.casteCd);
    }
    // Ensure Father & Mother middle/last names are filled even if Birth ID lacked them
    if (p.hus.fatherMnameLoc) setText('husFatherMnameLoc', p.hus.fatherMnameLoc);
    if (p.hus.fatherMnameEng) setText('husFatherMnameEng', p.hus.fatherMnameEng);
    if (p.hus.motherMnameLoc) setText('husMotherMnameLoc', p.hus.motherMnameLoc);
    if (p.hus.motherLnameLoc) setText('husMotherLnameLoc', p.hus.motherLnameLoc);
    if (p.hus.motherMnameEng) setText('husMotherMnameEng', p.hus.motherMnameEng);
    if (p.hus.motherLnameEng) setText('husMotherLnameEng', p.hus.motherLnameEng);

    // Wife
    setText('wifeCtzNo', p.wife.ctzNo);
    setBsDatePair('wifeCtzIssueYrLoc', 'wifeCtzIssueMonLoc', 'wifeCtzIssueDayLoc', p.wife.ctzIssueYearLoc, p.wife.ctzIssueMonthLoc, p.wife.ctzIssueDayLoc, p.wifeCtzAd, 'wifeCtzIssueYear', 'wifeCtzIssueMonth', 'wifeCtzIssueDay');
    setText('wifeCtzIssueDistrictCd', p.wife.ctzIssueDistrictCd);
    if (p.wife.educationCd) setSel('ddl_EducationWife', 'wifeEducationCd', p.wife.educationCd);
    if (p.wife.occupationCd) setSel('ddl_OccupationWife', 'wifeOccupationCd', p.wife.occupationCd);
    setSel('ddl_ReligionWife', 'wifeReligionCd', p.wife.religionCd);
    setSel('ddl_MotherTongueWife', 'wifeMotherTongueCd', p.wife.motherTongueCd);
    if (!document.getElementById('txt_WifeCasteCd')?.value) {
      setSel('ddl_WifeCaste', 'txt_WifeCasteCd', p.wife.casteCd);
    }
    if (p.wife.fatherMnameLoc) setText('wifeFatherMnameLoc', p.wife.fatherMnameLoc);
    if (p.wife.fatherMnameEng) setText('wifeFatherMnameEng', p.wife.fatherMnameEng);
    if (p.wife.motherMnameLoc) setText('wifeMotherMnameLoc', p.wife.motherMnameLoc);
    if (p.wife.motherLnameLoc) setText('wifeMotherLnameLoc', p.wife.motherLnameLoc);
    if (p.wife.motherMnameEng) setText('wifeMotherMnameEng', p.wife.motherMnameEng);
    if (p.wife.motherLnameEng) setText('wifeMotherLnameEng', p.wife.motherLnameEng);

    // Remarks & Applicant self checkbox
    setText('remarksLoc', p.mar.remarksLoc);
    setText('remarks', p.mar.remarksEng);
    const appCb = document.getElementById(p.applicantWho === 'wife' ? 'applicantWifeSelf' : 'applicantHusbandSelf');
    if (appCb && !appCb.checked) appCb.click();
    if (p.phone) setText('applicantHusbandInfo_applicantContactNo', p.phone);

    // Bride's permanent address from her own citizenship (NOT the groom's address!)
    if (p.wifePerm && p.wifePerm.districtCd) {
      setSel('ddl_DistrictWife', 'wifePerDistrictCd', p.wifePerm.districtCd);
      await wait(450);
      if (p.wifePerm.vdcMunCd) {
        setSel('ddl_VDCMunWife', 'wifePerVdcMunCd', p.wifePerm.vdcMunCd);
        await wait(350);
      }
      if (p.wifePerm.wardNo) {
        setSel('ddl_WardWife', 'wifePerWardNo', p.wifePerm.wardNo);
      }
    }

    // Backlog / Old Marriage Registration (पुरानो विवाह दर्ता — Is BackLog)
    if (p.isBacklog && p.backlog) {
      if (p.backlog.regdtYearLoc && p.backlog.regdtMonthLoc && p.backlog.regdtDayLoc) {
        setBsDatePair('regdtYearLoc', 'regdtMonthLoc', 'regdtDayLoc', p.backlog.regdtYearLoc, p.backlog.regdtMonthLoc, p.backlog.regdtDayLoc, p.backlog.regAd, 'regdtYear', 'regdtMonth', 'regdtDay');
      }
      const chk = document.getElementById('chkIsBackLog');
      if (chk && !chk.checked) {
        chk.click();
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.$j) try { window.$j(chk).trigger('change'); } catch {}
      }
      const divBacklog = document.getElementById('divbacklog');
      if (divBacklog) divBacklog.style.display = '';
      setText('oldRegFormNo', p.backlog.oldRegFormNo);
      if (p.backlog.fiscalYear1) {
        setSel('fiscalYear1', 'tempFiscalYear', p.backlog.fiscalYear1);
      }
      setText('vdcSecretaryFnameLoc', p.backlog.vdcSecretaryFnameLoc);
      setText('vdcSecretaryMnameLoc', p.backlog.vdcSecretaryMnameLoc);
      setText('vdcSecretaryLnameLoc', p.backlog.vdcSecretaryLnameLoc);
      setText('vdcSecretaryFnameEng', p.backlog.vdcSecretaryFnameEng);
      setText('vdcSecretaryMnameEng', p.backlog.vdcSecretaryMnameEng);
      setText('vdcSecretaryLnameEng', p.backlog.vdcSecretaryLnameEng);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    return { ok: true, filledCount: n };
  })()`);

  await bringDonidcrTabToFront(status);

  if (submitForm) {
    // Allow any .date1LOC blur handlers ~400ms to finish exact server BS->AD updates, then submit directly via fetch()
    await new Promise((r) => setTimeout(r, 450));
    const t0 = Date.now();
    const postRes = await evalInTab(status.wsUrl, `(async () => {
      const form = document.querySelector('form[action*="Marriage" i]') || document.querySelector('form');
      if (!form) return { status: 0, finalUrl: location.href, html: 'No form found' };
      const fd = new FormData(form);
      fd.set('btn_Submit', 'पेश गर्नुहोस्');
      const action = form.getAttribute('action') || '/MarriageRegistrationMain/MarriageRegistrationMain';
      const r = await fetch(action, {
        method: 'POST',
        body: fd,
        credentials: 'include',
        redirect: 'follow'
      });
      const html = await r.text();
      return { status: r.status, finalUrl: r.url, html };
    })()`);
    const elapsedMs = Date.now() - t0;
    const html = postRes?.html || '';
    const finalUrl = postRes?.finalUrl || '';
    const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    const validationErrors = [
      ...cleanHtml.matchAll(/class="[^"]*(?:validation-summary-errors|field-validation-error|errorMessage|alert-danger)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|ul|p)>/gi)
    ].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const ok = /MarriageRegistrationList|MarriageRegistrationView|Success|Print|View/i.test(finalUrl);
    return {
      ok,
      submitted: ok,
      elapsedMs,
      finalUrl,
      validationErrors,
      husbandBirthId: hus.birthId,
      wifeBirthId: wife.birthId,
      filledCount: result?.filledCount || 0,
      message: ok
        ? `1-Click Marriage Registration submitted in ${(elapsedMs / 1000).toFixed(1)}s! (${finalUrl})`
        : `Marriage Direct POST returned HTTP ${postRes?.status}: ${validationErrors.join('; ') || 'Review the form in Chrome and check any highlighted fields.'}`
    };
  }

  return {
    ok: true,
    submitted: false,
    husbandBirthId: hus.birthId,
    wifeBirthId: wife.birthId,
    filledCount: result?.filledCount || 0,
    message: `Marriage Registration auto-filled (${result?.filledCount || 0} fields${hus.birthId ? `, Boy Birth ID: ${hus.birthId}` : ''}${wife.birthId ? `, Girl Birth ID: ${wife.birthId}` : ''}). Review in Chrome and click "पेश गर्नुहोस्" when ready.`
  };
}

// --- HELPER: Fetch official Marriage Detail JSON from DONIDCR (/Common/GetMarriageDetail) ---
async function fetchMarriageDetailFromDonidcr(marriageRegNo, settings = {}, _retried = false) {
  const id = nepaliToAsciiDigits(String(marriageRegNo || '').trim());
  if (!id) return null;
  const status = await ensureDonidcrSession(settings);
  const raw = await evalInTab(status.wsUrl, `(async () => {
    const r = await fetch('/Common/GetMarriageDetail?MarriageId=' + encodeURIComponent(${JSON.stringify(id)}), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
    });
    const text = await r.text();
    return { status: r.status, text };
  })()`);
  const textStr = String(raw?.text || '');
  if (/txtUsername|btnLogin|Please enter your username/i.test(textStr) && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return fetchMarriageDetailFromDonidcr(marriageRegNo, settings, true);
  }
  let obj = null;
  try {
    const first = JSON.parse(textStr);
    obj = typeof first === 'string' ? JSON.parse(first) : first;
  } catch {
    return null;
  }
  if (!obj || obj.defRegFormNo == null) return null;
  const s = (v) => (v === undefined || v === null ? '' : String(v).trim());
  const pad2 = (v) => { const n = nepaliToAsciiDigits(s(v)); return n ? n.padStart(2, '0') : ''; };
  return {
    raw: obj,
    marriageYearLoc: nepaliToAsciiDigits(s(obj.marriageYrLoc)),
    marriageMonthLoc: pad2(obj.marriageMonLoc),
    marriageDayLoc: pad2(obj.marriageDayLoc),
    gfatherFnameLoc: s(obj.husFatherFnameLoc),
    gfatherMnameLoc: s(obj.husFatherMnameLoc),
    gfatherLnameLoc: s(obj.husFatherLnameLoc),
    gfatherFnameEng: s(obj.husFatherFnameEng),
    gfatherMnameEng: s(obj.husFatherMnameEng),
    gfatherLnameEng: s(obj.husFatherLnameEng),
    fatherFnameLoc: s(obj.husFirstNameLoc),
    fatherMnameLoc: s(obj.husMiddleNameLoc),
    fatherLnameLoc: s(obj.husLastNameLoc),
    fatherFnameEng: s(obj.husFirstNameEng),
    fatherMnameEng: s(obj.husMiddleNameEng),
    fatherLnameEng: s(obj.husLastNameEng),
    fatherDobYearLoc: nepaliToAsciiDigits(s(obj.husBirthYrLoc)),
    fatherDobMonthLoc: pad2(obj.husBirthMonLoc),
    fatherDobDayLoc: pad2(obj.husBirthDayLoc),
    fatherCtzNo: nepaliToAsciiDigits(s(obj.husCtzNo)),
    fatherCtzIssueYearLoc: nepaliToAsciiDigits(s(obj.husCtzIssueYrLoc)),
    fatherCtzIssueMonthLoc: pad2(obj.husCtzIssueMonLoc),
    fatherCtzIssueDayLoc: pad2(obj.husCtzIssueDayLoc),
    fatherCtzIssueDistrictCd: s(obj.husCtzIssueDistrictCd),
    motherFnameLoc: s(obj.wifeFirstNameLoc),
    motherMnameLoc: s(obj.wifeMiddleNameLoc),
    motherLnameLoc: s(obj.wifeLastNameLoc),
    motherFnameEng: s(obj.wifeFirstNameEng),
    motherMnameEng: s(obj.wifeMiddleNameEng),
    motherLnameEng: s(obj.wifeLastNameEng),
    motherDobYearLoc: nepaliToAsciiDigits(s(obj.wifeBirthYrLoc)),
    motherDobMonthLoc: pad2(obj.wifeBirthMonLoc),
    motherDobDayLoc: pad2(obj.wifeBirthDayLoc),
    motherCtzNo: nepaliToAsciiDigits(s(obj.wifeCtzNo)),
    motherCtzIssueYearLoc: nepaliToAsciiDigits(s(obj.wifeCtzIssueYrLoc)),
    motherCtzIssueMonthLoc: pad2(obj.wifeCtzIssueMonLoc),
    motherCtzIssueDayLoc: pad2(obj.wifeCtzIssueDayLoc),
    motherCtzIssueDistrictCd: s(obj.wifeCtzIssueDistrictCd)
  };
}

// --- HELPER: Fetch official Birth Detail JSON from DONIDCR (/Common/GetBirthDetailFromMember) ---
async function fetchBirthDetailFromMember(birthId, settings = {}, _retried = false) {
  const id = nepaliToAsciiDigits(String(birthId || '').trim());
  if (!id) return null;
  const status = await ensureDonidcrSession(settings);
  const raw = await evalInTab(status.wsUrl, `(async () => {
    const r = await fetch('/Common/GetBirthDetailFromMember?BirthDefId=' + encodeURIComponent(${JSON.stringify(id)}), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
    });
    const text = await r.text();
    return { status: r.status, text };
  })()`);
  const textStr = String(raw?.text || '');
  if (/txtUsername|btnLogin|Please enter your username/i.test(textStr) && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return fetchBirthDetailFromMember(birthId, settings, true);
  }
  try {
    const first = JSON.parse(textStr);
    return typeof first === 'string' ? JSON.parse(first) : first;
  } catch {
    return null;
  }
}

// --- 5. TRUE 1-SHOT DIRECT HTTP POST FOR MARRIAGE REGISTRATION (NO SLOW FORM LOAD!) ---
function buildMarriageDirectPayload(d = {}, husBirthObj = {}, wifeBirthObj = {}, settings = {}, resolved = {}) {
  const s = (v) => (v === undefined || v === null ? '' : String(v).trim());
  const num = (v) => nepaliToAsciiDigits(s(v));
  const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };
  const officialAd = resolved.ad || {};

  const today = todayBsApprox();
  const now = new Date();
  const todayAd = {
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1).padStart(2, '0'),
    day: String(now.getDate()).padStart(2, '0')
  };

  const isBacklog = Boolean(d.isBacklog || d.oldRegFormNo);
  const regY = num(d.regdtYearLoc) || today.year;
  const regM = pad2(d.regdtMonthLoc) || today.month;
  const regD = pad2(d.regdtDayLoc) || today.day;
  const regAd = officialAd.reg?.year
    ? officialAd.reg
    : ((regY === today.year && regM === today.month && regD === today.day) ? todayAd : bsToAd(regY, regM, regD));
  const backlogFy = isBacklog
    ? (s(d.backlogFiscalYear) || computeFiscalYearFromBs(regY, regM) || '2083/84')
    : '2083/84';

  const marParts = num(d.marriageDateBs).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  const marY = (marParts ? marParts[1] : '') || num(d.marriageYrLoc) || today.year;
  const marM = pad2((marParts ? marParts[2] : '') || d.marriageMonLoc || today.month);
  const marD = pad2((marParts ? marParts[3] : '') || d.marriageDayLoc || today.day);
  const marAd = officialAd.mar?.year ? officialAd.mar : bsToAd(marY, marM, marD);

  const hb = husBirthObj || {};
  const wb = wifeBirthObj || {};

  const husLnameLoc = s(hb.lastNameLoc || d.husbandLnameLoc);
  const husLnameEng = s(hb.lastNameEng || d.husbandLnameEng);
  const wifeLnameLoc = s(wb.lastNameLoc || d.wifeLnameLoc);
  const wifeLnameEng = s(wb.lastNameEng || d.wifeLnameEng);

  const husDemo = inferDemographics(husLnameEng || husLnameLoc, 'husband');
  const wifeDemo = inferDemographics(wifeLnameEng || wifeLnameLoc, 'wife');

  const husBirthY = num(hb.birthYearLoc || d.husbandDobYearLoc);
  const husBirthM = pad2(hb.birthMonthLoc || d.husbandDobMonthLoc);
  const husBirthD = pad2(hb.birthDayLoc || d.husbandDobDayLoc);
  const husBirthAd = hb.birthYear
    ? { year: s(hb.birthYear), month: pad2(hb.birthMonth), day: pad2(hb.birthDay) }
    : (officialAd.husBirth?.year ? officialAd.husBirth : bsToAd(husBirthY, husBirthM, husBirthD));

  const wifeBirthY = num(wb.birthYearLoc || d.wifeDobYearLoc);
  const wifeBirthM = pad2(wb.birthMonthLoc || d.wifeDobMonthLoc);
  const wifeBirthD = pad2(wb.birthDayLoc || d.wifeDobDayLoc);
  const wifeBirthAd = wb.birthYear
    ? { year: s(wb.birthYear), month: pad2(wb.birthMonth), day: pad2(wb.birthDay) }
    : (officialAd.wifeBirth?.year ? officialAd.wifeBirth : bsToAd(wifeBirthY, wifeBirthM, wifeBirthD));

  const husCtzY = num(d.husbandCtzIssueYearLoc);
  const husCtzM = pad2(d.husbandCtzIssueMonthLoc);
  const husCtzD = pad2(d.husbandCtzIssueDayLoc);
  const husCtzAd = officialAd.husCtz?.year ? officialAd.husCtz : bsToAd(husCtzY, husCtzM, husCtzD);
  const husCtzDist = districtNameToCode(d.husbandCtzIssueDistrictCd || d.husbandCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');

  const wifeCtzY = num(d.wifeCtzIssueYearLoc);
  const wifeCtzM = pad2(d.wifeCtzIssueMonthLoc);
  const wifeCtzD = pad2(d.wifeCtzIssueDayLoc);
  const wifeCtzAd = officialAd.wifeCtz?.year ? officialAd.wifeCtz : bsToAd(wifeCtzY, wifeCtzM, wifeCtzD);
  const wifeCtzDist = districtNameToCode(d.wifeCtzIssueDistrictCd || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');

  const regDistCd = districtNameToCode(settings.officeDistrictNp || 'सुनसरी', '10');
  const regWard = num(settings.wardNoEn || settings.wardNoNp || '2') || '2';

  // Marriage Place defaults to the bride's (girl's) address in Nepal
  const marDistCd = resolved.marDistrictCd || districtNameToCode(
    d.marriageDistrictCd || d.marriageDistrictNp || d.wifeDistrictNp || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    regDistCd
  );
  const marVdcCd = resolved.marVdcMunCd || s(d.marriageVdcMunCd) || (marDistCd === regDistCd ? '10-102' : '');
  const marWard = num(d.marriageWardNo || d.wifeWardNo) || regWard;
  const marVillageLoc = s(d.marriageVillageLoc || d.wifeToleNp || d.marriageMunicipalityNp || d.wifeMunicipalityNp || 'इनरुवा-२');
  const marVillageEng = s(d.marriageVillage || d.wifeToleEn || 'Inaruwa-2');

  const husRelCd = mapReligionToCd(hb.fatherReligionCd || d.religionNp || husDemo.religionCd);
  const wifeRelCd = mapReligionToCd(wb.fatherReligionCd || d.religionNp || wifeDemo.religionCd);
  const husCasteCd = s(hb.casteCd || husDemo.casteCd || '0');
  const wifeCasteCd = s(wb.casteCd || wifeDemo.casteCd || '0');
  const husEduCd = d.husbandEducationNp ? mapEducationToCd(d.husbandEducationNp, '') : '';
  const wifeEduCd = d.wifeEducationNp ? mapEducationToCd(d.wifeEducationNp, '') : '';
  const husOccCd = s(d.husbandOccupationCd || d.husbandOccupationNp);
  const wifeOccCd = s(d.wifeOccupationCd || d.wifeOccupationNp);

  const husApp = d.applicantWho !== 'wife';
  const wifeApp = d.applicantWho === 'wife' || d.applicantWho === 'both' || !d.applicantWho;

  return {
    // Office & Registrar defaults (exact names from MarriageRegistrationMain HTML)
    pidNo: '28010730-00556',
    officeCd: '10-6002',
    ddOffice: '10-6002',
    regZoneCd: '2',
    regDistrictCd: regDistCd,
    regVdcMunCd: '10-102',
    regWardNo: regWard,
    vdcSecretaryCd: isBacklog ? '' : '34543',
    vdcSecretaryFnameLoc: isBacklog ? (s(d.vdcSecretaryFnameLoc) || 'मुकेश') : 'मुकेश',
    vdcSecretaryMnameLoc: isBacklog ? s(d.vdcSecretaryMnameLoc) : '',
    vdcSecretaryLnameLoc: isBacklog ? (s(d.vdcSecretaryLnameLoc) || 'पोखरेल') : 'पोखरेल',
    vdcSecretaryFnameEng: isBacklog ? (s(d.vdcSecretaryFnameEng) || 'Mukesh') : 'Mukesh',
    vdcSecretaryMnameEng: isBacklog ? s(d.vdcSecretaryMnameEng) : '',
    vdcSecretaryLnameEng: isBacklog ? (s(d.vdcSecretaryLnameEng) || 'Pokharel') : 'Pokharel',
    fiscalYear1: backlogFy,
    tempFiscalYear: isBacklog ? backlogFy : '',
    defFiscalYear: backlogFy,
    isBacklog: isBacklog ? 'true' : 'false',
    oldRegFormNo: isBacklog ? num(d.oldRegFormNo) : '',

    // Registration & Marriage Event (BS + AD)
    familyFormNo: s(d.familyFormNo),
    regdtYearLoc: regY,
    regdtMonthLoc: regM,
    regdtDayLoc: regD,
    regdtYear: regAd.year,
    regdtMonth: regAd.month,
    regdtDay: regAd.day,
    marriageTypeCd: s(d.marriageTypeCd || '1'),
    ddl_MarriageType: s(d.marriageTypeCd || '1'),
    marriageYrLoc: marY,
    marriageMonLoc: marM,
    marriageDayLoc: marD,
    marriageYear: marAd.year,
    marriageMonth: marAd.month,
    marriageDay: marAd.day,
    dartaBibahaNo: '',
    dartaBibahaNikaya: '',
    marriageSiteIsForeign: 'false',
    marriageDistrictCd: marDistCd,
    ddl_DistrictMarriage: marDistCd,
    marriageVdcMunCd: marVdcCd,
    ddl_VDCMunMarriage: marVdcCd,
    marriageWardNo: marWard,
    ddl_WardMarriage: marWard,
    marriageStreetLoc: '',
    marriageStreet: '',
    marriageVillageLoc: marVillageLoc,
    marriageVillage: marVillageEng,
    marriageHouseNo: '',

    // Husband (from BirthDetailFromMember + Citizenship)
    HusbandbirthDefRegFormNo: num(d.husbandBirthId),
    husMemberId: s(hb.memberId),
    husMemberDefinedCd: s(hb.memberDefCd),
    husFirstNameLoc: s(hb.firstNameLoc || d.husbandFnameLoc),
    husMiddleNameLoc: s(hb.middleNameLoc || d.husbandMnameLoc),
    husLastNameLoc: husLnameLoc,
    husFirstNameEng: s(hb.firstNameEng || d.husbandFnameEng),
    husMiddleNameEng: s(hb.middleNameEng || d.husbandMnameEng),
    husLastNameEng: husLnameEng,
    husBirthYrLoc: husBirthY,
    husBirthMonLoc: husBirthM,
    husBirthDayLoc: husBirthD,
    husBirthYear: husBirthAd.year,
    husBirthMonth: husBirthAd.month,
    husBirthDay: husBirthAd.day,
    husPrevMaritalStatusCd: '1', // अविवाहित
    ddl_PrevMaritalStatusHusband: '1',
    husEducationCd: husEduCd,
    ddl_EducationHusband: husEduCd,
    husOccupationCd: husOccCd,
    ddl_OccupationHusband: husOccCd,
    husReligionCd: husRelCd,
    ddl_ReligionHusband: husRelCd,
    husCasteCd: husCasteCd,
    ddl_CasteHusband: husCasteCd,
    husMotherTongueCd: husDemo.motherTongueCd,
    ddl_MotherTongueHusband: husDemo.motherTongueCd,
    husIsForeign: 'false',
    husCtzNo: num(d.husbandCtzNo),
    husCtzIssueYrLoc: husCtzY,
    husCtzIssueMonLoc: husCtzM,
    husCtzIssueDayLoc: husCtzD,
    husCtzIssueYear: husCtzAd.year,
    husCtzIssueMonth: husCtzAd.month,
    husCtzIssueDay: husCtzAd.day,
    husCtzIssueDistrictCd: husCtzDist,
    ddl_DistrictsIssueHusband: husCtzDist,
    husNidNo: '',
    husPerDistrictCd: s(hb.birthDistrictCd || regDistCd),
    ddl_DistrictHusband: s(hb.birthDistrictCd || regDistCd),
    husPerVdcMunCd: s(hb.birthVdcMunCd || '10-102'),
    ddl_VDCMunHusband: s(hb.birthVdcMunCd || '10-102'),
    husPerWardNo: s(hb.birthWardNo || regWard),
    ddl_WardHusband: s(hb.birthWardNo || regWard),
    husGfatherMemberId: s(hb.gfatherMemberId),
    husGfatherDefinedCd: s(hb.gfatherMemberDefCd),
    husGfatherFnameLoc: s(hb.gfatherFnameLoc),
    husGfatherMnameLoc: s(hb.gfatherMnameLoc),
    husGfatherLnameLoc: s(hb.gfatherLnameLoc),
    husGfatherFnameEng: s(hb.gfatherFnameEng),
    husGfatherMnameEng: s(hb.gfatherMnameEng),
    husGfatherLnameEng: s(hb.gfatherLnameEng),
    husGfatherIsForeign: 'false',
    husGmotherFnameLoc: s(hb.gmotherFnameLoc),
    husGmotherMnameLoc: s(hb.gmotherMnameLoc),
    husGmotherLnameLoc: s(hb.gmotherLnameLoc),
    husGmotherFnameEng: s(hb.gmotherFnameEng),
    husGmotherMnameEng: s(hb.gmotherMnameEng),
    husGmotherLnameEng: s(hb.gmotherLnameEng),
    husFatherMemberId: s(hb.fatherMemberId),
    husFatherDefinedCd: s(hb.fatherMemberDefCd),
    husFatherFnameLoc: s(hb.fatherFnameLoc || d.husbandFatherFnameLoc),
    husFatherMnameLoc: s(hb.fatherMnameLoc || d.husbandFatherMnameLoc),
    husFatherLnameLoc: s(hb.fatherLnameLoc || d.husbandFatherLnameLoc || husLnameLoc),
    husFatherFnameEng: s(hb.fatherFnameEng || d.husbandFatherFnameEng),
    husFatherMnameEng: s(hb.fatherMnameEng || d.husbandFatherMnameEng),
    husFatherLnameEng: s(hb.fatherLnameEng || d.husbandFatherLnameEng || husLnameEng),
    husFatherIsForeign: 'false',
    husMotherMemberId: s(hb.motherMemberId),
    husMotherDefinedCd: s(hb.motherMemberDefCd),
    husMotherFnameLoc: s(hb.motherFnameLoc || d.husbandMotherFnameLoc || 'श्रीमती'),
    husMotherMnameLoc: s(hb.motherMnameLoc || d.husbandMotherMnameLoc),
    husMotherLnameLoc: s(hb.motherLnameLoc || d.husbandMotherLnameLoc || husLnameLoc),
    husMotherFnameEng: s(hb.motherFnameEng || d.husbandMotherFnameEng || 'Smt'),
    husMotherMnameEng: s(hb.motherMnameEng || d.husbandMotherMnameEng),
    husMotherLnameEng: s(hb.motherLnameEng || d.husbandMotherLnameEng || husLnameEng),
    husMotherIsForeign: 'false',

    // Wife (from BirthDetailFromMember + Citizenship)
    WifebirthDefRegFormNo: num(d.wifeBirthId),
    wifeMemberId: s(wb.memberId),
    wifeMemberDefinedCd: s(wb.memberDefCd),
    wifeFirstNameLoc: s(wb.firstNameLoc || d.wifeFnameLoc),
    wifeMiddleNameLoc: s(wb.middleNameLoc || d.wifeMnameLoc),
    wifeLastNameLoc: wifeLnameLoc,
    wifeFirstNameEng: s(wb.firstNameEng || d.wifeFnameEng),
    wifeMiddleNameEng: s(wb.middleNameEng || d.wifeMnameEng),
    wifeLastNameEng: wifeLnameEng,
    wifeBirthYrLoc: wifeBirthY,
    wifeBirthMonLoc: wifeBirthM,
    wifeBirthDayLoc: wifeBirthD,
    wifeBirthYear: wifeBirthAd.year,
    wifeBirthMonth: wifeBirthAd.month,
    wifeBirthDay: wifeBirthAd.day,
    wifePrevMaritalStatusCd: '1', // अविवाहित
    ddl_PrevMaritalStatusWife: '1',
    wifeEducationCd: wifeEduCd,
    ddl_EducationWife: wifeEduCd,
    wifeOccupationCd: wifeOccCd,
    ddl_OccupationWife: wifeOccCd,
    wifeReligionCd: wifeRelCd,
    ddl_ReligionWife: wifeRelCd,
    wifeCasteCd: wifeCasteCd,
    ddl_CasteWife: wifeCasteCd,
    wifeMotherTongueCd: wifeDemo.motherTongueCd,
    ddl_MotherTongueWife: wifeDemo.motherTongueCd,
    wifeIsForeign: 'false',
    wifeCtzNo: num(d.wifeCtzNo),
    wifeCtzIssueYrLoc: wifeCtzY,
    wifeCtzIssueMonLoc: wifeCtzM,
    wifeCtzIssueDayLoc: wifeCtzD,
    wifeCtzIssueYear: wifeCtzAd.year,
    wifeCtzIssueMonth: wifeCtzAd.month,
    wifeCtzIssueDay: wifeCtzAd.day,
    wifeCtzIssueDistrictCd: wifeCtzDist,
    ddl_DistrictsIssueWife: wifeCtzDist,
    wifeNidNo: '',
    wifePerDistrictCd: s(resolved.wifePerDistrictCd || wb.birthDistrictCd || regDistCd),
    ddl_DistrictWife: s(resolved.wifePerDistrictCd || wb.birthDistrictCd || regDistCd),
    wifePerVdcMunCd: s(resolved.wifePerVdcMunCd || wb.birthVdcMunCd || '10-102'),
    ddl_VDCMunWife: s(resolved.wifePerVdcMunCd || wb.birthVdcMunCd || '10-102'),
    wifePerWardNo: s(resolved.wifePerWardNo || wb.birthWardNo || regWard),
    ddl_WardWife: s(resolved.wifePerWardNo || wb.birthWardNo || regWard),
    wifeGfatherMemberId: s(wb.gfatherMemberId),
    wifeGfatherDefinedCd: s(wb.gfatherMemberDefCd),
    wifeGfatherFnameLoc: s(wb.gfatherFnameLoc),
    wifeGfatherMnameLoc: s(wb.gfatherMnameLoc),
    wifeGfatherLnameLoc: s(wb.gfatherLnameLoc),
    wifeGfatherFnameEng: s(wb.gfatherFnameEng),
    wifeGfatherMnameEng: s(wb.gfatherMnameEng),
    wifeGfatherLnameEng: s(wb.gfatherLnameEng),
    wifeGfatherIsForeign: 'false',
    wifeGmotherFnameLoc: s(wb.gmotherFnameLoc),
    wifeGmotherMnameLoc: s(wb.gmotherMnameLoc),
    wifeGmotherLnameLoc: s(wb.gmotherLnameLoc),
    wifeGmotherFnameEng: s(wb.gmotherFnameEng),
    wifeGmotherMnameEng: s(wb.gmotherMnameEng),
    wifeGmotherLnameEng: s(wb.gmotherLnameEng),
    wifeFatherMemberId: s(wb.fatherMemberId),
    wifeFatherDefinedCd: s(wb.fatherMemberDefCd),
    wifeFatherFnameLoc: s(wb.fatherFnameLoc || d.wifeFatherFnameLoc),
    wifeFatherMnameLoc: s(wb.fatherMnameLoc || d.wifeFatherMnameLoc),
    wifeFatherLnameLoc: s(wb.fatherLnameLoc || d.wifeFatherLnameLoc || wifeLnameLoc),
    wifeFatherFnameEng: s(wb.fatherFnameEng || d.wifeFatherFnameEng),
    wifeFatherMnameEng: s(wb.fatherMnameEng || d.wifeFatherMnameEng),
    wifeFatherLnameEng: s(wb.fatherLnameEng || d.wifeFatherLnameEng || wifeLnameEng),
    wifeFatherIsForeign: 'false',
    wifeMotherMemberId: s(wb.motherMemberId),
    wifeMotherDefinedCd: s(wb.motherMemberDefCd),
    wifeMotherFnameLoc: s(wb.motherFnameLoc || d.wifeMotherFnameLoc || 'श्रीमती'),
    wifeMotherMnameLoc: s(wb.motherMnameLoc || d.wifeMotherMnameLoc),
    wifeMotherLnameLoc: s(wb.motherLnameLoc || d.wifeMotherLnameLoc || wifeLnameLoc),
    wifeMotherFnameEng: s(wb.motherFnameEng || d.wifeMotherFnameEng || 'Smt'),
    wifeMotherMnameEng: s(wb.motherMnameEng || d.wifeMotherMnameEng),
    wifeMotherLnameEng: s(wb.motherLnameEng || d.wifeMotherLnameEng || wifeLnameEng),
    wifeMotherIsForeign: 'false',

    // Applicants (Husband & Wife self — mirrors MarriageRegistrationMain JS checkboxes)
    applicantHusbandSelf: husApp ? 'true' : 'false',
    applicantWifeSelf: wifeApp ? 'true' : 'false',
    ChkAdhikritWarishnama: 'false',
    'applicantHusbandInfo.applicantMemberId': husApp ? s(hb.memberId) : '',
    'applicantHusbandInfo.applicantMemberDefCd': husApp ? s(hb.memberDefCd) : '',
    'applicantHusbandInfo.applicantFirstNameLoc': husApp ? s(hb.firstNameLoc || d.husbandFnameLoc) : '',
    'applicantHusbandInfo.applicantMiddleNameLoc': husApp ? s(hb.middleNameLoc || d.husbandMnameLoc) : '',
    'applicantHusbandInfo.applicantLastNameLoc': husApp ? husLnameLoc : '',
    'applicantHusbandInfo.applicantFirstName': husApp ? s(hb.firstNameEng || d.husbandFnameEng) : '',
    'applicantHusbandInfo.applicantMiddleName': husApp ? s(hb.middleNameEng || d.husbandMnameEng) : '',
    'applicantHusbandInfo.applicantLastName': husApp ? husLnameEng : '',
    'applicantHusbandInfo.applicantIsForeign': 'false',
    'applicantHusbandInfo.applicantCtzNo': husApp ? num(d.husbandCtzNo) : '',
    'applicantHusbandInfo.applicantCtzIssueYrLoc': husApp ? husCtzY : '',
    'applicantHusbandInfo.applicantCtzIssueMonLoc': husApp ? husCtzM : '',
    'applicantHusbandInfo.applicantCtzIssueDayLoc': husApp ? husCtzD : '',
    'applicantHusbandInfo.applicantCtzIssueYear': husApp ? husCtzAd.year : '',
    'applicantHusbandInfo.applicantCtzIssueMonth': husApp ? husCtzAd.month : '',
    'applicantHusbandInfo.applicantCtzIssueDay': husApp ? husCtzAd.day : '',
    'applicantHusbandInfo.applicantCtzIssueDistrictCd': husApp ? husCtzDist : '',
    'applicantHusbandInfo.applicantDistrictCd': s(hb.birthDistrictCd || regDistCd),
    'applicantHusbandInfo.applicantVdcMunCd': s(hb.birthVdcMunCd || '10-102'),
    'applicantHusbandInfo.applicantWardNo': s(hb.birthWardNo || regWard),
    'applicantHusbandInfo.applicantContactNo': num(d.phone),
    'applicantHusbandInfo.applicantEmail': '',
    'applicantHusbandInfo.appdtYearLoc': regY,
    'applicantHusbandInfo.appdtMonthLoc': regM,
    'applicantHusbandInfo.appdtDayLoc': regD,
    'applicantHusbandInfo.appdtYear': regAd.year,
    'applicantHusbandInfo.appdtMonth': regAd.month,
    'applicantHusbandInfo.appdtDay': regAd.day,

    'applicantWifeInfo.applicantMemberId': wifeApp ? s(wb.memberId) : '',
    'applicantWifeInfo.applicantMemberDefCd': wifeApp ? s(wb.memberDefCd) : '',
    'applicantWifeInfo.applicantFirstNameLoc': wifeApp ? s(wb.firstNameLoc || d.wifeFnameLoc) : '',
    'applicantWifeInfo.applicantMiddleNameLoc': wifeApp ? s(wb.middleNameLoc || d.wifeMnameLoc) : '',
    'applicantWifeInfo.applicantLastNameLoc': wifeApp ? wifeLnameLoc : '',
    'applicantWifeInfo.applicantFirstName': wifeApp ? s(wb.firstNameEng || d.wifeFnameEng) : '',
    'applicantWifeInfo.applicantMiddleName': wifeApp ? s(wb.middleNameEng || d.wifeMnameEng) : '',
    'applicantWifeInfo.applicantLastName': wifeApp ? wifeLnameEng : '',
    'applicantWifeInfo.applicantIsForeign': 'false',
    'applicantWifeInfo.applicantCtzNo': wifeApp ? num(d.wifeCtzNo) : '',
    'applicantWifeInfo.applicantCtzIssueYrLoc': wifeApp ? wifeCtzY : '',
    'applicantWifeInfo.applicantCtzIssueMonLoc': wifeApp ? wifeCtzM : '',
    'applicantWifeInfo.applicantCtzIssueDayLoc': wifeApp ? wifeCtzD : '',
    'applicantWifeInfo.applicantCtzIssueYear': wifeApp ? wifeCtzAd.year : '',
    'applicantWifeInfo.applicantCtzIssueMonth': wifeApp ? wifeCtzAd.month : '',
    'applicantWifeInfo.applicantCtzIssueDay': wifeApp ? wifeCtzAd.day : '',
    'applicantWifeInfo.applicantCtzIssueDistrictCd': wifeApp ? wifeCtzDist : '',
    'applicantWifeInfo.applicantDistrictCd': s(wb.birthDistrictCd || regDistCd),
    'applicantWifeInfo.applicantVdcMunCd': s(wb.birthVdcMunCd || '10-102'),
    'applicantWifeInfo.applicantWardNo': s(wb.birthWardNo || regWard),
    'applicantWifeInfo.applicantContactNo': num(d.phone),
    'applicantWifeInfo.applicantEmail': '',

    'applicantAdhikritWarishnamaInfo.applicantIsForeign': 'false',
    'applicantAdhikritWarishnamaInfo.applicantDistrictCd': regDistCd,
    'applicantAdhikritWarishnamaInfo.applicantVdcMunCd': '10-102',
    'applicantAdhikritWarishnamaInfo.applicantWardNo': regWard,

    remarksLoc: s(d.remarksLoc),
    remarks: s(d.remarksEng),
    btn_Submit: 'पेश गर्नुहोस्'
  };
}

async function submitDonidcrMarriageDirect(d = {}, settings = {}, { dryRun = false, _retried = false } = {}) {
  const num = (v) => nepaliToAsciiDigits(String(v || '').trim());
  const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };

  // 1. Always start from Birth: ensure Husband & Wife Birth IDs (provided -> local cache -> 1-shot Birth POST)
  const hus = {
    role: 'husband',
    birthId: num(d.husbandBirthId),
    firstNameLoc: d.husbandFnameLoc || '',
    middleNameLoc: d.husbandMnameLoc || '',
    lastNameLoc: d.husbandLnameLoc || '',
    firstNameEng: d.husbandFnameEng || '',
    middleNameEng: d.husbandMnameEng || '',
    lastNameEng: d.husbandLnameEng || '',
    dobYearLoc: num(d.husbandDobYearLoc),
    dobMonthLoc: pad2(d.husbandDobMonthLoc),
    dobDayLoc: pad2(d.husbandDobDayLoc),
    ctzNo: num(d.husbandCtzNo),
    ctzIssueDistrictCd: districtNameToCode(d.husbandCtzIssueDistrictCd || d.husbandCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10'),
    fatherFnameLoc: d.husbandFatherFnameLoc || '',
    fatherMnameLoc: d.husbandFatherMnameLoc || '',
    fatherLnameLoc: d.husbandFatherLnameLoc || d.husbandLnameLoc || '',
    fatherFnameEng: d.husbandFatherFnameEng || '',
    fatherMnameEng: d.husbandFatherMnameEng || '',
    fatherLnameEng: d.husbandFatherLnameEng || d.husbandLnameEng || '',
    motherFnameLoc: d.husbandMotherFnameLoc || '',
    motherMnameLoc: d.husbandMotherMnameLoc || '',
    motherLnameLoc: d.husbandMotherLnameLoc || '',
    motherFnameEng: d.husbandMotherFnameEng || '',
    motherMnameEng: d.husbandMotherMnameEng || '',
    motherLnameEng: d.husbandMotherLnameEng || '',
    phone: num(d.phone)
  };
  const wife = {
    role: 'wife',
    birthId: num(d.wifeBirthId),
    firstNameLoc: d.wifeFnameLoc || '',
    middleNameLoc: d.wifeMnameLoc || '',
    lastNameLoc: d.wifeLnameLoc || '',
    firstNameEng: d.wifeFnameEng || '',
    middleNameEng: d.wifeMnameEng || '',
    lastNameEng: d.wifeLnameEng || '',
    dobYearLoc: num(d.wifeDobYearLoc),
    dobMonthLoc: pad2(d.wifeDobMonthLoc),
    dobDayLoc: pad2(d.wifeDobDayLoc),
    ctzNo: num(d.wifeCtzNo),
    ctzIssueDistrictCd: districtNameToCode(d.wifeCtzIssueDistrictCd || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10'),
    fatherFnameLoc: d.wifeFatherFnameLoc || '',
    fatherMnameLoc: d.wifeFatherMnameLoc || '',
    fatherLnameLoc: d.wifeFatherLnameLoc || d.wifeLnameLoc || '',
    fatherFnameEng: d.wifeFatherFnameEng || '',
    fatherMnameEng: d.wifeFatherMnameEng || '',
    fatherLnameEng: d.wifeFatherLnameEng || d.wifeLnameEng || '',
    motherFnameLoc: d.wifeMotherFnameLoc || '',
    motherMnameLoc: d.wifeMotherMnameLoc || '',
    motherLnameLoc: d.wifeMotherLnameLoc || '',
    motherFnameEng: d.wifeMotherFnameEng || '',
    motherMnameEng: d.wifeMotherMnameEng || '',
    motherLnameEng: d.wifeMotherLnameEng || '',
    phone: num(d.phone)
  };

  if (!dryRun) {
    if (!hus.birthId) hus.birthId = await ensureBirthIdForSpouse(hus, settings);
    if (!wife.birthId) wife.birthId = await ensureBirthIdForSpouse(wife, settings);
  }

  // 2. Pull exact BirthDetail JSON from /Common/GetBirthDetailFromMember (no slow form load!)
  const husObj = (!dryRun && hus.birthId) ? (await fetchBirthDetailFromMember(hus.birthId, settings)) : {};
  const wifeObj = (!dryRun && wife.birthId) ? (await fetchBirthDetailFromMember(wife.birthId, settings)) : {};

  let status = null;
  let resolved = {};
  if (!dryRun) {
    status = await ensureDonidcrSession(settings);
    const today = todayBsApprox();
    const marParts = num(d.marriageDateBs).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    const marY = (marParts ? marParts[1] : '') || num(d.marriageYrLoc) || today.year;
    const marM = pad2((marParts ? marParts[2] : '') || d.marriageMonLoc || today.month);
    const marD = pad2((marParts ? marParts[3] : '') || d.marriageDayLoc || today.day);
    const regDistCd = districtNameToCode(settings.officeDistrictNp || 'सुनसरी', '10');
    const marDistrictCd = districtNameToCode(
      d.marriageDistrictCd || d.marriageDistrictNp || d.wifeDistrictNp || d.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
      regDistCd
    );
    const wifePerDistrictCd = districtNameToCode(
      d.wifeDistrictNp || d.wifeCtzIssueDistrictNp || '',
      ''
    );
    const [ad, marVdcMunCd, wifePerVdcMunCd] = await Promise.all([
      resolveBsDatesViaDonidcr(status.wsUrl, {
        reg: { y: num(d.regdtYearLoc) || today.year, m: pad2(d.regdtMonthLoc) || today.month, d: pad2(d.regdtDayLoc) || today.day },
        mar: { y: marY, m: marM, d: marD },
        husBirth: { y: num(husObj?.birthYearLoc || d.husbandDobYearLoc), m: pad2(husObj?.birthMonthLoc || d.husbandDobMonthLoc), d: pad2(husObj?.birthDayLoc || d.husbandDobDayLoc) },
        wifeBirth: { y: num(wifeObj?.birthYearLoc || d.wifeDobYearLoc), m: pad2(wifeObj?.birthMonthLoc || d.wifeDobMonthLoc), d: pad2(wifeObj?.birthDayLoc || d.wifeDobDayLoc) },
        husCtz: { y: num(d.husbandCtzIssueYearLoc), m: pad2(d.husbandCtzIssueMonthLoc), d: pad2(d.husbandCtzIssueDayLoc) },
        wifeCtz: { y: num(d.wifeCtzIssueYearLoc), m: pad2(d.wifeCtzIssueMonthLoc), d: pad2(d.wifeCtzIssueDayLoc) }
      }),
      resolveVdcMunCodeViaDonidcr(
        status.wsUrl,
        marDistrictCd,
        d.marriageVdcMunCd || d.marriageMunicipalityNp || d.wifeMunicipalityNp || '',
        marDistrictCd === regDistCd ? '10-102' : ''
      ),
      wifePerDistrictCd
        ? resolveVdcMunCodeViaDonidcr(
          status.wsUrl,
          wifePerDistrictCd,
          d.wifeMunicipalityNp || '',
          ''
        )
        : Promise.resolve('')
    ]);
    resolved = {
      ad,
      marDistrictCd,
      marVdcMunCd,
      wifePerDistrictCd,
      wifePerVdcMunCd,
      wifePerWardNo: num(d.wifeWardNo)
    };
  }

  const payload = buildMarriageDirectPayload(
    { ...d, husbandBirthId: hus.birthId, wifeBirthId: wife.birthId },
    husObj || {},
    wifeObj || {},
    settings,
    resolved
  );
  const endpoint = 'https://online.donidcr.gov.np/MarriageRegistrationMain/MarriageRegistrationMain';

  if (dryRun) {
    return { ok: true, dryRun: true, endpoint, fieldCount: Object.keys(payload).length, payload };
  }

  const t0 = Date.now();
  const resp = await evalInTab(status.wsUrl, `(async () => {
    const fd = new FormData();
    const data = ${JSON.stringify(payload)};
    for (const [k, v] of Object.entries(data)) {
      fd.append(k, v == null ? '' : String(v));
    }
    const r = await fetch(${JSON.stringify(endpoint)}, {
      method: 'POST',
      body: fd,
      credentials: 'include',
      redirect: 'follow'
    });
    const html = await r.text();
    return { status: r.status, finalUrl: r.url, html };
  })()`);

  const elapsedMs = Date.now() - t0;
  const html = resp?.html || '';
  const finalUrl = resp?.finalUrl || '';
  try { fs.writeFileSync(path.join(__dirname, '..', 'data', 'last-marriage-response.html'), html, 'utf8'); } catch {}

  if ((/txtUsername|btnLogin|Please enter your username/i.test(html) || /^https:\/\/online\.donidcr\.gov\.np\/?$/i.test(finalUrl)) && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return submitDonidcrMarriageDirect({ ...d, husbandBirthId: hus.birthId, wifeBirthId: wife.birthId }, settings, { dryRun, _retried: true });
  }

  const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const validationErrors = [
    ...cleanHtml.matchAll(/class="[^"]*(?:validation-summary-errors|field-validation-error|errorMessage|alert-danger)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|ul|p)>/gi)
  ].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);

  const ok = /MarriageRegistrationList|MarriageRegistrationView|Success|Print|View/i.test(finalUrl);
  return {
    ok,
    submitted: ok,
    status: resp?.status || 0,
    elapsedMs,
    finalUrl,
    validationErrors,
    husbandBirthId: hus.birthId,
    wifeBirthId: wife.birthId,
    fieldCount: Object.keys(payload).length,
    message: ok
      ? `1-Shot Direct Marriage Registration submitted in ${(elapsedMs / 1000).toFixed(1)}s! (Boy ID: ${hus.birthId}, Girl ID: ${wife.birthId})`
      : `Marriage Direct POST returned HTTP ${resp?.status}: ${validationErrors.join('; ') || 'Please check Marriage Date and Citizenship details.'}`
  };
}

// --- 6. TRUE 1-SHOT DIRECT HTTP POST FOR MIGRATION REGISTRATION (बसाइँ सराइ दर्ता) ---
function buildMigrationDirectPayload(d = {}, headBirthObj = {}, settings = {}, officialAd = {}) {
  const s = (v) => (v === undefined || v === null ? '' : String(v).trim());
  const num = (v) => nepaliToAsciiDigits(s(v));
  const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };

  const today = todayBsApprox();
  const now = new Date();
  const todayAd = {
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1).padStart(2, '0'),
    day: String(now.getDate()).padStart(2, '0')
  };

  // Rule from DONIDCR MigrationRegistrationMain: after 2077-12-02, regDate and migrantDate MUST match!
  const regY = num(d.regYearLoc) || today.year;
  const regM = pad2(d.regMonthLoc) || today.month;
  const regD = pad2(d.regDayLoc) || today.day;
  const regAd = officialAd.reg?.year
    ? officialAd.reg
    : ((regY === today.year && regM === today.month && regD === today.day) ? todayAd : bsToAd(regY, regM, regD));

  const regDistCd = districtNameToCode(settings.officeDistrictNp || 'सुनसरी', '10');
  const regWard = num(settings.wardNoEn || settings.wardNoNp || '2') || '2';

  // 'T' = सरी जाने (Out-Migration), 'F' = सरी आएको (In-Migration)
  const migrateFromFlag = s(d.migrateFrom || 'T') === 'F' ? 'F' : 'T';
  const otherDist = districtNameToCode(d.otherDistrictCd || d.otherDistrictNp || 'सुनसरी', '10');
  const otherVdc = s(d.otherVdcMunCd || '10-100');
  const otherWard = num(d.otherWardNo || '1') || '1';

  const hb = headBirthObj || {};
  const headBirthId = num(d.headBirthId);
  const headFnameLoc = s(hb.firstNameLoc || d.headFnameLoc);
  const headMnameLoc = s(hb.middleNameLoc || d.headMnameLoc);
  const headLnameLoc = s(hb.lastNameLoc || d.headLnameLoc);
  const headFnameEng = s(hb.firstNameEng || d.headFnameEng);
  const headMnameEng = s(hb.middleNameEng || d.headMnameEng);
  const headLnameEng = s(hb.lastNameEng || d.headLnameEng);
  const headFullLoc = [headFnameLoc, headMnameLoc, headLnameLoc].filter(Boolean).join(' ');
  const headFullEng = [headFnameEng, headMnameEng, headLnameEng].filter(Boolean).join(' ');

  const headBirthY = num(hb.birthYearLoc || d.headDobYearLoc);
  const headBirthM = pad2(hb.birthMonthLoc || d.headDobMonthLoc);
  const headBirthD = pad2(hb.birthDayLoc || d.headDobDayLoc);
  const headBirthAd = hb.birthYear
    ? { year: s(hb.birthYear), month: pad2(hb.birthMonth), day: pad2(hb.birthDay) }
    : (officialAd.headBirth?.year ? officialAd.headBirth : bsToAd(headBirthY, headBirthM, headBirthD));

  const ctzY = num(d.headCtzIssueYearLoc);
  const ctzM = pad2(d.headCtzIssueMonthLoc);
  const ctzD = pad2(d.headCtzIssueDayLoc);
  const ctzAd = officialAd.ctz?.year ? officialAd.ctz : bsToAd(ctzY, ctzM, ctzD);
  const ctzDist = districtNameToCode(d.headCtzIssueDistrictCd || d.headCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10');

  return {
    pidNo: '28010730-00556',
    officeCd: '10-6002',
    regZoneCd: '2',
    regDistrictCd: regDistCd,
    regVdcMunCd: '10-102',
    regWardNo: regWard,
    vdcSecretaryCd: '34543',
    vdcSecretaryFnameLoc: 'मुकेश',
    vdcSecretaryMnameLoc: '',
    vdcSecretaryLnameLoc: 'पोखरेल',
    vdcSecretaryFnameEng: 'Mukesh',
    vdcSecretaryMnameEng: '',
    vdcSecretaryLnameEng: 'Pokharel',
    fiscalYear: '2083/84',
    isBacklog: 'false',
    oldRegFormNo: '',

    migrateFrom: migrateFromFlag,
    migrateToDistrictCd: migrateFromFlag === 'T' ? regDistCd : otherDist,
    migrateToVdcMunCd: migrateFromFlag === 'T' ? '10-102' : otherVdc,
    migrateToWardNo: migrateFromFlag === 'T' ? regWard : otherWard,
    migrateToStreetLoc: '',
    migrateToStreetEng: '',
    migrateToHouseNo: '',
    migrateToVillageLoc: migrateFromFlag === 'T' ? 'इनरुवा' : s(d.otherVillageLoc),
    migrateToVillageEng: migrateFromFlag === 'T' ? 'Inaruwa' : s(d.otherVillageEng),

    migrateFromDistrictCd: migrateFromFlag === 'F' ? regDistCd : otherDist,
    migrateFromVdcMunCd: migrateFromFlag === 'F' ? '10-102' : otherVdc,
    migrateFromWardNo: migrateFromFlag === 'F' ? regWard : otherWard,
    migrateFromStreetLoc: '',
    migrateFromStreetEng: '',
    migrateFromHouseNo: '',
    migrateFromVillageLoc: migrateFromFlag === 'F' ? 'इनरुवा' : s(d.otherVillageLoc),
    migrateFromVillageEng: migrateFromFlag === 'F' ? 'Inaruwa' : s(d.otherVillageEng),

    hhFormNo: s(d.hhFormNo),
    defRegFormNo: headBirthId,
    regFormNo: '',
    birthDefRegFormNo: headBirthId,
    regYearLoc: regY,
    regMonthLoc: regM,
    regDayLoc: regD,
    regYear: regAd.year,
    regMonth: regAd.month,
    regDay: regAd.day,
    migrantYrLoc: regY,
    migrantMonLoc: regM,
    migrantDayLoc: regD,
    migrantYear: regAd.year,
    migrantMonth: regAd.month,
    migrantDay: regAd.day,
    migrantReasonCd: s(d.migrantReasonCd || '2'),
    ddl_MigrationReason: s(d.migrantReasonCd || '2'),

    headMemberId: headBirthId,
    headMemberDefCd: s(hb.memberDefCd),
    headFirstNameLoc: headFnameLoc,
    headMiddleNameLoc: headMnameLoc,
    headLastNameLoc: headLnameLoc,
    headFirstNameEng: headFnameEng,
    headMiddleNameEng: headMnameEng,
    headLastNameEng: headLnameEng,

    // Migrating family table (Row 1 = Household Head = Applicant Self '38')
    noOfMigrant: '1',
    txt_BirthRegNo1: headBirthId,
    txt_NameLoc1: headFullLoc,
    txt_Name1: headFullEng,
    hdMemberID_1: headBirthId,
    hdMemberDefID_1: s(hb.memberDefCd),
    txt_BirthYearLoc1: headBirthY,
    txt_BirthMonthLoc1: headBirthM,
    txt_BirthDayLoc1: headBirthD,
    txt_BirthYear1: headBirthAd.year,
    txt_BirthMonth1: headBirthAd.month,
    txt_BirthDay1: headBirthAd.day,
    txt_Gender1: mapGenderToCd(hb.genderCd || d.headGenderNp || 'पुरूष'),
    ddl_Gender1: mapGenderToCd(hb.genderCd || d.headGenderNp || 'पुरूष'),
    txt_CtzNo1: num(d.headCtzNo),
    txt_CtzYearLoc1: ctzY,
    txt_CtzMonthLoc1: ctzM,
    txt_CtzDayLoc1: ctzD,
    txt_CtzYear1: ctzAd.year,
    txt_CtzMonth1: ctzAd.month,
    txt_CtzDay1: ctzAd.day,
    txt_CtzDistrict1: ctzDist,
    ddl_CtzDistrict1: ctzDist,
    txt_Relation1: '38', // आफै
    ddl_Relation1: '38',
    chk_IsMigrating1: 'on',
    hidChk: ',1',

    // Applicant (Household Head self)
    'applicantInfo.applicantMemberId': headBirthId,
    'applicantInfo.applicantFatherNameLoc': s(hb.fatherFullnameLoc || [hb.fatherFnameLoc || d.headFatherFnameLoc, hb.fatherLnameLoc || d.headFatherLnameLoc].filter(Boolean).join(' ')),
    'applicantInfo.applicantFatherNameEng': s(hb.fatherFullNameEng || [hb.fatherFnameEng || d.headFatherFnameEng, hb.fatherLnameEng || d.headFatherLnameEng].filter(Boolean).join(' ')),
    'applicantInfo.applicantMotherNameLoc': s(hb.motherFullnameLoc || [hb.motherFnameLoc || d.headMotherFnameLoc || 'श्रीमती', hb.motherLnameLoc || headLnameLoc].filter(Boolean).join(' ')),
    'applicantInfo.applicantMotherNameEng': s(hb.motherFullNameEng || [hb.motherFnameEng || d.headMotherFnameEng || 'Smt', hb.motherLnameEng || headLnameEng].filter(Boolean).join(' ')),
    'applicantInfo.applicantContactNo': num(d.phone),
    'applicantInfo.applicantEmail': '',
    'applicantInfo.appdtYearLoc': regY,
    'applicantInfo.appdtMonthLoc': regM,
    'applicantInfo.appdtDayLoc': regD,
    'applicantInfo.appdtYear': regAd.year,
    'applicantInfo.appdtMonth': regAd.month,
    'applicantInfo.appdtDay': regAd.day,

    btn_Submit: 'पेश गर्नुहोस्'
  };
}

async function submitDonidcrMigrationDirect(d = {}, settings = {}, { dryRun = false, _retried = false } = {}) {
  const num = (v) => nepaliToAsciiDigits(String(v || '').trim());
  const pad2 = (v) => { const n = num(v); return n ? n.padStart(2, '0') : ''; };

  // 1. Always start from Birth: ensure Household Head's 13-digit Birth ID
  const head = {
    role: 'husband',
    birthId: num(d.headBirthId),
    firstNameLoc: d.headFnameLoc || '',
    middleNameLoc: d.headMnameLoc || '',
    lastNameLoc: d.headLnameLoc || '',
    firstNameEng: d.headFnameEng || '',
    middleNameEng: d.headMnameEng || '',
    lastNameEng: d.headLnameEng || '',
    dobYearLoc: num(d.headDobYearLoc),
    dobMonthLoc: pad2(d.headDobMonthLoc),
    dobDayLoc: pad2(d.headDobDayLoc),
    genderNp: d.headGenderNp || 'पुरूष',
    ctzNo: num(d.headCtzNo),
    ctzIssueDistrictCd: districtNameToCode(d.headCtzIssueDistrictCd || d.headCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी', '10'),
    fatherFnameLoc: d.headFatherFnameLoc || '',
    fatherLnameLoc: d.headFatherLnameLoc || d.headLnameLoc || '',
    fatherFnameEng: d.headFatherFnameEng || '',
    fatherLnameEng: d.headFatherLnameEng || d.headLnameEng || '',
    motherFnameLoc: d.headMotherFnameLoc || '',
    motherFnameEng: d.headMotherFnameEng || '',
    phone: num(d.phone)
  };

  if (!dryRun && !head.birthId) {
    head.birthId = await ensureBirthIdForSpouse(head, settings);
  }
  const headObj = (!dryRun && head.birthId) ? (await fetchBirthDetailFromMember(head.birthId, settings)) : {};
  let status = null;
  let officialAd = {};
  if (!dryRun) {
    status = await ensureDonidcrSession(settings);
    const today = todayBsApprox();
    officialAd = await resolveBsDatesViaDonidcr(status.wsUrl, {
      reg: { y: num(d.regYearLoc) || today.year, m: pad2(d.regMonthLoc) || today.month, d: pad2(d.regDayLoc) || today.day },
      headBirth: { y: num(headObj?.birthYearLoc || d.headDobYearLoc), m: pad2(headObj?.birthMonthLoc || d.headDobMonthLoc), d: pad2(headObj?.birthDayLoc || d.headDobDayLoc) },
      ctz: { y: num(d.headCtzIssueYearLoc), m: pad2(d.headCtzIssueMonthLoc), d: pad2(d.headCtzIssueDayLoc) }
    });
  }
  const payload = buildMigrationDirectPayload({ ...d, headBirthId: head.birthId }, headObj || {}, settings, officialAd);
  const endpoint = 'https://online.donidcr.gov.np/MigrationRegistrationMain/MigrationRegistrationMain';

  if (dryRun) {
    return { ok: true, dryRun: true, endpoint, fieldCount: Object.keys(payload).length, payload };
  }

  const t0 = Date.now();
  const resp = await evalInTab(status.wsUrl, `(async () => {
    const fd = new FormData();
    const data = ${JSON.stringify(payload)};
    for (const [k, v] of Object.entries(data)) {
      fd.append(k, v == null ? '' : String(v));
    }
    const r = await fetch(${JSON.stringify(endpoint)}, {
      method: 'POST',
      body: fd,
      credentials: 'include',
      redirect: 'follow'
    });
    const html = await r.text();
    return { status: r.status, finalUrl: r.url, html };
  })()`);

  const elapsedMs = Date.now() - t0;
  const html = resp?.html || '';
  const finalUrl = resp?.finalUrl || '';
  try { fs.writeFileSync(path.join(__dirname, '..', 'data', 'last-migration-response.html'), html, 'utf8'); } catch {}

  if ((/txtUsername|btnLogin|Please enter your username/i.test(html) || /^https:\/\/online\.donidcr\.gov\.np\/?$/i.test(finalUrl)) && !_retried) {
    await autoLoginDonidcr(settings, { forceRelogin: true });
    return submitDonidcrMigrationDirect({ ...d, headBirthId: head.birthId }, settings, { dryRun, _retried: true });
  }

  const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const validationErrors = [
    ...cleanHtml.matchAll(/class="[^"]*(?:validation-summary-errors|field-validation-error|errorMessage|alert-danger)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|ul|p)>/gi)
  ].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);

  const ok = /MigrationRegistrationList|MigrationRegistrationView|Success|Print|View/i.test(finalUrl);
  return {
    ok,
    submitted: ok,
    status: resp?.status || 0,
    elapsedMs,
    finalUrl,
    validationErrors,
    headBirthId: head.birthId,
    fieldCount: Object.keys(payload).length,
    message: ok
      ? `1-Shot Direct Migration Registration submitted in ${(elapsedMs / 1000).toFixed(1)}s! (Head Birth ID: ${head.birthId})`
      : `Migration Direct POST returned HTTP ${resp?.status}: ${validationErrors.join('; ') || 'Please check destination district/ward & citizenship details.'}`
  };
}

module.exports = {
  getDonidcrStatus,
  launchDebugBrowser,
  launchOrOpenDonidcrBrowser,
  autoLoginDonidcr,
  fillDonidcrBirthForm,
  verifyCimsWithDonidcr,
  fetchMarriageDetailFromDonidcr,
  fetchBirthDetailFromMember,
  buildBirthDirectPayload,
  submitDonidcrBirthDirect,
  fillDonidcrMarriageForm,
  buildMarriageDirectPayload,
  submitDonidcrMarriageDirect,
  buildMigrationDirectPayload,
  submitDonidcrMigrationDirect
};
