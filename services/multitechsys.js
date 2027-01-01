/**
 * MultiTechSys NPS (Inaruwa Municipality Official CMS) Online Chalani Service
 * Handles authenticated session login, CSRF token management, official letterhead
 * A4 preview, and direct Chalani (Dispatch) registration & printing.
 */

const MTS_ORIGIN = 'https://multitechsys.com.np';
const MTS_BASE = `${MTS_ORIGIN}/nps`;
const DEBUG_BASE = 'http://127.0.0.1:9222';
const { launchDebugBrowser } = require('./donidcrFiller');
const { adToBs, nepaliToAsciiDigits } = require('./smartDefaults');

function asciiToNepaliDigits(str) {
  return String(str || '').replace(/[0-9]/g, (d) => '०१२३४५६७८९'[Number(d)]);
}

let cachedSession = {
  username: '',
  cookie: '',
  loggedInAt: 0
};

function extractCookies(response, existingCookie = '') {
  const jar = {};
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        jar[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
      }
    }
  }
  const setCookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  for (const sc of setCookies) {
    const first = String(sc || '').split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) {
      jar[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
    }
  }
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
}

function extractCsrf(html) {
  const m = String(html || '').match(/const\s+token\s*=\s*"([^"]+)"/)
    || String(html || '').match(/name="_csrf"\s+value="([^"]+)"/i);
  return m ? m[1] : '';
}

function isLoginHtml(html, url = '') {
  return String(url).includes('/superuser/login')
    || /id="formLogin"/i.test(String(html || ''))
    || /Central Monitoring System Login/i.test(String(html || ''));
}

function absolutizeMtsUrls(html) {
  if (!html) return '';
  return String(html)
    .replace(/url\((['"]?)\/nps\//gi, `url($1${MTS_ORIGIN}/nps/`)
    .replace(/(src|href)=(['"])\/nps\//gi, `$1=$2${MTS_ORIGIN}/nps/`);
}

function injectSignatoryNameIntoPrintSign(html, signatoryName) {
  const cleanName = String(signatoryName || '').trim();
  if (!html || !cleanName) return html;
  return String(html).replace(
    /(<div\s+class=['"]print-sign['"][^>]*>\s*<div[^>]*>)([\s\S]*?)(<\/div>\s*<\/div>)/gi,
    (full, openTag, inner, closeTag) => {
      if (inner.includes(cleanName)) return full;
      const escaped = cleanName
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const updatedInner = inner.replace(
        /(<br\s*\/?>\s*)/i,
        `$1<strong>${escaped}</strong><br/>`
      );
      if (updatedInner !== inner) {
        return `${openTag}${updatedInner}${closeTag}`;
      }
      return `${openTag}<strong>${escaped}</strong><br/>${inner}${closeTag}`;
    }
  );
}

function wrapMtsPrintDocument(bodyHtml, title = 'Official Chalani Print') {
  const cleanBody = absolutizeMtsUrls(bodyHtml);
  if (/<html[\s>]/i.test(cleanBody)) {
    return cleanBody;
  }
  return `<!DOCTYPE html>
<html lang="ne">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/twitter-bootstrap/4.3.1/css/bootstrap.min.css" />
  <link rel="stylesheet" href="${MTS_BASE}/resources/mdbootstrap/css/mdb.min.css?v=v26.11.2" />
  <link rel="stylesheet" href="${MTS_BASE}/resources/mdbootstrap/css/_print.css?v=v26.11.2" />
  <link rel="stylesheet" href="${MTS_BASE}/resources/dist/css/recommendation.css?v=v26.11.2" />
  <style>
    body { background: #fff; margin: 0; padding: 12px; color: #000; }
    .print-sheet { max-width: 210mm; margin: 0 auto; background: #fff; }
    .print-content-main table { border-collapse: collapse !important; width: 100% !important; border: 1px solid #000 !important; }
    .print-content-main th, .print-content-main td { border: 1px solid #000 !important; padding: 4px 6px !important; }
    .no-print-bar {
      position: sticky; top: 0; z-index: 100; background: #0f172a; color: #fff;
      padding: 8px 14px; display: flex; align-items: center; justify-content: space-between;
      margin: -12px -12px 14px -12px; font-family: system-ui, sans-serif;
    }
    .no-print-bar button {
      background: #16a34a; color: #fff; border: none; padding: 6px 14px;
      border-radius: 6px; font-weight: 700; cursor: pointer;
    }
    @media screen {
      .print.print-min-A4 { zoom: 0.78; }
    }
    @media print {
      .no-print-bar { display: none !important; }
      body { padding: 0; }
      .print.print-min-A4 { zoom: 1; }
    }
  </style>
</head>
<body>
  <div class="no-print-bar">
    <span>🏛️ ${title}</span>
    <button onclick="window.print()">🖨️ Print Official Letter</button>
  </div>
  <div class="print print-min-A4">
    <div class="print-sheet mx-auto">
      ${cleanBody}
    </div>
  </div>
</body>
</html>`;
}

async function loginMts(username, password) {
  if (!username || !password) {
    throw new Error('MultiTechSys username and password are not configured. Please set them in Settings.');
  }
  const loginUrl = `${MTS_BASE}/superuser/login`;
  const rGet = await fetch(loginUrl, { redirect: 'manual' });
  let cookie = extractCookies(rGet);
  const loginHtml = await rGet.text();
  const csrf = extractCsrf(loginHtml);
  if (!csrf) {
    throw new Error('Could not read CSRF token from MultiTechSys login page.');
  }

  const formBody = new URLSearchParams({
    _csrf: csrf,
    username: username.trim(),
    password: password
  });
  const rPost = await fetch(loginUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': cookie,
      'Referer': loginUrl
    },
    body: formBody.toString()
  });
  cookie = extractCookies(rPost, cookie);
  const loc = rPost.headers.get('location') || '';
  if (rPost.status !== 302 || loc.includes('login') || loc.includes('error')) {
    throw new Error('MultiTechSys login failed. Please check username & password in Settings.');
  }

  cachedSession = {
    username: username.trim(),
    cookie,
    loggedInAt: Date.now()
  };
  return cookie;
}

async function getAuthenticatedCreatePage(settings, forceRelogin = false) {
  const username = (settings?.mtsUsername || '').trim();
  const password = settings?.mtsPassword || '';
  let cookie = (!forceRelogin && cachedSession.username === username && cachedSession.cookie)
    ? cachedSession.cookie
    : await loginMts(username, password);

  const createUrl = `${MTS_BASE}/superuser/dispatch/create`;
  let res = await fetch(createUrl, {
    redirect: 'manual',
    headers: { 'Cookie': cookie }
  });
  cookie = extractCookies(res, cookie);

  if (res.status === 302 || res.status === 401 || res.status === 403) {
    if (forceRelogin) {
      throw new Error('MultiTechSys session expired and re-login failed.');
    }
    return getAuthenticatedCreatePage(settings, true);
  }

  const html = await res.text();
  if (isLoginHtml(html, res.url)) {
    if (forceRelogin) {
      throw new Error('MultiTechSys redirected to login after authentication.');
    }
    return getAuthenticatedCreatePage(settings, true);
  }

  const csrf = extractCsrf(html);
  const defaultLetterNo = (html.match(/id="noOfLetter"[^>]*value="([^"]*)"/)?.[1] || '२०८३/८४').trim();
  cachedSession.cookie = cookie;
  return { cookie, csrf, defaultLetterNo };
}

function buildDispatchFormData(payload, csrf, defaultLetterNo) {
  const fd = new FormData();
  const isFree = payload.isFree !== false && !payload.receiptNumber;
  fd.append('_csrf', csrf);
  fd.append('saveAndPrint', payload.saveAndPrint ? '1' : '0');
  fd.append('id', payload.id ? String(payload.id).trim() : '');
  fd.append('branchId', payload.branchId || '');
  fd.append('dispatchType', payload.dispatchType || 'चलानी');
  fd.append('letterNumber', payload.letterNumber || defaultLetterNo || '२०८३/८४');
  fd.append('textLetterDate', String(payload.textLetterDate || '').replace(/\//g, '-'));
  fd.append('receiptNumber', isFree ? '' : (payload.receiptNumber || ''));
  fd.append('onlineTransactionNumber', isFree ? '' : (payload.onlineTransactionNumber || ''));
  fd.append('receiptRemarks', isFree ? (payload.receiptRemarks || 'निशुल्क') : (payload.receiptRemarks || ''));
  fd.append('receiverName', payload.receiverName || '');
  fd.append('receiverAddress', payload.receiverAddress || '');
  fd.append('subject', payload.subject || '');
  fd.append('postNo', payload.postNo || '');
  fd.append('bodhartha', payload.bodhartha || '');
  fd.append('certifyingAuthority', payload.certifyingAuthority || 'वडा अध्यक्ष');
  if (payload.englishDispatch) {
    fd.append('englishDispatch', 'on');
  }
  if (payload.toWhomConcern) {
    fd.append('toWhomConcern', 'on');
  }
  fd.append('remarks', payload.remarks || '');
  return fd;
}

function buildDispatchUrlParams(payload, csrf, defaultLetterNo) {
  const params = new URLSearchParams();
  const isFree = payload.isFree !== false && !payload.receiptNumber;
  params.set('_csrf', csrf);
  params.set('saveAndPrint', payload.saveAndPrint ? '1' : '0');
  params.set('id', payload.id ? String(payload.id).trim() : '');
  params.set('branchId', payload.branchId || '');
  params.set('dispatchType', payload.dispatchType || 'चलानी');
  params.set('letterNumber', payload.letterNumber || defaultLetterNo || '२०८३/८४');
  params.set('textLetterDate', String(payload.textLetterDate || '').replace(/\//g, '-'));
  params.set('receiptNumber', isFree ? '' : (payload.receiptNumber || ''));
  params.set('onlineTransactionNumber', isFree ? '' : (payload.onlineTransactionNumber || ''));
  params.set('receiptRemarks', isFree ? (payload.receiptRemarks || 'निशुल्क') : (payload.receiptRemarks || ''));
  params.set('receiverName', payload.receiverName || '');
  params.set('receiverAddress', payload.receiverAddress || '');
  params.set('subject', payload.subject || '');
  params.set('postNo', payload.postNo || '');
  params.set('bodhartha', payload.bodhartha || '');
  params.set('certifyingAuthority', payload.certifyingAuthority || 'वडा अध्यक्ष');
  if (payload.englishDispatch) {
    params.set('englishDispatch', 'on');
  }
  if (payload.toWhomConcern) {
    params.set('toWhomConcern', 'on');
  }
  params.set('remarks', payload.remarks || '');
  return params;
}

async function previewMtsChalani(settings, payload) {
  const { cookie, csrf, defaultLetterNo } = await getAuthenticatedCreatePage(settings);
  const fd = buildDispatchFormData(payload, csrf, defaultLetterNo);
  const res = await fetch(`${MTS_BASE}/superuser/dispatch/preview`, {
    method: 'POST',
    headers: {
      'Cookie': cookie,
      'X-CSRF-TOKEN': csrf,
      'Referer': `${MTS_BASE}/superuser/dispatch/create`
    },
    body: fd
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`MultiTechSys preview returned non-JSON (HTTP ${res.status}).`);
  }
  if (!json.success) {
    throw new Error(json.message || 'MultiTechSys preview failed.');
  }
  const processedBody = injectSignatoryNameIntoPrintSign(
    absolutizeMtsUrls(json.body || ''),
    payload.signatoryName
  );
  return {
    success: true,
    letterNumber: defaultLetterNo,
    bodyHtml: processedBody,
    fullHtml: wrapMtsPrintDocument(processedBody, payload.subject || 'Official Preview')
  };
}

async function submitMtsChalani(settings, payload) {
  const { cookie: initialCookie, csrf, defaultLetterNo } = await getAuthenticatedCreatePage(settings);
  const params = buildDispatchUrlParams(payload, csrf, defaultLetterNo);

  let cookie = initialCookie;
  let res = await fetch(`${MTS_BASE}/superuser/dispatch/save-or-update`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': cookie,
      'X-CSRF-TOKEN': csrf,
      'Referer': `${MTS_BASE}/superuser/dispatch/create`
    },
    body: params.toString()
  });
  cookie = extractCookies(res, cookie);

  let finalUrl = `${MTS_BASE}/superuser/dispatch/save-or-update`;
  let hops = 0;
  while ((res.status === 301 || res.status === 302 || res.status === 303) && hops < 5) {
    const loc = res.headers.get('location');
    if (!loc) break;
    finalUrl = new URL(loc, MTS_ORIGIN).href;
    res = await fetch(finalUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'Cookie': cookie }
    });
    cookie = extractCookies(res, cookie);
    hops++;
  }

  cachedSession.cookie = cookie;
  const html = await res.text();

  if (isLoginHtml(html, finalUrl)) {
    throw new Error('MultiTechSys session expired while saving. Please try again.');
  }

  // Extract Chalani No. if visible in the resulting page or print sheet
  const chalaniMatch = html.match(/चलानी\s*नं\.?\s*[:ः]?\s*([०-९0-9\/\-]+)/);
  const chalaniNo = chalaniMatch ? chalaniMatch[1].trim() : '';

  // Check if the response page itself contains a print sheet or print link
  const hasPrintSheet = /print-table-structure|print-sheet/i.test(html);
  const printLinkMatch = html.match(/href="(\/nps\/superuser\/dispatch\/[^"]*print[^"]*)"/i);
  let printHtml = '';

  if (hasPrintSheet) {
    printHtml = injectSignatoryNameIntoPrintSign(
      absolutizeMtsUrls(html),
      payload.signatoryName
    );
  } else if (payload.saveAndPrint && printLinkMatch) {
    const printUrl = new URL(printLinkMatch[1], MTS_ORIGIN).href;
    const pRes = await fetch(printUrl, { headers: { 'Cookie': cookie } });
    if (pRes.ok) {
      printHtml = injectSignatoryNameIntoPrintSign(
        absolutizeMtsUrls(await pRes.text()),
        payload.signatoryName
      );
    }
  }

  // Check for server-side validation error messages
  const errMatch = html.match(/class="[^"]*alert-danger[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const serverErr = errMatch ? errMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (serverErr && !hasPrintSheet && finalUrl.includes('create')) {
    throw new Error(serverErr);
  }

  return {
    success: true,
    chalaniNo,
    finalUrl,
    hasPrintSheet: Boolean(printHtml),
    printHtml: printHtml || '',
    message: chalaniNo
      ? `चलानी सफलतापूर्वक दर्ता भयो! (च. नं. ${chalaniNo})`
      : 'चलानी सफलतापूर्वक MultiTechSys मा दर्ता भयो!'
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

async function listMtsChalanis(settings, filters = {}) {
  const { cookie, csrf } = await getAuthenticatedCreatePage(settings);
  const params = new URLSearchParams();
  if (filters.fromDate) params.set('fromDate', String(filters.fromDate).replace(/\//g, '-'));
  if (filters.toDate) params.set('toDate', String(filters.toDate).replace(/\//g, '-'));
  if (filters.wardNumber) params.set('wardNumber', String(filters.wardNumber));
  if (filters.dispatchType) params.set('dispatchType', String(filters.dispatchType));

  const res = await fetch(`${MTS_BASE}/superuser/dispatch/find-all`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'Cookie': cookie,
      'X-CSRF-TOKEN': csrf,
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': `${MTS_BASE}/superuser/dispatch`
    },
    body: params.toString()
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`MultiTechSys list returned non-JSON (HTTP ${res.status}).`);
  }
  if (!json.success) {
    throw new Error(json.message || 'Could not fetch online Chalani list.');
  }
  let items = (Array.isArray(json.body) ? json.body : []).map((it) => {
    const letterDateBs = adToBs(it.letterDate);
    const dispatchDateBs = adToBs(it.dispatchDate);
    return {
      ...it,
      letterDateBs,
      dispatchDateBs,
      letterDateBsNp: asciiToNepaliDigits(letterDateBs),
      dispatchDateBsNp: asciiToNepaliDigits(dispatchDateBs)
    };
  });
  const totalCount = items.length;
  const q = String(filters.search || '').trim().toLowerCase();
  const qNorm = nepaliToAsciiDigits(q).replace(/-/g, '/');
  if (q) {
    items = items.filter((it) => {
      const hay = [
        it.dispatchNumber,
        it.subject,
        it.receiverName,
        it.receiverAddress,
        it.receiptNumber,
        it.dispatchType,
        it.letterDate,
        it.dispatchDate,
        it.letterDateBs,
        it.dispatchDateBs,
        it.letterDateBsNp,
        it.dispatchDateBsNp,
        it.modifiedBy
      ].map((v) => String(v || '').toLowerCase()).join(' ');
      const hayNorm = nepaliToAsciiDigits(hay).replace(/-/g, '/');
      return hay.includes(q) || hayNorm.includes(qNorm);
    });
  }
  const limit = Math.min(Math.max(Number(filters.limit) || 60, 10), 200);
  return { success: true, totalCount, matchedCount: items.length, items: items.slice(0, limit) };
}

async function getMtsChalaniForEdit(settings, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Chalani ID is required.');
  const { cookie } = await getAuthenticatedCreatePage(settings);
  const res = await fetch(`${MTS_BASE}/superuser/dispatch/${encodeURIComponent(cleanId)}/edit`, {
    headers: { 'Cookie': cookie, 'Referer': `${MTS_BASE}/superuser/dispatch` }
  });
  if (!res.ok) throw new Error(`Could not load Chalani #${cleanId} (HTTP ${res.status}).`);
  const html = await res.text();
  if (isLoginHtml(html, res.url)) {
    throw new Error('MultiTechSys session expired. Please try again.');
  }

  const getInputVal = (name) => {
    const m = html.match(new RegExp(`<input[^>]*name=["']${name}["'][^>]*value=["']([^"']*)["']`, 'i'))
      || html.match(new RegExp(`<input[^>]*value=["']([^"']*)["'][^>]*name=["']${name}["']`, 'i'));
    return m ? decodeHtmlEntities(m[1]).trim() : '';
  };
  const getSelectVal = (name) => {
    const selMatch = html.match(new RegExp(`<select[^>]*name=["']${name}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i'));
    if (!selMatch) return '';
    const optMatch = selMatch[1].match(/<option[^>]*selected[^>]*value=["']([^"']*)["']/i)
      || selMatch[1].match(/<option[^>]*value=["']([^"']*)["'][^>]*selected/i);
    return optMatch ? decodeHtmlEntities(optMatch[1]).trim() : '';
  };
  const getTextareaVal = (name) => {
    const m = html.match(new RegExp(`<textarea[^>]*name=["']${name}["'][^>]*>([\\s\\S]*?)<\\/textarea>`, 'i'));
    return m ? decodeHtmlEntities(m[1]).trim() : '';
  };
  const isChecked = (name) => {
    const m = html.match(new RegExp(`<input[^>]*name=["']${name}["'][^>]*>`, 'i'));
    return Boolean(m && /\bchecked\b/i.test(m[0]));
  };

  const receiptNumber = getInputVal('receiptNumber');
  const onlineTransactionNumber = getInputVal('onlineTransactionNumber');
  const receiptRemarks = getTextareaVal('receiptRemarks');
  const isFree = !receiptNumber || /निशुल्क/i.test(receiptRemarks);

  return {
    success: true,
    record: {
      id: cleanId,
      branchId: getSelectVal('branchId'),
      dispatchType: getSelectVal('dispatchType') || 'चलानी',
      letterNumber: getInputVal('letterNumber') || '२०८३/८४',
      textLetterDate: getInputVal('textLetterDate'),
      receiptNumber,
      onlineTransactionNumber,
      receiptRemarks: receiptRemarks || (isFree ? 'निशुल्क' : ''),
      isFree,
      receiverName: getInputVal('receiverName'),
      receiverAddress: getInputVal('receiverAddress'),
      subject: getInputVal('subject'),
      postNo: getInputVal('postNo'),
      bodhartha: getInputVal('bodhartha'),
      certifyingAuthority: getSelectVal('certifyingAuthority') || 'वडा अध्यक्ष',
      englishDispatch: isChecked('englishDispatch'),
      toWhomConcern: isChecked('toWhomConcern'),
      remarks: getTextareaVal('remarks')
    }
  };
}

async function printMtsChalaniById(settings, id, signatoryName = '') {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Chalani ID is required.');
  const { cookie } = await getAuthenticatedCreatePage(settings);
  const res = await fetch(`${MTS_BASE}/superuser/dispatch/${encodeURIComponent(cleanId)}/print`, {
    headers: { 'Cookie': cookie, 'Referer': `${MTS_BASE}/superuser/dispatch` }
  });
  if (!res.ok) throw new Error(`Could not load print sheet for Chalani #${cleanId} (HTTP ${res.status}).`);
  const html = await res.text();
  if (isLoginHtml(html, res.url)) {
    throw new Error('MultiTechSys session expired. Please try again.');
  }
  const printHtml = injectSignatoryNameIntoPrintSign(absolutizeMtsUrls(html), signatoryName);
  return { success: true, printHtml };
}

async function listMtsRecommendations(settings, filters = {}) {
  const { cookie, csrf } = await getAuthenticatedCreatePage(settings);
  const params = new URLSearchParams();
  if (filters.fromDate) params.set('fromDate', String(filters.fromDate).replace(/\//g, '-'));
  if (filters.toDate) params.set('toDate', String(filters.toDate).replace(/\//g, '-'));
  if (filters.wardNumber) params.set('wardNumber', String(filters.wardNumber));

  const res = await fetch(`${MTS_BASE}/superuser/recommendation/find-all`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'Cookie': cookie,
      'X-CSRF-TOKEN': csrf,
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': `${MTS_BASE}/superuser/recommendation`
    },
    body: params.toString()
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`MultiTechSys recommendations returned non-JSON (HTTP ${res.status}).`);
  }
  if (!json.success) {
    throw new Error(json.message || 'Could not fetch online Recommendations list.');
  }
  let items = (Array.isArray(json.body) ? json.body : []).map((it) => {
    const recommendationDateBs = adToBs(it.recommendationDate);
    return {
      ...it,
      recommendationDateBs,
      recommendationDateBsNp: asciiToNepaliDigits(recommendationDateBs)
    };
  });
  const totalCount = items.length;
  const q = String(filters.search || '').trim().toLowerCase();
  const qNorm = nepaliToAsciiDigits(q).replace(/-/g, '/');
  if (q) {
    items = items.filter((it) => {
      const hay = [
        it.dispatchNumber,
        it.personName,
        it.recommendationType,
        it.recommendationDate,
        it.recommendationDateBs,
        it.recommendationDateBsNp,
        it.modifiedBy,
        it.id
      ].map((v) => String(v || '').toLowerCase()).join(' ');
      const hayNorm = nepaliToAsciiDigits(hay).replace(/-/g, '/');
      return hay.includes(q) || hayNorm.includes(qNorm);
    });
  }
  const limit = Math.min(Math.max(Number(filters.limit) || 80, 10), 200);
  return { success: true, totalCount, matchedCount: items.length, items: items.slice(0, limit) };
}

async function getMtsRecommendationForEdit(settings, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Recommendation ID is required.');
  const { cookie } = await getAuthenticatedCreatePage(settings);
  const res = await fetch(`${MTS_BASE}/superuser/recommendation/${encodeURIComponent(cleanId)}/edit`, {
    headers: { 'Cookie': cookie, 'Referer': `${MTS_BASE}/superuser/recommendation` }
  });
  if (!res.ok) throw new Error(`Could not load Recommendation #${cleanId} (HTTP ${res.status}).`);
  const html = await res.text();
  if (isLoginHtml(html, res.url)) {
    throw new Error('MultiTechSys session expired. Please try again.');
  }

  const formMatch = html.match(/<form[^>]*save-or-update[\s\S]*?<\/form>/i);
  const formHtml = formMatch ? formMatch[0] : html;

  const getInputVal = (name) => {
    const m = formHtml.match(new RegExp(`<input[^>]*name=["']${name}["'][^>]*value=["']([^"']*)["']`, 'i'))
      || formHtml.match(new RegExp(`<input[^>]*value=["']([^"']*)["'][^>]*name=["']${name}["']`, 'i'));
    return m ? decodeHtmlEntities(m[1]).trim() : '';
  };
  const getSelectInfo = (name) => {
    const selMatch = formHtml.match(new RegExp(`<select[^>]*name=["']${name}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i'));
    if (!selMatch) return { value: '', label: '' };
    const optMatch = selMatch[1].match(/<option[^>]*selected[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/i)
      || selMatch[1].match(/<option[^>]*value=["']([^"']*)["'][^>]*selected[^>]*>([\s\S]*?)<\/option>/i);
    if (!optMatch) return { value: '', label: '' };
    return {
      value: decodeHtmlEntities(optMatch[1]).trim(),
      label: decodeHtmlEntities(optMatch[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim()
    };
  };
  const contentMatch = formHtml.match(/<textarea[^>]*name=["']content["'][^>]*>([\s\S]*?)<\/textarea>/i);
  const content = contentMatch ? decodeHtmlEntities(contentMatch[1]) : '';
  const prevFiles = [...formHtml.matchAll(/<input[^>]*name=["']previousFiles["'][^>]*value=["']([^"']*)["']/gi)]
    .map((m) => decodeHtmlEntities(m[1]).trim())
    .filter(Boolean);

  const recType = getSelectInfo('recommendationTypeId');
  const personInfo = getSelectInfo('personalInfoId');

  return {
    success: true,
    record: {
      id: getInputVal('id') || cleanId,
      dispatchId: getInputVal('dispatchId'),
      wardNumber: getInputVal('wardNumber') || '2',
      recommendationTypeId: recType.value,
      recommendationTypeLabel: recType.label,
      personalInfoId: personInfo.value,
      personNameLabel: personInfo.label,
      textDate: getInputVal('textDate'),
      content,
      previousFiles: prevFiles
    }
  };
}

async function saveMtsRecommendation(settings, payload = {}) {
  const { cookie: initialCookie, csrf } = await getAuthenticatedCreatePage(settings);
  const fd = new FormData();
  fd.set('_csrf', csrf);
  fd.set('saveAndPrint', payload.saveAndPrint ? 'true' : '');
  fd.set('id', String(payload.id || ''));
  fd.set('dispatchId', String(payload.dispatchId || ''));
  fd.set('wardNumber', String(payload.wardNumber || '2'));
  fd.set('recommendationTypeId', String(payload.recommendationTypeId || ''));
  fd.set('personalInfoId', String(payload.personalInfoId || ''));
  fd.set('textDate', String(payload.textDate || '').replace(/\//g, '-'));
  fd.set('content', String(payload.content || ''));
  if (Array.isArray(payload.previousFiles)) {
    for (const pf of payload.previousFiles) {
      if (pf) fd.append('previousFiles', String(pf));
    }
  }

  let cookie = initialCookie;
  let res = await fetch(`${MTS_BASE}/superuser/recommendation/save-or-update`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Cookie': cookie,
      'X-CSRF-TOKEN': csrf,
      'Referer': `${MTS_BASE}/superuser/recommendation/${encodeURIComponent(payload.id || '')}/edit`
    },
    body: fd
  });
  cookie = extractCookies(res, cookie);

  let finalUrl = `${MTS_BASE}/superuser/recommendation/save-or-update`;
  let hops = 0;
  while ((res.status === 301 || res.status === 302 || res.status === 303) && hops < 5) {
    const loc = res.headers.get('location');
    if (!loc) break;
    finalUrl = new URL(loc, MTS_ORIGIN).href;
    res = await fetch(finalUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'Cookie': cookie }
    });
    cookie = extractCookies(res, cookie);
    hops++;
  }

  cachedSession.cookie = cookie;
  const html = await res.text();
  if (isLoginHtml(html, finalUrl)) {
    throw new Error('MultiTechSys session expired while saving recommendation. Please try again.');
  }

  const hasPrintSheet = /print-table-structure|print-sheet/i.test(html);
  let printHtml = '';
  if (hasPrintSheet) {
    printHtml = injectSignatoryNameIntoPrintSign(absolutizeMtsUrls(html), payload.signatoryName);
  } else if (payload.saveAndPrint && payload.id) {
    const pr = await printMtsRecommendationById(settings, payload.id, payload.signatoryName);
    printHtml = pr.printHtml || '';
  }

  return {
    success: true,
    finalUrl,
    hasPrintSheet: Boolean(printHtml),
    printHtml,
    message: 'सिफारिस सफलतापूर्वक MultiTechSys मा अद्यावधिक भयो!'
  };
}

async function printMtsRecommendationById(settings, id, signatoryName = '') {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Recommendation ID is required.');
  const { cookie } = await getAuthenticatedCreatePage(settings);
  const res = await fetch(`${MTS_BASE}/superuser/recommendation/${encodeURIComponent(cleanId)}/print`, {
    headers: { 'Cookie': cookie, 'Referer': `${MTS_BASE}/superuser/recommendation` }
  });
  if (!res.ok) throw new Error(`Could not load print sheet for Recommendation #${cleanId} (HTTP ${res.status}).`);
  const html = await res.text();
  if (isLoginHtml(html, res.url)) {
    throw new Error('MultiTechSys session expired. Please try again.');
  }
  const printHtml = injectSignatoryNameIntoPrintSign(absolutizeMtsUrls(html), signatoryName);
  return { success: true, printHtml };
}

async function evalInCdpTab(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = Math.floor(Math.random() * 1e6);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP evaluation timed out'));
    }, 10000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true }
      }));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === id) {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          resolve(msg.result?.result?.value);
        }
      } catch {}
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function openAndAutoLoginMtsBrowser(settings = {}) {
  const targetUrl = `${MTS_BASE}/superuser/dispatch`;
  const username = String(settings.mtsUsername || '').trim();
  const password = String(settings.mtsPassword || '');

  // 1. Ensure Chrome debug port 9222 is running
  let tabs = null;
  try {
    const r = await fetch(`${DEBUG_BASE}/json`, { signal: AbortSignal.timeout(1500) });
    if (r.ok) tabs = await r.json();
  } catch {}

  if (!Array.isArray(tabs)) {
    await launchDebugBrowser(targetUrl);
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 600));
      try {
        const r = await fetch(`${DEBUG_BASE}/json`, { signal: AbortSignal.timeout(1500) });
        if (r.ok) {
          tabs = await r.json();
          if (Array.isArray(tabs) && tabs.length > 0) break;
        }
      } catch {}
    }
  }

  if (!Array.isArray(tabs)) {
    throw new Error('Could not connect to Chrome debug port 9222.');
  }

  // 2. Reuse existing MultiTechSys tab or open a new one
  let tab = tabs.find((t) => t.type === 'page' && String(t.url || '').includes('multitechsys.com.np'));
  if (!tab) {
    const created = await fetch(`${DEBUG_BASE}/json/new?${targetUrl}`, { method: 'PUT' });
    if (created.ok) tab = await created.json();
  }
  if (!tab || !tab.webSocketDebuggerUrl) {
    throw new Error('Could not open MultiTechSys tab in Chrome.');
  }

  try { await fetch(`${DEBUG_BASE}/json/activate/${tab.id}`); } catch {}

  // 3. Wait for page load & auto-login if redirected to /superuser/login
  let autoLoggedIn = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((r) => setTimeout(r, 800));
    try {
      const state = await evalInCdpTab(tab.webSocketDebuggerUrl, `(() => {
        const u = document.getElementById('username');
        const p = document.getElementById('password');
        const f = document.getElementById('formLogin');
        if (u && p && f) {
          return { onLogin: true, url: location.href };
        }
        return { onLogin: false, url: location.href, ready: document.readyState };
      })()`);

      if (state?.onLogin) {
        if (!username || !password) {
          return {
            success: true,
            autoLoggedIn: false,
            message: 'MultiTechSys opened — please configure username & password in Settings for auto-login.'
          };
        }
        await evalInCdpTab(tab.webSocketDebuggerUrl, `(() => {
          const u = document.getElementById('username');
          const p = document.getElementById('password');
          const btn = document.querySelector('.btn-login') || document.querySelector('#formLogin button');
          if (u && p) {
            u.value = ${JSON.stringify(username)};
            u.dispatchEvent(new Event('input', { bubbles: true }));
            u.dispatchEvent(new Event('change', { bubbles: true }));
            p.value = ${JSON.stringify(password)};
            p.dispatchEvent(new Event('input', { bubbles: true }));
            p.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof proceedLogin === 'function' && btn) {
              proceedLogin(btn);
            } else if (btn) {
              btn.click();
            } else {
              document.getElementById('formLogin')?.submit();
            }
          }
          return true;
        })()`);
        autoLoggedIn = true;
        break;
      }
      if (state?.url && state.url.includes('multitechsys.com.np/nps/superuser/') && !state.url.includes('login') && state.ready === 'complete') {
        break;
      }
    } catch {}
  }

  return {
    success: true,
    autoLoggedIn,
    message: autoLoggedIn
      ? '✓ MultiTechSys Darta/Chalani opened & logged in automatically!'
      : '✓ MultiTechSys Darta/Chalani opened in Chrome!'
  };
}

module.exports = {
  MTS_BASE,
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
};
