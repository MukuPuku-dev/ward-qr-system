let state = {
  info: null,
  settings: null,
  services: [],
  submissions: [],
  selectedId: null
};

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3200);
}

function statusLabel(status) {
  const map = {
    analyzing: 'Analyzing AI...',
    ready_for_review: 'Needs Review',
    printing: 'Printing...',
    printed: 'Printed',
    error: 'Error'
  };
  return map[status] || status;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

async function loadServices() {
  const res = await fetch('/api/services');
  const data = await res.json();
  state.services = data.services || [];
  const sel = document.getElementById('editServiceType');
  if (sel) {
    sel.innerHTML = '';
    for (const s of state.services) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.icon} ${s.titleNp} (${s.titleEn})`;
      sel.appendChild(opt);
    }
  }
}

function getServiceMeta(id) {
  return state.services.find((s) => s.id === id) || state.services[0] || { icon: '🪪', titleNp: 'नागरिकता प्रतिलिपी', extraFields: [] };
}

function renderServiceExtraFields(serviceId, formData = {}) {
  const container = document.getElementById('serviceExtraSection');
  if (!container) return;
  container.innerHTML = '';
  // Dedicated services have their own structured sections — avoid duplicate fields
  if (
    serviceId === 'english_relationship' ||
    serviceId === 'nepali_relationship' ||
    serviceId === 'marriage_registration' ||
    serviceId === 'birth_registration' ||
    serviceId === 'birth_copy' ||
    serviceId === 'migration_registration'
  ) return;
  const svc = getServiceMeta(serviceId);
  if (!svc.extraFields || svc.extraFields.length === 0) return;

  for (const f of svc.extraFields) {
    // For citizenship_copy, fullNameNp/fullNameEn/citizenshipNo/dobBs already exist in Section 1 below — keep only Reason
    if (serviceId === 'citizenship_copy' && ['fullNameNp', 'fullNameEn', 'citizenshipNo', 'dobBs'].includes(f.name)) continue;
    const wrap = document.createElement('div');
    wrap.className = 'field' + (f.type === 'textarea' ? ' span-2' : '');
    const label = document.createElement('label');
    label.textContent = `${f.labelNp} (${f.labelEn})`;
    wrap.appendChild(label);

    let el;
    if (f.type === 'textarea') {
      el = document.createElement('textarea');
      el.rows = 3;
      el.style.padding = '8px 10px';
      el.style.border = '1px solid #cbd5e1';
      el.style.borderRadius = '7px';
      el.style.fontFamily = 'inherit';
    } else if (f.type === 'select') {
      el = document.createElement('select');
      for (const optVal of f.options || []) {
        const opt = document.createElement('option');
        opt.value = optVal;
        opt.textContent = optVal;
        el.appendChild(opt);
      }
    } else {
      el = document.createElement('input');
    }
    el.name = f.name;
    el.value = formData[f.name] || f.defaultValue || '';
    wrap.appendChild(el);
    container.appendChild(wrap);
  }
}

async function loadInfo() {
  const res = await fetch('/api/info');
  const info = await res.json();
  state.info = info;
  state.settings = info.settings;

  document.getElementById('serverUrlLabel').textContent = `Permanent QR: ${info.permanentPublicUrl || info.uploadUrl} · Local: ${info.localUploadUrl || ''}`;
  document.getElementById('miniQrUrl').textContent = info.permanentPublicUrl || info.uploadUrl;
  if (info.permanentQrDataUrl || info.qrDataUrl) {
    document.getElementById('miniQrImg').src = info.permanentQrDataUrl || info.qrDataUrl;
  }
  if (info.firebaseSync) updateCloudSyncButton(info.firebaseSync);
  else if (info.tunnel) updateTunnelButton(info.tunnel);

  // Update auto-print toggle UI
  const toggle = document.getElementById('autoPrintToggle');
  toggle.checked = Boolean(info.settings.autoPrint);
  updateModeLabels(toggle.checked);
  syncSignatoryQuickSelect(info.settings);

  // Update printer pill
  const activePrinter = info.settings.printerName || info.defaultPrinter || 'System Default';
  document.getElementById('printerPill').textContent = `🖨️ ${activePrinter}`;

  // Populate printers in settings modal
  const printerSelect = document.getElementById('printerSelect');
  printerSelect.innerHTML = `<option value="">(System Default: ${info.defaultPrinter || 'Auto'})</option>`;
  for (const p of info.printers || []) {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = p.name + (p.isDefault ? ' (Default)' : '');
    printerSelect.appendChild(opt);
  }
}

function updateModeLabels(isAuto) {
  document.getElementById('reviewModeLabel').classList.toggle('active-review', !isAuto);
  document.getElementById('autoModeLabel').classList.toggle('active-auto', isAuto);
}

async function loadSubmissions() {
  const res = await fetch('/api/submissions');
  state.submissions = await res.json();
  renderQueue();
  if (state.selectedId) {
    const stillExists = state.submissions.find((s) => s.id === state.selectedId);
    if (stillExists) renderDetail(stillExists);
    else selectSubmission(state.submissions[0]?.id || null);
  } else if (state.submissions.length > 0) {
    selectSubmission(state.submissions[0].id);
  }
}

function renderQueue() {
  const listEl = document.getElementById('queueList');
  document.getElementById('queueCount').textContent = `${state.submissions.length} submission${state.submissions.length === 1 ? '' : 's'}`;

  if (state.submissions.length === 0) {
    listEl.innerHTML = `<div class="empty-queue">Waiting for citizens to scan the QR code and upload their citizenship photo...</div>`;
    return;
  }

  listEl.innerHTML = '';
  for (const sub of state.submissions) {
    const div = document.createElement('div');
    div.className = 'queue-item' + (sub.id === state.selectedId ? ' selected' : '');
    const childFallbackNp = [sub.formData?.firstNameLoc, sub.formData?.middleNameLoc, sub.formData?.lastNameLoc].filter(Boolean).join(' ');
    const childFallbackEn = [sub.formData?.firstNameEng, sub.formData?.middleNameEng, sub.formData?.lastNameEng].filter(Boolean).join(' ');
    const name = sub.formData?.fullNameNp || childFallbackNp || sub.formData?.fullNameEn || childFallbackEn || 'Processing citizenship...';
    const svc = getServiceMeta(sub.formData?.serviceType || sub.serviceType);
    const citNo = sub.formData?.citizenshipNo ? `ना.प्र.नं. ${sub.formData.citizenshipNo}` : 'Analyzing photo...';
    div.innerHTML = `
      <div class="qi-top">
        <span class="qi-token">#${String(sub.tokenNumber).padStart(3, '0')}${sub.shortRef ? ` · ${escapeHtml(sub.shortRef)}` : ''} · ${svc.icon} ${escapeHtml(svc.titleNp)}</span>
        <span class="status-badge status-${sub.status}">${statusLabel(sub.status)}</span>
      </div>
      <div class="qi-name">${escapeHtml(name)}</div>
      <div class="qi-sub">${escapeHtml(citNo)} · ${formatTime(sub.createdAt)}</div>
    `;
    div.onclick = () => selectSubmission(sub.id);
    listEl.appendChild(div);
  }
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function selectSubmission(id) {
  state.selectedId = id;
  renderQueue();
  const sub = state.submissions.find((s) => s.id === id);
  if (!sub) {
    document.getElementById('emptyWorkspace').style.display = 'flex';
    document.getElementById('detailView').style.display = 'none';
    return;
  }
  document.getElementById('emptyWorkspace').style.display = 'none';
  document.getElementById('detailView').style.display = 'flex';
  renderDetail(sub);
}

function renderDetail(sub) {
  document.getElementById('detailToken').textContent = `#${String(sub.tokenNumber).padStart(3, '0')}${sub.shortRef ? ` · ${sub.shortRef}` : ''}`;
  const detailChildNp = [sub.formData?.firstNameLoc, sub.formData?.middleNameLoc, sub.formData?.lastNameLoc].filter(Boolean).join(' ');
  const detailChildEn = [sub.formData?.firstNameEng, sub.formData?.middleNameEng, sub.formData?.lastNameEng].filter(Boolean).join(' ');
  document.getElementById('detailName').textContent =
    sub.formData?.fullNameNp || detailChildNp || sub.formData?.fullNameEn || detailChildEn || 'Analyzing Citizenship Photo...';

  const statusEl = document.getElementById('detailStatus');
  statusEl.textContent = statusLabel(sub.status);
  statusEl.className = `status-badge status-${sub.status}`;

  let meta = `Uploaded at ${formatTime(sub.createdAt)}`;
  if (sub.printedAt) {
    meta += ` · Printed (${sub.printMode || 'manual'}) on ${sub.printedOn || 'printer'} at ${formatTime(sub.printedAt)}`;
  }
  document.getElementById('detailMeta').textContent = meta;

  // Alert banner (errors or AI confidence notes)
  const banner = document.getElementById('alertBanner');
  if (sub.status === 'error' && sub.errorMessage) {
    banner.style.display = 'block';
    banner.className = 'alert-banner error';
    banner.textContent = `Error: ${sub.errorMessage}`;
  } else if (sub.formData?.confidenceNotes) {
    banner.style.display = 'block';
    banner.className = 'alert-banner';
    banner.textContent = `ℹ️ ${sub.formData.confidenceNotes}`;
  } else {
    banner.style.display = 'none';
  }

  // Photos / Uploaded Documents
  const photosEl = document.getElementById('photosContainer');
  photosEl.innerHTML = '';
  const renderDocCard = (label, url) => {
    const isPdf = url.toLowerCase().endsWith('.pdf');
    return `
      <div class="photo-card">
        <label>${label}</label>
        ${isPdf
          ? `<a href="${url}" target="_blank" class="btn btn-outline" style="display:block; text-align:center; text-decoration:none;">📑 Open Uploaded PDF</a>`
          : `<img src="${url}" alt="${label}" onclick="window.open('${url}', '_blank')" />`}
      </div>`;
  };
  if (sub.frontImageUrl) photosEl.innerHTML += renderDocCard('1. Front Side (अगाडिको भाग)', sub.frontImageUrl);
  if (sub.backImageUrl) photosEl.innerHTML += renderDocCard('2. Back Side (पछाडिको भाग)', sub.backImageUrl);
  if (sub.supportingImageUrl) photosEl.innerHTML += renderDocCard('3. Supporting / Parents Doc (थप कागजात)', sub.supportingImageUrl);
  if (sub.parentsImageUrl) photosEl.innerHTML += renderDocCard('4. Parents Citizenship (अभिभावकको नागरिकता)', sub.parentsImageUrl);
  if (Array.isArray(sub.familyDocUrls) && sub.familyDocUrls.length > 0) {
    sub.familyDocUrls.forEach((u, idx) => {
      photosEl.innerHTML += renderDocCard(`Family Member Doc #${idx + 1} (परिवारको कागजात)`, u);
    });
  }
  if (Array.isArray(sub.photocopyUrls) && sub.photocopyUrls.length > 0) {
    sub.photocopyUrls.forEach((u, idx) => {
      photosEl.innerHTML += renderDocCard(`🖨️ Photocopy Page #${idx + 1}`, u);
    });
  }
  if (!sub.frontImageUrl && !sub.backImageUrl && !sub.supportingImageUrl && !sub.parentsImageUrl && !(sub.familyDocUrls && sub.familyDocUrls.length) && !(sub.photocopyUrls && sub.photocopyUrls.length)) {
    photosEl.innerHTML = `<div class="no-photo">Demo submission (no uploaded photo).<br/>Scan the QR code on a phone to upload real documents!</div>`;
  }

  // Populate editable fields
  const form = document.getElementById('editForm');
  const fd = sub.formData || {};
  const svcId = fd.serviceType || sub.serviceType || 'citizenship_copy';
  const svc = getServiceMeta(svcId);
  const chip = document.getElementById('detailServiceChip');
  if (chip) chip.textContent = `${svc.icon} ${svc.titleNp}`;

  const svcSelect = document.getElementById('editServiceType');
  if (svcSelect) svcSelect.value = svcId;
  renderServiceExtraFields(svcId, fd);

  applyServiceVisibility(svcId);

  // For legacy birth submissions where only childDobBs/marriageDateBs/childGender was saved, backfill structured fields
  const effectiveFd = { ...fd };
  if (svcId === 'birth_registration' || svcId === 'birth_copy') {
    const parseBs = (str) => {
      const ascii = String(str || '').replace(/[०-९]/g, (ch) => '0123456789'['०१२३४५६७८९'.indexOf(ch)]);
      const m = ascii.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
      return m ? { y: m[1], m: m[2].padStart(2, '0'), d: m[3].padStart(2, '0') } : null;
    };
    if (!effectiveFd.birthYearLoc && effectiveFd.childDobBs) {
      const p = parseBs(effectiveFd.childDobBs);
      if (p) { effectiveFd.birthYearLoc = p.y; effectiveFd.birthMonthLoc = p.m; effectiveFd.birthDayLoc = p.d; }
    }
    if (!effectiveFd.marriageYearLoc && effectiveFd.marriageDateBs) {
      const p = parseBs(effectiveFd.marriageDateBs);
      if (p) { effectiveFd.marriageYearLoc = p.y; effectiveFd.marriageMonthLoc = p.m; effectiveFd.marriageDayLoc = p.d; }
    }
    if (!effectiveFd.genderNp) effectiveFd.genderNp = effectiveFd.childGender || 'पुरूष';
    if (!effectiveFd.informantRole) effectiveFd.informantRole = 'बाबु';
    if (!effectiveFd.birthSiteNp) effectiveFd.birthSiteNp = 'अस्पताल';
    if (!effectiveFd.birthHelperNp) effectiveFd.birthHelperNp = 'डाक्टर';
    if (!effectiveFd.birthProcessNp) effectiveFd.birthProcessNp = 'सामान्य';
  }

  for (const input of form.querySelectorAll('input[name], select[name], textarea[name]')) {
    if (input.name === 'serviceType') continue;
    if (input.type === 'checkbox') {
      input.checked = Boolean(effectiveFd[input.name] || (input.name === 'isBacklog' && svcId === 'birth_copy'));
    } else {
      input.value = effectiveFd[input.name] || '';
    }
  }

  if (svcId === 'birth_registration' || svcId === 'birth_copy') {
    const gfDet = document.getElementById('birthGrandfatherDetails');
    if (gfDet) gfDet.open = Boolean(effectiveFd.gfatherFnameLoc || effectiveFd.gfatherFnameEng);
    const marDet = document.getElementById('birthMarriageDetails');
    if (marDet) marDet.open = Boolean(effectiveFd.marriageRegNo || effectiveFd.marriageYearLoc);
    const blDet = document.getElementById('birthBacklogDetails');
    if (blDet) blDet.open = Boolean(svcId === 'birth_copy' || effectiveFd.isBacklog || effectiveFd.oldRegFormNo);
  }

  if (svcId === 'english_relationship' || svcId === 'nepali_relationship') {
    renderStaffRelationshipTable(svcId, fd);
  }

  // Render AI Staff Insights & live readiness checklist
  renderStaffInsights(sub, fd);
  updatePersonCimsButtons(sub);
  validateScriptFields();

  // Refresh preview iframe
  const iframe = document.getElementById('previewFrame');
  iframe.src = `/api/submissions/${sub.id}/preview?t=${Date.now()}`;
}

function getMissingFieldsForService(svcId, fd) {
  const missing = [];
  const need = (name, label) => {
    const v = fd[name];
    if (v === undefined || v === null || String(v).trim() === '') {
      missing.push({ name, label });
    }
  };
  if (svcId === 'birth_registration' || svcId === 'birth_copy') {
    need('firstNameLoc', 'Child First (NP)');
    need('lastNameLoc', 'Child Last (NP)');
    need('firstNameEng', 'Child First (EN)');
    need('lastNameEng', 'Child Last (EN)');
    need('birthYearLoc', 'Child DOB Year');
    need('birthMonthLoc', 'Child DOB Month');
    need('birthDayLoc', 'Child DOB Day');
    if (!fd.fatherFnameLoc && !fd.motherFnameLoc) {
      missing.push({ name: 'fatherFnameLoc', label: 'Father or Mother Name (NP)' });
    }
    if (svcId === 'birth_copy' || fd.isBacklog) {
      need('oldRegFormNo', 'Old Reg No.');
      need('regdtYearLoc', 'Old Reg Year');
      need('backlogFiscalYear', 'Fiscal Year');
      need('vdcSecretaryFnameLoc', 'Old Registrar First (NP)');
      need('vdcSecretaryLnameLoc', 'Old Registrar Last (NP)');
    }
  } else if (svcId === 'marriage_registration') {
    need('marriageDateBs', 'Marriage Date (BS)');
    need('husbandFnameLoc', 'Husband Name (NP)');
    need('husbandCtzNo', 'Husband Ctz No.');
    need('wifeFnameLoc', 'Wife Name (NP)');
    need('wifeCtzNo', 'Wife Ctz No.');
  } else if (svcId === 'migration_registration') {
    need('headFnameLoc', 'Head Name (NP)');
    need('headLnameLoc', 'Head Surname (NP)');
    need('headDobYearLoc', 'Head DOB Year');
    need('headCtzNo', 'Head Ctz No.');
    need('otherDistrictNp', 'Destination/Origin District');
    need('otherWardNo', 'Destination/Origin Ward');
  } else if (svcId === 'photocopy') {
    // Direct Photocopy has no required form fields
  } else if (svcId === 'english_relationship' || svcId === 'nepali_relationship') {
    const members = Array.isArray(fd.familyMembers) ? fd.familyMembers.filter((m) => m && String(m.name || '').trim()) : [];
    const hasName = Boolean((svcId === 'nepali_relationship' ? fd.fullNameNp : fd.fullNameEn) || members.length > 0);
    if (!hasName) {
      missing.push({ name: svcId === 'nepali_relationship' ? 'fullNameNp' : 'fullNameEn', label: 'Applicant / Member Name' });
    }
  } else {
    need('fullNameNp', 'Full Name (NP)');
    need('citizenshipNo', 'Citizenship No.');
  }
  return missing;
}

function focusFieldByName(fieldName) {
  const matches = Array.from(document.querySelectorAll(`#editForm [name="${fieldName}"]`));
  let el = matches.find((m) => m.offsetParent !== null) || matches[0];
  if (!el) return;
  // If field is inside a collapsed <details>, expand it automatically
  const parentDetails = el.closest('details');
  if (parentDetails && !parentDetails.open) parentDetails.open = true;
  // If field is inside collapsed Other Fields, expand it automatically
  const commonWrap = document.getElementById('commonCitizenshipFields');
  if (commonWrap && commonWrap.contains(el) && commonWrap.style.display === 'none') {
    commonWrap.style.display = 'contents';
    const btn = document.getElementById('toggleOtherFieldsBtn');
    if (btn) btn.textContent = '▾ Hide Other / Additional Fields (अन्य विवरण लुकाउनुहोस्)';
  }
  // Ensure Review tab is active
  const reviewTab = document.querySelector('.tab[data-tab="review"]');
  if (reviewTab && !reviewTab.classList.contains('active')) reviewTab.click();
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.focus();
  el.classList.add('field-flash');
  setTimeout(() => el.classList.remove('field-flash'), 2500);
}

function renderStaffInsights(sub, fd) {
  const card = document.getElementById('staffInsightsCard');
  if (!card) return;
  if (!fd || sub.status === 'analyzing') {
    card.style.display = 'none';
    return;
  }

  const svcId = fd.serviceType || sub.serviceType || 'citizenship_copy';
  const missing = getMissingFieldsForService(svcId, fd);
  const ai = fd.staffInsights || {};
  const flags = Array.isArray(ai.criticalFlags) ? ai.criticalFlags.filter(Boolean) : [];
  const isReady = missing.length === 0;
  const qual = (ai.documentQuality || '').toLowerCase();
  const qualBadge = qual === 'good'
    ? '<span class="ins-pill ok">📄 Photo: Clear</span>'
    : qual === 'blurry'
      ? '<span class="ins-pill bad">📄 Photo: Blurry</span>'
      : qual === 'fair'
        ? '<span class="ins-pill warn">📄 Photo: Fair</span>'
        : '';

  const cimsBadge = fd.aiSkipped
    ? '<span class="ins-pill ok">⚡ Direct Entry (0 AI Calls)</span>'
    : fd.cimsVerified
      ? '<span class="ins-pill ok">✓ CIMS Verified</span>'
      : '<span class="ins-pill info">CIMS Optional</span>';

  const readyBadge = isReady
    ? '<span class="ins-pill ok">✅ Ready to Submit</span>'
    : `<span class="ins-pill bad">⚠️ ${missing.length} Required Field${missing.length === 1 ? '' : 's'} Missing</span>`;

  const defaultSummary = fd.fullNameNp
    ? `${fd.fullNameNp}${fd.fullNameEn ? ` (${fd.fullNameEn})` : ''}${fd.oldRegFormNo ? ` · पुरानो दर्ता नं. ${fd.oldRegFormNo}` : ''}`
    : '';
  const summaryText = ai.summaryNp || defaultSummary;

  const missingHtml = missing.length > 0
    ? `<div class="insights-missing-row">
         <strong style="color:#991b1b; font-size:0.78rem;">Missing (click to jump):</strong>
         ${missing.map((m) => `<button type="button" class="missing-chip" onclick="focusFieldByName('${m.name}')">⚠ ${escapeHtml(m.label)}</button>`).join('')}
       </div>`
    : '';

  const flagsHtml = flags.length > 0
    ? `<ul class="insights-flags">${flags.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`
    : '';

  const nextStep = !isReady
    ? `💡 Next: Click the red missing field(s) above to fill them (or click 🔄 Re-Analyze AI), then submit.`
    : (ai.recommendedAction ? `💡 Next: ${ai.recommendedAction}` : '');

  card.className = 'insights-card ' + (isReady && flags.length === 0 ? 'ready' : 'warn');
  card.style.display = 'flex';
  card.innerHTML = `
    <div class="insights-top">
      <div class="insights-summary">🧠 AI Staff Insights${summaryText ? ': ' + escapeHtml(summaryText) : ''}</div>
      <div class="insights-badges">${readyBadge}${cimsBadge}${qualBadge}</div>
    </div>
    ${missingHtml}
    ${flagsHtml}
    ${nextStep ? `<div class="insights-next">${escapeHtml(nextStep)}</div>` : ''}
  `;
}

const STAFF_REL_OPTIONS_EN = [
  'Applicant',
  "Applicant's Father",
  "Applicant's Mother",
  "Applicant's Wife",
  "Applicant's Husband",
  "Applicant's Son",
  "Applicant's Daughter",
  "Applicant's Brother",
  "Applicant's Sister",
  "Applicant's Grandfather",
  "Applicant's Grandmother",
  "Applicant's Daughter-in-law",
  "Applicant's Son-in-law",
  "Applicant's Grandson",
  "Applicant's Granddaughter",
  "Applicant's Uncle",
  "Applicant's Aunt",
  'Family Member'
];

const STAFF_REL_OPTIONS_NE = [
  'आवेदक',
  'बुवा',
  'आमा',
  'श्रीमती',
  'श्रीमान्',
  'छोरा',
  'छोरी',
  'दाजु',
  'भाइ',
  'दिदी',
  'बहिनी',
  'हजुरबुवा',
  'हजुरआमा',
  'बुहारी',
  'ज्वाइँ',
  'नाति',
  'नातिनी',
  'काका',
  'काकी',
  'परिवार सदस्य'
];

function createStaffRelRow(svcId, member = {}, index = 0) {
  const isNep = svcId === 'nepali_relationship';
  const opts = isNep ? STAFF_REL_OPTIONS_NE : STAFF_REL_OPTIONS_EN;
  const tr = document.createElement('tr');
  tr.style.borderBottom = '1px solid #e2e8f0';

  const curRel = String(member.relation || (index === 0 ? (isNep ? 'आवेदक' : 'Applicant') : (isNep ? 'छोरा' : "Applicant's Son"))).trim();
  const isCustom = curRel && !opts.includes(curRel);

  const tdIdx = document.createElement('td');
  tdIdx.style.cssText = 'padding:6px 8px; font-weight:700; color:#64748b; text-align:center;';
  tdIdx.textContent = String(index + 1);
  tr.appendChild(tdIdx);

  const tdName = document.createElement('td');
  tdName.style.padding = '5px 6px';
  const nameIn = document.createElement('input');
  nameIn.type = 'text';
  nameIn.className = 'rel-row-name';
  nameIn.value = member.name || '';
  nameIn.placeholder = isNep ? 'नाम, थर' : 'Full Name';
  nameIn.style.cssText = 'width:100%; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.84rem;';
  tdName.appendChild(nameIn);
  tr.appendChild(tdName);

  const tdDoc = document.createElement('td');
  tdDoc.style.padding = '5px 6px';
  const docIn = document.createElement('input');
  docIn.type = 'text';
  docIn.className = 'rel-row-doc';
  docIn.value = (member.docNo && member.docNo !== '-') ? member.docNo : '';
  docIn.placeholder = isNep ? 'ना.प्र. / जन्म दर्ता (ऐच्छिक)' : 'Ctz / Birth ID (optional)';
  docIn.style.cssText = 'width:100%; padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.84rem;';
  tdDoc.appendChild(docIn);
  tr.appendChild(tdDoc);

  const tdRel = document.createElement('td');
  tdRel.style.padding = '5px 6px';
  const relSel = document.createElement('select');
  relSel.className = 'rel-row-relation';
  relSel.style.cssText = 'width:100%; padding:6px 6px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.84rem; background:#fff;';
  for (const val of opts) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = val;
    if (val === curRel) o.selected = true;
    relSel.appendChild(o);
  }
  const otherOpt = document.createElement('option');
  otherOpt.value = '__OTHER__';
  otherOpt.textContent = isNep ? 'अन्य...' : 'Other...';
  if (isCustom) otherOpt.selected = true;
  relSel.appendChild(otherOpt);
  tdRel.appendChild(relSel);

  const customIn = document.createElement('input');
  customIn.type = 'text';
  customIn.className = 'rel-row-custom';
  customIn.value = isCustom ? curRel : '';
  customIn.placeholder = isNep ? 'नाता लेख्नुहोस्' : 'Custom relation';
  customIn.style.cssText = `width:100%; margin-top:4px; padding:5px 7px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.8rem; display:${isCustom ? 'block' : 'none'};`;
  relSel.addEventListener('change', () => {
    customIn.style.display = relSel.value === '__OTHER__' ? 'block' : 'none';
  });
  tdRel.appendChild(customIn);
  tr.appendChild(tdRel);

  const tdAct = document.createElement('td');
  tdAct.style.cssText = 'padding:5px 4px; text-align:center;';
  const rmBtn = document.createElement('button');
  rmBtn.type = 'button';
  rmBtn.textContent = '✕';
  rmBtn.title = 'Remove row';
  rmBtn.style.cssText = 'border:none; background:#fee2e2; color:#dc2626; border-radius:6px; width:24px; height:24px; cursor:pointer; font-weight:800; font-size:0.75rem;';
  rmBtn.onclick = () => {
    tr.remove();
    renumberStaffRelRows();
    const sub = state.submissions.find((s) => s.id === state.selectedId);
    if (sub) renderStaffInsights(sub, { ...(sub.formData || {}), ...collectFormValues() });
  };
  tdAct.appendChild(rmBtn);
  tr.appendChild(tdAct);

  return tr;
}

function renumberStaffRelRows() {
  const tbody = document.getElementById('relMembersTableBody');
  if (!tbody) return;
  Array.from(tbody.querySelectorAll('tr')).forEach((tr, i) => {
    if (tr.firstElementChild) tr.firstElementChild.textContent = String(i + 1);
  });
}

function renderStaffRelationshipTable(svcId, fd = {}) {
  const tbody = document.getElementById('relMembersTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  const isNep = svcId === 'nepali_relationship';
  const titleEl = document.getElementById('relSectionTitle');
  if (titleEl) {
    titleEl.textContent = isNep
      ? '👨‍👩‍👧‍👦 नेपाली नाता प्रमाणित सदस्यहरू (नाम, ना.प्र./जन्म दर्ता नं. र नाता)'
      : '🌐 Relationship Verification Members (Name, Citizenship/Birth ID No., Relation)';
  }

  let members = Array.isArray(fd.familyMembers) && fd.familyMembers.length > 0 ? fd.familyMembers : [];
  if (members.length === 0) {
    const rawLines = String(isNep ? (fd.familyMembersNp || '') : (fd.familyMembersEn || ''))
      .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (rawLines.length > 0) {
      members = rawLines.map((line) => {
        const parts = line.split('|').map((p) => p.trim());
        return { name: parts[0] || line, relation: parts[1] || '', docNo: parts[2] || '' };
      });
    }
  }
  if (members.length === 0) {
    members = [{
      name: isNep ? (fd.fullNameNp || '') : (fd.fullNameEn || ''),
      docNo: fd.citizenshipNo || '',
      relation: isNep ? 'आवेदक' : 'Applicant'
    }];
  }

  members.forEach((m, idx) => {
    tbody.appendChild(createStaffRelRow(svcId, m, idx));
  });
}

document.getElementById('addStaffRelRowBtn').addEventListener('click', () => {
  const svcId = document.getElementById('editServiceType')?.value || 'english_relationship';
  const tbody = document.getElementById('relMembersTableBody');
  if (!tbody) return;
  const idx = tbody.querySelectorAll('tr').length;
  const isNep = svcId === 'nepali_relationship';
  tbody.appendChild(createStaffRelRow(svcId, { name: '', docNo: '', relation: isNep ? 'छोरा' : "Applicant's Son" }, idx));
});

function applyServiceVisibility(svcId) {
  const isBirth = svcId === 'birth_registration' || svcId === 'birth_copy';
  const isMarriage = svcId === 'marriage_registration';
  const isMigration = svcId === 'migration_registration';
  const isEngRel = svcId === 'english_relationship';
  const isNepRel = svcId === 'nepali_relationship';
  const isPhotocopy = svcId === 'photocopy';
  const isRel = isEngRel || isNepRel;
  const hasDedicated = isBirth || isMarriage || isMigration || isRel || isPhotocopy;

  const setShow = (id, show, displayVal = 'inline-block') => {
    const el = document.getElementById(id);
    if (el) el.style.display = show ? displayVal : 'none';
  };

  const isVitalOrPhoto = isBirth || isMarriage || isMigration || isPhotocopy;
  document.querySelectorAll('.sifaris-dispatch-field').forEach((el) => {
    el.style.display = isVitalOrPhoto ? 'none' : '';
  });

  const isNabalak = svcId === 'nabalak_id';
  setShow('autofillDonidcrBtn', isBirth);
  setShow('directPostBirthBtn', isBirth);
  setShow('fillDefaultParentDobsBtn', isBirth);
  setShow('autofillMarriageBtn', isMarriage);
  setShow('directSubmitMarriageBtn', isMarriage);
  setShow('directSubmitMigrationBtn', isMigration);
  setShow('openNabalakSifarisBtn', isNabalak);
  setShow('cimsVerifyBtn', !isPhotocopy && !isNabalak);
  setShow('reanalyzeBtn', !isPhotocopy && !isNabalak);

  setShow('donidcrBirthFields', isBirth, 'flex');
  setShow('donidcrMarriageFields', isMarriage, 'contents');
  setShow('donidcrMigrationFields', isMigration, 'contents');
  setShow('photocopyFields', isPhotocopy, 'contents');
  setShow('pratilipiPageControls', svcId === 'citizenship_copy', 'inline-flex');
  setShow('relationshipPrimarySection', isRel, 'block');
  // Always collapse advanced relationship fields by default so staff sees only Name, Ctz/Birth ID, Relation
  setShow('relationshipAdvancedFields', false, 'contents');

  document.querySelectorAll('#relationshipAdvancedFields .rel-en-only').forEach((el) => {
    el.style.display = isEngRel ? '' : 'none';
  });
  document.querySelectorAll('#relationshipAdvancedFields .rel-np-only').forEach((el) => {
    el.style.display = isNepRel ? '' : 'none';
  });

  // Show ONLY required fields for dedicated services; keep other fields collapsed but 1 click away
  const commonWrap = document.getElementById('commonCitizenshipFields');
  const toggleWrap = document.getElementById('otherFieldsToggleWrap');
  const toggleBtn = document.getElementById('toggleOtherFieldsBtn');
  if (commonWrap && toggleWrap) {
    if (hasDedicated) {
      commonWrap.style.display = 'none';
      toggleWrap.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = '▸ Show Other / Additional Fields (अन्य ऐच्छिक विवरण हेर्नुहोस्)';
    } else {
      commonWrap.style.display = 'contents';
      toggleWrap.style.display = 'none';
    }
  }
}

document.getElementById('toggleOtherFieldsBtn').addEventListener('click', () => {
  const svcId = document.getElementById('editServiceType')?.value || '';
  const isRel = svcId === 'english_relationship' || svcId === 'nepali_relationship';
  const relAdv = document.getElementById('relationshipAdvancedFields');
  const commonWrap = document.getElementById('commonCitizenshipFields');
  const toggleBtn = document.getElementById('toggleOtherFieldsBtn');
  const target = isRel && relAdv ? relAdv : commonWrap;
  if (!target) return;
  const isHidden = target.style.display === 'none';
  target.style.display = isHidden ? 'contents' : 'none';
  if (toggleBtn) {
    toggleBtn.textContent = isHidden
      ? '▾ Hide Other / Additional Fields (अन्य विवरण लुकाउनुहोस्)'
      : '▸ Show Other / Additional Fields (अन्य ऐच्छिक विवरण हेर्नुहोस्)';
  }
});

function isHiddenInsideForm(el, form) {
  let node = el;
  while (node && node !== form) {
    if (node.style && node.style.display === 'none') return true;
    node = node.parentElement;
  }
  return false;
}

function collectFormValues() {
  const form = document.getElementById('editForm');
  const obj = {};
  const all = Array.from(form.querySelectorAll('input[name], select[name], textarea[name]'));
  // First pass: preserve all values (including collapsed fields)
  for (const input of all) {
    obj[input.name] = input.type === 'checkbox' ? input.checked : input.value;
  }
  // Second pass: active (non-hidden inside #editForm) fields always take priority, even when Preview tab is open
  for (const input of all) {
    if (!isHiddenInsideForm(input, form)) {
      obj[input.name] = input.type === 'checkbox' ? input.checked : input.value;
    }
  }

  // Sync single-source-of-truth Birth Registration fields so DOB, Name & Gender are always consistent everywhere
  const svcId = obj.serviceType;
  if (svcId === 'birth_registration' || svcId === 'birth_copy') {
    const joinParts = (...parts) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');
    const joinBs = (y, m, d) => {
      const ys = String(y || '').trim();
      const ms = String(m || '').trim();
      const ds = String(d || '').trim();
      return ys && ms && ds ? `${ys}-${ms.padStart(2, '0')}-${ds.padStart(2, '0')}` : '';
    };
    const childNp = joinParts(obj.firstNameLoc, obj.middleNameLoc, obj.lastNameLoc);
    const childEn = joinParts(obj.firstNameEng, obj.middleNameEng, obj.lastNameEng);
    if (childNp) { obj.fullNameNp = childNp; obj.childFullNameNp = childNp; }
    if (childEn) { obj.fullNameEn = childEn; obj.childFullNameEn = childEn; }
    obj.childDobBs = joinBs(obj.birthYearLoc, obj.birthMonthLoc, obj.birthDayLoc);
    obj.marriageDateBs = joinBs(obj.marriageYearLoc, obj.marriageMonthLoc, obj.marriageDayLoc);
    obj.fatherFullNameNp = joinParts(obj.fatherFnameLoc, obj.fatherMnameLoc, obj.fatherLnameLoc);
    obj.fatherFullNameEn = joinParts(obj.fatherFnameEng, obj.fatherMnameEng, obj.fatherLnameEng);
    obj.motherFullNameNp = joinParts(obj.motherFnameLoc, obj.motherMnameLoc, obj.motherLnameLoc);
    obj.motherFullNameEn = joinParts(obj.motherFnameEng, obj.motherMnameEng, obj.motherLnameEng);
    if (obj.genderNp) obj.childGender = obj.genderNp;
  }

  // Collect structured 3-column table for Relationship Verification (English & Nepali)
  if (svcId === 'english_relationship' || svcId === 'nepali_relationship') {
    const isNep = svcId === 'nepali_relationship';
    const tbody = document.getElementById('relMembersTableBody');
    const rows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
    const familyMembers = [];
    for (const tr of rows) {
      const name = (tr.querySelector('.rel-row-name')?.value || '').trim();
      const docNo = (tr.querySelector('.rel-row-doc')?.value || '').trim();
      const selVal = tr.querySelector('.rel-row-relation')?.value || '';
      const rel = selVal === '__OTHER__'
        ? (tr.querySelector('.rel-row-custom')?.value || '').trim()
        : selVal.trim();
      if (!name) continue;
      familyMembers.push({
        name,
        docNo: docNo || '-',
        relation: rel || (isNep ? 'परिवार सदस्य' : 'Family Member')
      });
    }
    obj.familyMembers = familyMembers;
    const lines = familyMembers.map((m) => `${m.name} | ${m.relation} | ${m.docNo}`).join('\n');
    if (isNep) {
      obj.familyMembersNp = lines;
    } else {
      obj.familyMembersEn = lines;
    }

    // Sync Row 1 (Applicant) into fullName + citizenshipNo so certificate header stays in sync
    const appRow = familyMembers.find((m) => {
      const r = m.relation.toLowerCase();
      return r === 'applicant' || r === 'आवेदक';
    }) || familyMembers[0];
    if (appRow) {
      if (isNep) {
        obj.fullNameNp = appRow.name;
      } else {
        obj.fullNameEn = appRow.name.replace(/^(Mr\.?|Mrs\.?|Miss\.?|Ms\.?)\s+/i, '').trim();
      }
      if (appRow.docNo && appRow.docNo !== '-') {
        obj.citizenshipNo = appRow.docNo;
      }
    }

    // Auto-fill Father / Mother / Grandfather from member rows if advanced fields are blank
    for (const m of familyMembers) {
      const r = m.relation.toLowerCase();
      if (isNep) {
        if (!obj.fatherNameNp && (r.includes('बुवा') || r.includes('बाबु'))) obj.fatherNameNp = m.name;
        if (!obj.motherNameNp && r.includes('आमा')) obj.motherNameNp = m.name;
        if (!obj.grandfatherNameNp && (r.includes('हजुरबुवा') || r.includes('बाजे'))) obj.grandfatherNameNp = m.name;
      } else {
        if (!obj.fatherNameEn && r.includes('father') && !r.includes('grandfather')) obj.fatherNameEn = m.name;
        if (!obj.motherNameEn && r.includes('mother') && !r.includes('grandmother')) obj.motherNameEn = m.name;
        if (!obj.grandfatherNameEn && r.includes('grandfather')) obj.grandfatherNameEn = m.name;
      }
    }
  }
  return obj;
}

document.getElementById('editServiceType').addEventListener('change', (e) => {
  const currentVals = collectFormValues();
  renderServiceExtraFields(e.target.value, currentVals);
  applyServiceVisibility(e.target.value);
  if (e.target.value === 'english_relationship' || e.target.value === 'nepali_relationship') {
    renderStaffRelationshipTable(e.target.value, currentVals);
  }
  const backlogChk = document.querySelector('#editForm input[name="isBacklog"]');
  if (backlogChk) backlogChk.checked = e.target.value === 'birth_copy';
  const sub = state.submissions.find((s) => s.id === state.selectedId);
  if (sub) renderStaffInsights(sub, { ...(sub.formData || {}), ...collectFormValues() });
});

// Live-update Staff Insights readiness pills & Nepali/English script check as staff edits fields
const SCRIPT_SKIP_RE = /(?:Year|Month|Day|Date|Yr|Mon|Ward|No|Phone|Ctz|Reg|Id|Code|Cd)$/i;
const HAS_DEVANAGARI_RE = /[\u0900-\u097F]/;
const HAS_LATIN_RE = /[A-Za-z]/;

function getExpectedFieldScript(name) {
  if (!name || SCRIPT_SKIP_RE.test(name)) return null;
  if (/(?:Loc|Np)$/.test(name)) return 'np';
  if (/(?:Eng|En)$/.test(name)) return 'en';
  return null;
}

function getPairedScriptFieldName(name) {
  if (!name) return null;
  if (name.endsWith('Loc')) return name.slice(0, -3) + 'Eng';
  if (name.endsWith('Eng')) return name.slice(0, -3) + 'Loc';
  if (name.endsWith('Np')) return name.slice(0, -2) + 'En';
  if (name.endsWith('En')) return name.slice(0, -2) + 'Np';
  return null;
}

function swapScriptPairOrGroup(elA, elB) {
  if (!elA || !elB) return;
  const form = document.getElementById('editForm');
  const nameA = elA.name;
  // If this is part of a First/Middle/Last name group (e.g. firstNameLoc/middleNameLoc/lastNameLoc or fatherFnameLoc/...), swap the whole group if any sibling is swapped
  const groupMatch = nameA.match(/^(.*?)(firstName|middleName|lastName|Fname|Mname|Lname)(Loc|Eng)$/);
  if (groupMatch && form) {
    const prefix = groupMatch[1];
    const parts = groupMatch[2].includes('Name')
      ? ['firstName', 'middleName', 'lastName']
      : ['Fname', 'Mname', 'Lname'];
    for (const p of parts) {
      const npEl = form.querySelector(`[name="${prefix}${p}Loc"]`);
      const enEl = form.querySelector(`[name="${prefix}${p}Eng"]`);
      if (npEl && enEl) {
        const tmp = npEl.value;
        npEl.value = enEl.value;
        enEl.value = tmp;
      }
    }
  } else {
    const tmp = elA.value;
    elA.value = elB.value;
    elB.value = tmp;
  }
  validateScriptFields();
  const sub = state.submissions.find((s) => s.id === state.selectedId);
  if (sub) renderStaffInsights(sub, { ...(sub.formData || {}), ...collectFormValues() });
  showToast('⇄ Swapped Nepali & English fields!');
}

function validateScriptFields() {
  const form = document.getElementById('editForm');
  if (!form) return [];
  const issues = [];
  const inputs = Array.from(form.querySelectorAll('input[name], textarea[name]'));
  for (const el of inputs) {
    const fieldWrap = el.closest('.field');
    if (fieldWrap) {
      const oldChip = fieldWrap.querySelector('.script-warn-chip');
      if (oldChip) oldChip.remove();
    }
    el.classList.remove('script-warn-input');

    if (el.type === 'hidden' || el.type === 'checkbox' || el.offsetParent === null) continue;
    const expected = getExpectedFieldScript(el.name);
    if (!expected) continue;
    const val = String(el.value || '').trim();
    if (!val) continue;

    const wrongNp = expected === 'np' && HAS_LATIN_RE.test(val);
    const wrongEn = expected === 'en' && HAS_DEVANAGARI_RE.test(val);
    if (!wrongNp && !wrongEn) continue;

    el.classList.add('script-warn-input');
    issues.push({ el, name: el.name, expected });

    if (fieldWrap) {
      const chip = document.createElement('div');
      chip.className = 'script-warn-chip';
      const msg = document.createElement('span');
      msg.textContent = wrongNp
        ? '⚠️ नेपालीमा लेख्नुहोस् (English text)'
        : '⚠️ Type in English (नेपाली अक्षर)';
      chip.appendChild(msg);

      const pairName = getPairedScriptFieldName(el.name);
      const pairEl = pairName ? form.querySelector(`[name="${pairName}"]`) : null;
      if (pairEl) {
        const pairVal = String(pairEl.value || '').trim();
        const pairIsOpposite = (wrongNp && HAS_DEVANAGARI_RE.test(pairVal))
          || (wrongEn && HAS_LATIN_RE.test(pairVal));
        if (pairIsOpposite) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'script-swap-btn';
          btn.textContent = '⇄ Swap NP ↔ EN';
          btn.onclick = () => swapScriptPairOrGroup(el, pairEl);
          chip.appendChild(btn);
        }
      }
      fieldWrap.appendChild(chip);
    }
  }
  return issues;
}

function assertScriptFieldsValid() {
  const issues = validateScriptFields();
  if (issues.length === 0) return true;
  const first = issues[0];
  focusFieldByName(first.name);
  showToast(
    first.expected === 'np'
      ? `⚠️ नेपाली फिल्डमा अंग्रेजी अक्षर भेटियो (${first.name}) — कृपया नेपालीमा सच्याउनुहोस् वा ⇄ Swap थिच्नुहोस्।`
      : `⚠️ English field has Nepali text (${first.name}) — please fix or click ⇄ Swap.`
  );
  return false;
}

document.getElementById('editForm').addEventListener('input', () => {
  validateScriptFields();
  const sub = state.submissions.find((s) => s.id === state.selectedId);
  if (sub) renderStaffInsights(sub, { ...(sub.formData || {}), ...collectFormValues() });
});

// Exact BS month lengths (2080-2090 BS), anchored at 2080-01-01 BS === 2023-04-14 AD (matches smartDefaults.js & Nepal Panchanga)
const CLIENT_BS_MONTH_DAYS = {
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2082: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2083: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30]
};

function getTodayBsFormatted() {
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const baseAd = Date.UTC(2023, 3, 14); // 2080-01-01 BS === 2023-04-14 AD
  let remaining = Math.round((todayUtc - baseAd) / 86400000);
  if (remaining >= 0) {
    for (let yr = 2080; yr <= 2090; yr++) {
      const months = CLIENT_BS_MONTH_DAYS[yr];
      for (let mo = 0; mo < 12; mo++) {
        if (remaining < months[mo]) {
          return `${yr}/${String(mo + 1).padStart(2, '0')}/${String(remaining + 1).padStart(2, '0')}`;
        }
        remaining -= months[mo];
      }
    }
  }
  return state.info?.todayBs || '';
}

const setTodayBsBtn = document.getElementById('setTodayBsBtn');
if (setTodayBsBtn) {
  setTodayBsBtn.addEventListener('click', () => {
    const todayStr = getTodayBsFormatted();
    document.querySelectorAll('#editForm input[name="applicationDateBs"]').forEach((el) => {
      el.value = todayStr;
    });
    showToast(`📅 Date set to ${todayStr} — click Save Edits to update preview`);
  });
}

// DONIDCR Debug Browser status & auto-fill handlers
async function refreshDonidcrStatus() {
  try {
    const res = await fetch('/api/donidcr/status');
    const st = await res.json();
    const btn = document.getElementById('donidcrBrowserBtn');
    if (!btn) return;
    if (st.onBirthForm) {
      btn.textContent = '🟢 DONIDCR Logged In (Birth)';
      btn.style.background = '#15803d';
    } else if (st.onMarriageForm) {
      btn.textContent = '🟢 DONIDCR Logged In (Marriage)';
      btn.style.background = '#15803d';
    } else if (st.loggedIn) {
      btn.textContent = '🟢 DONIDCR Logged In';
      btn.style.background = '#15803d';
    } else if (st.donidcrOpen) {
      btn.textContent = '🟡 DONIDCR Logged Out (Login)';
      btn.style.background = '#b45309';
    } else {
      btn.textContent = '🌐 Open & Login DONIDCR';
      btn.style.background = '#334155';
    }
    btn.title = st.message || '';
  } catch {}
}

document.getElementById('donidcrBrowserBtn').addEventListener('click', async () => {
  const btn = document.getElementById('donidcrBrowserBtn');
  btn.disabled = true;
  try {
    const stRes = await fetch('/api/donidcr/status');
    const st = await stRes.json();
    if (!st.donidcrOpen) {
      const res = await fetch('/api/donidcr/launch', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not launch browser');
      showToast('🌐 Launched DONIDCR Browser — auto-logging in...');
      await new Promise((r) => setTimeout(r, 3500));
    } else {
      showToast('🔐 Signing into DONIDCR automatically...');
    }
    const loginRes = await fetch('/api/donidcr/login', { method: 'POST' });
    const loginData = await loginRes.json();
    if (!loginRes.ok) throw new Error(loginData.error || 'Auto-login failed');
    showToast(`✓ ${loginData.message || 'Logged in to DONIDCR!'}`);
  } catch (err) {
    showToast('❌ ' + (err.message || 'DONIDCR launch/login failed'));
  } finally {
    btn.disabled = false;
    refreshDonidcrStatus();
  }
});

document.getElementById('autofillDonidcrBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!assertScriptFieldsValid()) return;
  const btn = document.getElementById('autofillDonidcrBtn');
  btn.disabled = true;
  btn.textContent = '⚡ Filling DONIDCR...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/autofill-donidcr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Auto-fill failed');
    showToast(`✓ ${data.message}`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '⚡ Auto-Fill Birth (Review)';
    refreshDonidcrStatus();
  }
});

// ======================================================
// PERSON-SPECIFIC CIMS VIEW & ONE-CLICK IMPORT MODAL
// ======================================================
const PERSON_CIMS_META = {
  applicant: { label: '👤 Applicant (निवेदक)' },
  father: { label: '👨 Father (बाबु)' },
  mother: { label: '👩 Mother (आमा)' },
  husband: { label: '🤵 Husband (दुलहा / पति)' },
  wife: { label: '👰 Wife (दुलही / पत्नी)' },
  head: { label: '🏠 Household Head (परिवार मूली)' }
};

let activePersonCimsState = { role: null, normalized: null };

function getCachedCimsForRole(sub, role) {
  const entry = sub?.formData?.cimsCheck?.[role];
  if (!entry || typeof entry !== 'object') return null;
  if (!entry.ok && !entry.verified) return null;
  return entry.normalized || entry;
}

function updatePersonCimsButtons(sub) {
  document.querySelectorAll('.person-cims-btn[data-cims-role]').forEach((btn) => {
    const role = btn.dataset.cimsRole;
    const norm = getCachedCimsForRole(sub, role);
    if (norm) {
      btn.classList.add('verified');
      btn.textContent = '✓ CIMS · View / Import';
    } else {
      btn.classList.remove('verified');
      btn.textContent = '🔍 CIMS';
    }
  });
  renderInlineCimsFieldBadges(sub);
}

function normalizeForCimsCompare(val) {
  const nep = '०१२३४५६७८९';
  return String(val || '')
    .replace(/[०-९]/g, (ch) => String(nep.indexOf(ch)))
    .replace(/[/.-]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function buildRoleCimsFieldMap(role, n) {
  const map = {};
  if (!n) return map;
  const put = (fieldName, val) => {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      map[fieldName] = String(val).trim();
    }
  };
  if (role === 'applicant') {
    put('citizenshipNo', n.matchedCitizenshipNo || n.citizenshipNo);
    put('fullNameNp', n.fullNameNe);
    put('fullNameEn', (n.fullNameEn || '').toUpperCase());
    if (n.dobBsRaw || n.dobBs) put('dobBs', String(n.dobBsRaw || n.dobBs).replace(/-/g, '/'));
    put('dobAd', n.dobAdRaw);
    put('genderNp', n.genderNe);
    put('genderEn', n.genderEn);
    put('citizenshipTypeNp', n.citizenshipTypeNe);
    put('permanentDistrictNp', n.districtNe);
    put('permanentMunicipalityNp', n.localLevelNe);
    put('permanentWardNoNp', n.ward);
    put('fatherNameNp', n.fatherNameNe);
    put('motherNameNp', n.motherNameNe);
    put('spouseNameNp', n.spouseNameNe);
  } else {
    const neName = n.firstNameLoc ? { first: n.firstNameLoc, middle: n.middleNameLoc, last: n.lastNameLoc } : splitFullNameParts(n.fullNameNe);
    const enName = n.firstNameEng ? { first: n.firstNameEng, middle: n.middleNameEng, last: n.lastNameEng } : splitFullNameParts(n.fullNameEn);
    put(`${role}FnameLoc`, neName.first);
    put(`${role}MnameLoc`, neName.middle);
    put(`${role}LnameLoc`, neName.last);
    put(`${role}FnameEng`, enName.first);
    put(`${role}MnameEng`, enName.middle);
    put(`${role}LnameEng`, enName.last);
    put(`${role}DobYearLoc`, n.dobYearLoc);
    put(`${role}DobMonthLoc`, n.dobMonthLoc);
    put(`${role}DobDayLoc`, n.dobDayLoc);
    put(`${role}CtzNo`, n.matchedCitizenshipNo || n.citizenshipNo);
    if (role === 'wife') {
      put('wifeDistrictNp', n.districtNe);
      put('wifeMunicipalityNp', n.localLevelNe);
      put('wifeWardNo', n.ward);
    }
    if (role === 'husband' || role === 'wife') {
      const fNe = splitFullNameParts(n.fatherNameNe);
      put(`${role}FatherFnameLoc`, fNe.first);
      put(`${role}FatherMnameLoc`, fNe.middle);
      put(`${role}FatherLnameLoc`, fNe.last);
      const mNe = splitFullNameParts(n.motherNameNe);
      put(`${role}MotherFnameLoc`, mNe.first);
      put(`${role}MotherMnameLoc`, mNe.middle);
      put(`${role}MotherLnameLoc`, mNe.last);
    }
  }
  return map;
}

function renderInlineCimsFieldBadges(sub) {
  const form = document.getElementById('editForm');
  if (!form) return;

  // Clear previous inline CIMS chips & diff highlights
  form.querySelectorAll('.cims-field-chip').forEach((el) => el.remove());
  form.querySelectorAll('.cims-diff-input').forEach((el) => el.classList.remove('cims-diff-input'));

  const check = sub?.formData?.cimsCheck;
  if (!check || typeof check !== 'object') return;

  const combinedMap = {};
  for (const role of Object.keys(PERSON_CIMS_META)) {
    const norm = getCachedCimsForRole(sub, role);
    if (!norm) continue;
    Object.assign(combinedMap, buildRoleCimsFieldMap(role, norm));
  }

  for (const [fieldName, cimsVal] of Object.entries(combinedMap)) {
    const input = form.elements.namedItem(fieldName);
    if (!input || !input.closest) continue;
    const fieldWrap = input.closest('.field');
    if (!fieldWrap) continue;

    const currentVal = String(input.value || '').trim();
    const isMatch = currentVal !== '' && normalizeForCimsCompare(currentVal) === normalizeForCimsCompare(cimsVal);

    const chip = document.createElement('div');
    chip.className = `cims-field-chip ${isMatch ? 'match' : 'diff'}`;
    if (isMatch) {
      chip.textContent = `✓ CIMS: ${cimsVal}`;
      chip.title = `Matches official CIMS record: ${cimsVal}`;
    } else {
      chip.textContent = `🏛️ CIMS: ${cimsVal} (click to use)`;
      chip.title = `Differs from CIMS ("${cimsVal}"). Click to copy into this field.`;
      input.classList.add('cims-diff-input');
      chip.addEventListener('click', () => {
        setFormFieldValue(fieldName, cimsVal);
        renderInlineCimsFieldBadges(sub);
      });
    }

    // Insert right before the input (between label and input, or right at top of field)
    fieldWrap.insertBefore(chip, input);
  }
}

function readRoleCimsQueryFromForm(role) {
  const fd = collectFormValues();
  const mkDate = (y, m, d) => (y && m && d ? `${String(y).trim()}-${String(m).trim().padStart(2, '0')}-${String(d).trim().padStart(2, '0')}` : '');
  if (role === 'applicant') {
    return {
      citizenshipNo: (fd.citizenshipNo || '').trim(),
      issueDateBs: (fd.issueDateBs || '').trim(),
      issueDistrict: (fd.issueDistrictNp || state.settings?.officeDistrictNp || 'सुनसरी').trim()
    };
  }
  return {
    citizenshipNo: (fd[`${role}CtzNo`] || '').trim(),
    issueDateBs: mkDate(fd[`${role}CtzIssueYearLoc`], fd[`${role}CtzIssueMonthLoc`], fd[`${role}CtzIssueDayLoc`]),
    issueDistrict: (fd[`${role}CtzIssueDistrictNp`] || state.settings?.officeDistrictNp || 'सुनसरी').trim()
  };
}

function renderPersonCimsTableHtml(n) {
  const addrNe = [n.districtNe, n.localLevelNe, n.ward ? `वडा ${n.ward}` : ''].filter(Boolean).join(', ');
  const addrEn = [n.districtEn, n.localLevelEn, n.ward ? `Ward ${n.ward}` : ''].filter(Boolean).join(', ');
  const tr = (k, ne, en) => {
    if (!ne && !en) return '';
    return `<tr>
      <td style="padding:6px 9px; border:1px solid #cbd5e1; background:#f8fafc; font-weight:700; width:28%; color:#334155;">${escapeHtml(k)}</td>
      <td style="padding:6px 9px; border:1px solid #cbd5e1; width:36%;">${escapeHtml(ne || '—')}</td>
      <td style="padding:6px 9px; border:1px solid #cbd5e1; width:36%;">${escapeHtml(en || '—')}</td>
    </tr>`;
  };
  return `
    <div style="background:#f0fdf4; border:1px solid #86efac; border-radius:8px; padding:7px 11px; margin-bottom:10px; font-size:0.82rem; color:#166534; font-weight:700; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
      <span>✓ Official CIMS Record Found</span>
      <span>ना.प्र.नं.: ${escapeHtml(n.matchedCitizenshipNo || n.citizenshipNo || '')} ${n.issueDateBs ? `· जारी: ${escapeHtml(n.issueDateBs)}` : ''}</span>
    </div>
    <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:6px 9px; border:1px solid #cbd5e1; text-align:left;">विवरण</th>
          <th style="padding:6px 9px; border:1px solid #cbd5e1; text-align:left;">नेपाली</th>
          <th style="padding:6px 9px; border:1px solid #cbd5e1; text-align:left;">ENGLISH</th>
        </tr>
      </thead>
      <tbody>
        ${tr('नाम (Name)', n.fullNameNe, n.fullNameEn)}
        ${tr('जन्म मिति (DOB)', n.dobBsRaw || n.dobBs, n.dobAdRaw)}
        ${tr('लिङ्ग (Gender)', n.genderNe, n.genderEn)}
        ${tr('स्थायी ठेगाना (Address)', addrNe, addrEn)}
        ${tr('बाबुको नाम (Father)', n.fatherNameNe, n.fatherNameEn)}
        ${tr('आमाको नाम (Mother)', n.motherNameNe, n.motherNameEn)}
        ${tr('पति/पत्नी (Spouse)', n.spouseNameNe, n.spouseNameEn)}
        ${tr('नागरिकता प्रकार (Type)', n.citizenshipTypeNe, n.citizenshipTypeEn)}
      </tbody>
    </table>
  `;
}

function setFormFieldValue(name, val) {
  if (val === undefined || val === null || String(val).trim() === '') return false;
  const form = document.getElementById('editForm');
  if (!form) return false;
  const el = form.elements.namedItem(name);
  if (!el) return false;
  el.value = String(val).trim();
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function splitFullNameParts(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', middle: '', last: '' };
  if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
  if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
  return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
}

function importCimsRecordToRole(role, n) {
  if (!role || !n) return;
  let filled = 0;
  const set = (k, v) => { if (setFormFieldValue(k, v)) filled++; };

  if (role === 'applicant') {
    set('citizenshipNo', n.matchedCitizenshipNo || n.citizenshipNo);
    set('fullNameNp', n.fullNameNe);
    set('fullNameEn', (n.fullNameEn || '').toUpperCase());
    if (n.dobBsRaw) set('dobBs', n.dobBsRaw.replace(/-/g, '/'));
    if (n.dobAdRaw) set('dobAd', n.dobAdRaw);
    set('genderNp', n.genderNe);
    set('genderEn', n.genderEn);
    set('citizenshipTypeNp', n.citizenshipTypeNe);
    set('permanentDistrictNp', n.districtNe);
    set('permanentMunicipalityNp', n.localLevelNe);
    set('permanentWardNoNp', n.ward);
    set('fatherNameNp', n.fatherNameNe);
    set('motherNameNp', n.motherNameNe);
    set('spouseNameNp', n.spouseNameNe);
  } else {
    const neName = n.firstNameLoc ? { first: n.firstNameLoc, middle: n.middleNameLoc, last: n.lastNameLoc } : splitFullNameParts(n.fullNameNe);
    const enName = n.firstNameEng ? { first: n.firstNameEng, middle: n.middleNameEng, last: n.lastNameEng } : splitFullNameParts(n.fullNameEn);
    set(`${role}FnameLoc`, neName.first);
    set(`${role}MnameLoc`, neName.middle);
    set(`${role}LnameLoc`, neName.last);
    set(`${role}FnameEng`, enName.first);
    set(`${role}MnameEng`, enName.middle);
    set(`${role}LnameEng`, enName.last);
    set(`${role}DobYearLoc`, n.dobYearLoc);
    set(`${role}DobMonthLoc`, n.dobMonthLoc);
    set(`${role}DobDayLoc`, n.dobDayLoc);
    if (n.matchedCitizenshipNo) set(`${role}CtzNo`, n.matchedCitizenshipNo);

    if (role === 'wife') {
      set('wifeDistrictNp', n.districtNe);
      set('wifeMunicipalityNp', n.localLevelNe);
      set('wifeWardNo', n.ward);
    }
    if (role === 'husband' || role === 'wife') {
      const fNe = splitFullNameParts(n.fatherNameNe);
      if (fNe.first) {
        set(`${role}FatherFnameLoc`, fNe.first);
        set(`${role}FatherMnameLoc`, fNe.middle);
        set(`${role}FatherLnameLoc`, fNe.last);
      }
      const mNe = splitFullNameParts(n.motherNameNe);
      if (mNe.first) {
        set(`${role}MotherFnameLoc`, mNe.first);
        set(`${role}MotherMnameLoc`, mNe.middle);
        set(`${role}MotherLnameLoc`, mNe.last);
      }
    }
  }

  document.getElementById('personCimsModal').style.display = 'none';
  const curSub = state.submissions.find((s) => s.id === state.selectedId);
  if (curSub) renderInlineCimsFieldBadges(curSub);
  showToast(`✓ Imported ${filled} field(s) from CIMS into ${PERSON_CIMS_META[role]?.label || role}! Click "💾 Save Edits" to persist.`);
}

async function openPersonCimsModal(role, forceFetch = false) {
  const modal = document.getElementById('personCimsModal');
  const titleEl = document.getElementById('personCimsTitle');
  const bodyEl = document.getElementById('personCimsBody');
  const importBtn = document.getElementById('importPersonCimsBtn');
  if (!modal || !bodyEl) return;

  const meta = PERSON_CIMS_META[role] || { label: role };
  const curSub = state.submissions.find((s) => s.id === state.selectedId);
  titleEl.textContent = `🏛️ CIMS Record — ${meta.label}`;
  activePersonCimsState = { role, normalized: null };

  const cached = !forceFetch ? getCachedCimsForRole(curSub, role) : null;
  if (cached) {
    activePersonCimsState.normalized = cached;
    bodyEl.innerHTML = renderPersonCimsTableHtml(cached);
    importBtn.style.display = 'inline-flex';
    modal.style.display = 'flex';
    return;
  }

  const query = readRoleCimsQueryFromForm(role);
  if (!query.citizenshipNo || !query.issueDateBs) {
    bodyEl.innerHTML = `<div style="background:#fef3c7; border:1px solid #fcd34d; color:#92400e; padding:10px 12px; border-radius:8px; font-size:0.84rem;">
      ⚠️ Please enter <strong>Citizenship No.</strong> and <strong>Issue Date (BS)</strong> for <strong>${escapeHtml(meta.label)}</strong> first, then click <strong>🔍 CIMS</strong>.
    </div>`;
    importBtn.style.display = 'none';
    modal.style.display = 'flex';
    return;
  }

  bodyEl.innerHTML = `<div style="padding:18px; text-align:center; color:#475569; font-size:0.86rem;">
    🔍 Checking DONIDCR CIMS for <strong>${escapeHtml(query.citizenshipNo)}</strong> (${escapeHtml(query.issueDateBs)}, ${escapeHtml(query.issueDistrict)})...
  </div>`;
  importBtn.style.display = 'none';
  modal.style.display = 'flex';

  try {
    const res = await fetch('/api/donidcr/cims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'CIMS lookup failed');

    if (data.ok && data.normalized) {
      activePersonCimsState.normalized = data.normalized;
      if (curSub) {
        curSub.formData = curSub.formData || {};
        curSub.formData.cimsCheck = { ...(curSub.formData.cimsCheck || {}), [role]: data };
        updatePersonCimsButtons(curSub);
      }
      bodyEl.innerHTML = renderPersonCimsTableHtml(data.normalized);
      importBtn.style.display = 'inline-flex';
    } else {
      const triedList = Array.isArray(data.triedVariants) && data.triedVariants.length > 0
        ? data.triedVariants.join(', ')
        : query.citizenshipNo;
      bodyEl.innerHTML = `<div style="background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; padding:11px 13px; border-radius:8px; font-size:0.84rem;">
        ⚠️ माफ गर्नुहोस्। विवरण प्राप्त हुन सकेन। ('/' वा '-' र अङ्कहरू रुजु गरी पुनः प्रयास गर्नुहोस्।)<br/>
        <span style="font-size:0.77rem; color:#7f1d1d;">Auto-checked (${(data.triedVariants || [query.citizenshipNo]).length}): ${escapeHtml(triedList)} · ${escapeHtml(query.issueDateBs)} · ${escapeHtml(query.issueDistrict)}</span>
      </div>`;
      importBtn.style.display = 'none';
    }
  } catch (err) {
    bodyEl.innerHTML = `<div style="background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; padding:11px 13px; border-radius:8px; font-size:0.84rem;">
      ❌ ${escapeHtml(err.message)}
    </div>`;
    importBtn.style.display = 'none';
  }
}

document.querySelectorAll('.person-cims-btn[data-cims-role]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPersonCimsModal(btn.dataset.cimsRole, false);
  });
});

document.getElementById('closePersonCimsBtn')?.addEventListener('click', () => {
  document.getElementById('personCimsModal').style.display = 'none';
});
document.getElementById('cancelPersonCimsBtn')?.addEventListener('click', () => {
  document.getElementById('personCimsModal').style.display = 'none';
});
document.getElementById('recheckPersonCimsBtn')?.addEventListener('click', () => {
  if (activePersonCimsState.role) openPersonCimsModal(activePersonCimsState.role, true);
});
document.getElementById('importPersonCimsBtn')?.addEventListener('click', () => {
  if (activePersonCimsState.role && activePersonCimsState.normalized) {
    importCimsRecordToRole(activePersonCimsState.role, activePersonCimsState.normalized);
  }
});

  // Re-evaluate inline CIMS match/diff badges live as staff edits any field
  document.getElementById('editForm')?.addEventListener('input', () => {
    const curSub = state.submissions.find((s) => s.id === state.selectedId);
    if (curSub?.formData?.cimsCheck) renderInlineCimsFieldBadges(curSub);
  });

// Direct CIMS Citizenship Verification handler (checks all people in the submission)
document.getElementById('cimsVerifyBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  const btn = document.getElementById('cimsVerifyBtn');
  btn.disabled = true;
  btn.textContent = '🔍 Checking CIMS...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/cims-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'CIMS verification failed');
    if (data.ok) {
      showToast(`✓ CIMS Verified: ${data.message}`);
      const curSub = state.submissions.find((s) => s.id === state.selectedId);
      if (curSub) {
        curSub.formData = { ...(curSub.formData || {}), cimsVerified: true, cimsCheck: data.results };
        updatePersonCimsButtons(curSub);
      }
      // If single-applicant form, pop open their CIMS modal directly so user can view/import immediately
      const okRoles = Object.entries(data.results || {}).filter(([, v]) => v && (v.ok || v.verified)).map(([k]) => k);
      if (okRoles.length === 1) {
        openPersonCimsModal(okRoles[0], false);
      }
    } else {
      showToast(`⚠️ ${data.message}`);
    }
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Verify CIMS';
  }
});

// 1-Shot Direct HTTP POST for Birth Registration
document.getElementById('directPostBirthBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!assertScriptFieldsValid()) return;
  if (!confirm('Submit this Birth Registration directly to DONIDCR via 1-Shot HTTP POST (~1-2s)?\n\nClick Cancel if you prefer "Auto-Fill Birth (Review)" first.')) {
    return;
  }
  const btn = document.getElementById('directPostBirthBtn');
  btn.disabled = true;
  btn.textContent = '🚀 Submitting...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/donidcr-birth-direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData, dryRun: false })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Direct POST failed');
    showToast(data.ok ? `✓ ${data.message}` : `⚠️ ${data.message}`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 1-Click Birth Register';
  }
});

// Inject default parent DOBs (Father: 2025-12-30 BS, Mother: 2030-01-02 BS)
document.getElementById('fillDefaultParentDobsBtn').addEventListener('click', () => {
  const setIfInput = (name, val) => {
    const el = document.querySelector(`#editForm [name="${name}"]`);
    if (el) el.value = val;
  };
  setIfInput('fatherDobYearLoc', '2025');
  setIfInput('fatherDobMonthLoc', '12');
  setIfInput('fatherDobDayLoc', '30');
  setIfInput('motherDobYearLoc', '2030');
  setIfInput('motherDobMonthLoc', '01');
  setIfInput('motherDobDayLoc', '02');
  const sub = state.submissions.find((s) => s.id === state.selectedId);
  if (sub) renderStaffInsights(sub, { ...(sub.formData || {}), ...collectFormValues() });
  showToast('📅 Injected default DOBs — Father: 2025-12-30, Mother: 2030-01-02');
});

// Chained Marriage Registration Auto-Fill (pauses safely before Submit)
document.getElementById('autofillMarriageBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!assertScriptFieldsValid()) return;
  const btn = document.getElementById('autofillMarriageBtn');
  btn.disabled = true;
  btn.textContent = '💍 Filling Marriage...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/donidcr-marriage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Marriage auto-fill failed');
    showToast(`✓ ${data.message}`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '💍 Auto-Fill Marriage (Review)';
    refreshDonidcrStatus();
  }
});

// 1-Click Direct Marriage Registration Submit
document.getElementById('directSubmitMarriageBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!assertScriptFieldsValid()) return;
  if (!confirm('Auto-resolve Birth IDs and submit this Marriage Registration directly to DONIDCR?\n\nClick Cancel if you prefer "Auto-Fill Marriage (Review)" first.')) {
    return;
  }
  const btn = document.getElementById('directSubmitMarriageBtn');
  btn.disabled = true;
  btn.textContent = '🚀 Submitting Marriage...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/donidcr-marriage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData, submitForm: true })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Marriage submit failed');
    showToast(data.ok ? `✓ ${data.message}` : `⚠️ ${data.message}`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 1-Click Marriage Register';
    refreshDonidcrStatus();
  }
});

// 1-Click Direct Migration Registration Submit (Zero-UI Direct POST)
document.getElementById('directSubmitMigrationBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!assertScriptFieldsValid()) return;
  if (!confirm('Auto-resolve Household Head Birth ID and submit this Migration Registration directly to DONIDCR via 1-Shot HTTP POST?')) {
    return;
  }
  const btn = document.getElementById('directSubmitMigrationBtn');
  btn.disabled = true;
  btn.textContent = '🚀 Submitting Migration...';
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/donidcr-migration-direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData, dryRun: false })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Migration submit failed');
    showToast(data.ok ? `✓ ${data.message}` : `⚠️ ${data.message}`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 1-Click Migration Register';
    refreshDonidcrStatus();
  }
});

// Dynamic Quick Signatory Switcher (1 Adakshya + 4 Sadasya for Karyabahak)
const DEFAULT_WARD_SIGNATORIES = [
  { id: 'chair-1', role: 'chair', nameNp: 'विश्वनाथ ठाकुर', nameEn: 'Bishwanath Thakur' },
  { id: 'member-1', role: 'member', nameNp: 'बिरेन्द्र कुमार मेहता', nameEn: 'Birendra Kumar Mehta' }
];

function getWardSignatories(settings = {}) {
  if (Array.isArray(settings.wardSignatories) && settings.wardSignatories.length > 0) {
    return settings.wardSignatories;
  }
  return DEFAULT_WARD_SIGNATORIES;
}

function signatoryToChairFields(sig) {
  const isChair = sig.role === 'chair';
  return {
    wardChairNameNp: sig.nameNp || '',
    wardChairTitleNp: isChair ? 'वडा अध्यक्ष' : 'कार्यवाहक वडा अध्यक्ष',
    wardChairNameEn: sig.nameEn || '',
    wardChairTitleEn: isChair ? 'Ward Chairman' : 'Act. Ward Chairman'
  };
}

function syncSignatoryQuickSelect(settings = {}) {
  const sel = document.getElementById('signatoryQuickSelect');
  if (!sel) return;
  const list = getWardSignatories(settings);
  sel.innerHTML = '';

  const curNp = (settings.wardChairNameNp || '').trim();
  const curEn = (settings.wardChairNameEn || '').trim().toLowerCase();
  let matchedId = '';

  for (const sig of list) {
    const id = sig.id || `${sig.role}-${sig.nameEn || sig.nameNp}`;
    const opt = document.createElement('option');
    opt.value = id;
    const roleTag = sig.role === 'chair' ? 'वडा अध्यक्ष (Adakshya)' : 'कार्यवाहक (Sadasya)';
    const displayName = sig.nameNp || sig.nameEn || 'Member';
    opt.textContent = `✍️ ${displayName} — ${roleTag}`;
    sel.appendChild(opt);

    const matchNp = curNp && sig.nameNp && curNp === sig.nameNp.trim();
    const matchEn = curEn && sig.nameEn && curEn === sig.nameEn.trim().toLowerCase();
    if (!matchedId && (matchNp || matchEn)) {
      matchedId = id;
    }
  }

  if (!matchedId && curNp) {
    const customCur = document.createElement('option');
    customCur.value = '__current__';
    customCur.textContent = `✍️ ${curNp} (${settings.wardChairTitleNp || 'Signatory'})`;
    sel.appendChild(customCur);
    matchedId = '__current__';
  }

  const manageOpt = document.createElement('option');
  manageOpt.value = '__manage__';
  manageOpt.textContent = '⚙️ Manage Ward Members (अध्यक्ष / सदस्य थप्नुहोस्)...';
  sel.appendChild(manageOpt);

  if (matchedId) sel.value = matchedId;
  pushConfigToSifarisPanel(settings);
}

// ======================================================
// TWO-PART WORKSPACE SWITCHER: Vital Registration | Sifaris
// ======================================================
function pushConfigToSifarisPanel(settingsOverride) {
  const frame = document.getElementById('sifarisPanelFrame');
  if (!frame || !frame.contentWindow || !frame.getAttribute('src')) return;
  const s = settingsOverride || state.settings || {};
  try {
    frame.contentWindow.postMessage({
      type: 'WARD_SIFARIS_CONFIG',
      payload: {
        municipalityNameNp: s.municipalityNameNp,
        officeDistrictNp: s.officeDistrictNp,
        provinceNameNp: s.provinceNameNp,
        wardNoNp: s.wardNoNp,
        wardChairNameNp: s.wardChairNameNp,
        wardChairTitleNp: s.wardChairTitleNp,
        wardSignatories: s.wardSignatories,
        frequentReceivers: getFrequentReceivers(s),
        todayBs: state.info?.todayBs || ''
      }
    }, '*');
  } catch {}
}

let pendingNabalakSifarisPayload = null;

window.addEventListener('message', (event) => {
  if (event?.data?.type === 'WARD_SIFARIS_READY') {
    pushConfigToSifarisPanel();
    if (pendingNabalakSifarisPayload) {
      const frame = document.getElementById('sifarisPanelFrame');
      try {
        frame?.contentWindow?.postMessage({
          type: 'WARD_SIFARIS_OPEN_NABALAK',
          payload: pendingNabalakSifarisPayload
        }, '*');
      } catch {}
      pendingNabalakSifarisPayload = null;
    }
  } else if (event?.data?.type === 'WARD_SIFARIS_OPEN_RECEIVERS_SETTINGS') {
    document.getElementById('openSettingsBtn')?.click();
    setTimeout(() => {
      document.getElementById('frequentReceiversSection')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
  }
});

document.getElementById('openNabalakSifarisBtn')?.addEventListener('click', () => {
  const curSub = state.submissions.find((s) => s.id === state.selectedId);
  if (!curSub) return;
  const fd = curSub.formData || {};
  const extra = curSub.userHints?.extraInputs || {};
  const payload = {
    birthRegNo: String(fd.birthRegNo || extra.birthRegNo || '').trim(),
    applicantRole: (fd.applicantRole || extra.applicantRole) === 'आमा' ? 'आमा' : 'बाबु',
    phone: String(fd.phone || curSub.userHints?.phone || '').trim()
  };
  if (!payload.birthRegNo) {
    showToast('⚠️ Birth Registration No. is missing.');
    return;
  }
  const frame = document.getElementById('sifarisPanelFrame');
  const alreadyLoaded = Boolean(frame && frame.getAttribute('src'));
  if (!alreadyLoaded) {
    pendingNabalakSifarisPayload = payload;
  }
  switchMainPanel('sifaris');
  if (alreadyLoaded) {
    try {
      frame.contentWindow?.postMessage({
        type: 'WARD_SIFARIS_OPEN_NABALAK',
        payload
      }, '*');
    } catch {}
  }
  showToast(`👧 Opening नाबालक परिचयपत्र & fetching Birth Reg #${payload.birthRegNo}...`);
});

function switchMainPanel(panelName) {
  const vitalEl = document.getElementById('vitalWorkspace');
  const sifarisEl = document.getElementById('sifarisWorkspace');
  const navVitalBtn = document.getElementById('navVitalBtn');
  const navSifarisBtn = document.getElementById('navSifarisBtn');
  const isSifaris = panelName === 'sifaris';

  if (vitalEl) vitalEl.style.display = isSifaris ? 'none' : '';
  if (sifarisEl) sifarisEl.style.display = isSifaris ? 'flex' : 'none';
  if (navVitalBtn) navVitalBtn.classList.toggle('active', !isSifaris);
  if (navSifarisBtn) navSifarisBtn.classList.toggle('active', isSifaris);

  if (isSifaris) {
    const frame = document.getElementById('sifarisPanelFrame');
    if (frame && !frame.getAttribute('src')) {
      frame.setAttribute('src', frame.getAttribute('data-src'));
    } else {
      pushConfigToSifarisPanel();
    }
  }
  try {
    sessionStorage.setItem('wardDeskActivePanel', isSifaris ? 'sifaris' : 'vital');
  } catch {}
}

document.getElementById('navVitalBtn')?.addEventListener('click', () => switchMainPanel('vital'));
document.getElementById('navSifarisBtn')?.addEventListener('click', () => switchMainPanel('sifaris'));
try {
  if (sessionStorage.getItem('wardDeskActivePanel') === 'sifaris') {
    switchMainPanel('sifaris');
  }
} catch {}

document.getElementById('signatoryQuickSelect').addEventListener('change', async (e) => {
  const val = e.target.value;
  if (val === '__manage__') {
    document.getElementById('openSettingsBtn').click();
    setTimeout(() => {
      document.getElementById('wardSignatoriesSection')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
    return;
  }
  if (val === '__current__') return;

  const list = getWardSignatories(state.settings || {});
  const sig = list.find((s) => (s.id || `${s.role}-${s.nameEn || s.nameNp}`) === val);
  if (!sig) return;

  const preset = signatoryToChairFields(sig);
  await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset)
  });
  // Also immediately update the currently open submission & refresh A4 preview
  if (state.selectedId) {
    const cur = collectFormValues();
    const merged = { ...cur, ...preset };
    await fetch(`/api/submissions/${state.selectedId}/form`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged)
    });
  }
  showToast(`✍️ Active signatory: ${preset.wardChairNameNp || preset.wardChairNameEn} (${preset.wardChairTitleNp})`);
});

// Auto-Print toggle handler
document.getElementById('autoPrintToggle').addEventListener('change', async (e) => {
  const autoPrint = e.target.checked;
  updateModeLabels(autoPrint);
  await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoPrint })
  });
  showToast(autoPrint
    ? '⚡ Auto-Print Mode ON: New uploads will print directly to your printer!'
    : '📝 Review Mode ON: New uploads will wait for your review before printing.');
});

// Tabs
for (const tabBtn of document.querySelectorAll('.tab')) {
  tabBtn.addEventListener('click', async () => {
    const switchingToPreview = tabBtn.dataset.tab === 'preview' && !tabBtn.classList.contains('active');
    if (switchingToPreview && state.selectedId) {
      // Auto-save any edits made in the Review tab so Preview & Print always show the latest date/fields
      try {
        const formData = collectFormValues();
        await fetch(`/api/submissions/${state.selectedId}/form`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData)
        });
      } catch {}
    }
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    tabBtn.classList.add('active');
    document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add('active');
    if (tabBtn.dataset.tab === 'preview' && state.selectedId) {
      const pageSel = document.getElementById('previewPageSelect');
      const svcId = document.getElementById('editServiceType')?.value || '';
      const pageParam = (svcId === 'citizenship_copy' && pageSel) ? `&page=${encodeURIComponent(pageSel.value)}` : '';
      document.getElementById('previewFrame').src = `/api/submissions/${state.selectedId}/preview?t=${Date.now()}${pageParam}`;
    }
  });
}

// Save edits
document.getElementById('saveFormBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  const formData = collectFormValues();
  const res = await fetch(`/api/submissions/${state.selectedId}/form`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(formData)
  });
  if (res.ok) {
    showToast('✓ Changes saved & A4 PDF updated');
  } else {
    showToast('Failed to save changes');
  }
});

// Direct Print to Computer Printer (supports pageMode: 'both' | 'front' | 'back')
async function triggerDirectPrint(pageMode = 'both') {
  if (!state.selectedId) return;
  const btn = pageMode === 'front'
    ? document.getElementById('printFrontPageBtn')
    : pageMode === 'back'
      ? document.getElementById('printBackPageBtn')
      : document.getElementById('printNowBtn');
  const origText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '🖨️ Printing...';
  }
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formData, pageMode })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Print failed');
    const lbl = pageMode === 'front' ? 'Page 1 (अगाडि)' : pageMode === 'back' ? 'Page 2 (पछाडि)' : 'Form';
    showToast(`✓ Sent ${lbl} directly to printer: ${data.printResult.printer}`);
  } catch (err) {
    showToast(`❌ Print error: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }
}

document.getElementById('printNowBtn').addEventListener('click', () => triggerDirectPrint('both'));
document.getElementById('previewDirectPrintBtn').addEventListener('click', () => {
  const svcId = document.getElementById('editServiceType')?.value || '';
  const pageSel = document.getElementById('previewPageSelect');
  const mode = (svcId === 'citizenship_copy' && pageSel) ? pageSel.value : 'both';
  triggerDirectPrint(mode);
});
const printFrontPageBtn = document.getElementById('printFrontPageBtn');
if (printFrontPageBtn) printFrontPageBtn.addEventListener('click', () => triggerDirectPrint('front'));
const printBackPageBtn = document.getElementById('printBackPageBtn');
if (printBackPageBtn) printBackPageBtn.addEventListener('click', () => triggerDirectPrint('back'));
const previewPageSelect = document.getElementById('previewPageSelect');
if (previewPageSelect) {
  previewPageSelect.addEventListener('change', () => {
    if (!state.selectedId) return;
    document.getElementById('previewFrame').src = `/api/submissions/${state.selectedId}/preview?t=${Date.now()}&page=${encodeURIComponent(previewPageSelect.value)}`;
  });
}

document.getElementById('browserPrintBtn').addEventListener('click', () => {
  const iframe = document.getElementById('previewFrame');
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  }
});

document.getElementById('openPdfBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  const btn = document.getElementById('openPdfBtn');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '📑 Updating PDF...';
  // Open tab synchronously inside click event so browser popup blocker never blocks it
  const pdfWin = window.open('about:blank', '_blank');
  try {
    const formData = collectFormValues();
    const res = await fetch(`/api/submissions/${state.selectedId}/form`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData)
    });
    if (!res.ok) throw new Error('Failed to update PDF');
    const url = `/api/submissions/${state.selectedId}/pdf?t=${Date.now()}`;
    if (pdfWin) pdfWin.location.href = url;
    else window.open(url, '_blank');
  } catch (err) {
    if (pdfWin) pdfWin.close();
    showToast(`❌ ${err.message || 'Could not open PDF'}`);
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
  }
});

document.getElementById('reanalyzeBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  await fetch(`/api/submissions/${state.selectedId}/reanalyze`, { method: 'POST' });
  showToast('🔄 Re-analyzing with AI...');
});

document.getElementById('deleteSubBtn').addEventListener('click', async () => {
  if (!state.selectedId) return;
  if (!confirm('Delete this submission?')) return;
  await fetch(`/api/submissions/${state.selectedId}`, { method: 'DELETE' });
  state.selectedId = null;
  await loadSubmissions();
  showToast('Submission deleted');
});

// Demo upload button
document.getElementById('testDemoBtn').addEventListener('click', async () => {
  const res = await fetch('/api/submissions/demo', { method: 'POST' });
  const sub = await res.json();
  state.selectedId = sub.id;
  showToast(`Created Demo Token #${String(sub.tokenNumber).padStart(3, '0')}`);
});

// Custom Standalone CIMS Verification Modal
const cimsModal = document.getElementById('cimsModal');
const openCimsLookupBtn = document.getElementById('openCimsLookupBtn');
const closeCimsModalBtn = document.getElementById('closeCimsModalBtn');
const customCimsForm = document.getElementById('customCimsForm');
const customCimsResult = document.getElementById('customCimsResult');

if (openCimsLookupBtn && cimsModal) {
  openCimsLookupBtn.addEventListener('click', () => {
    const distInput = document.getElementById('customCimsDistrict');
    if (distInput && !distInput.value.trim()) {
      distInput.value = state.settings?.officeDistrictNp || 'सुनसरी';
    }
    cimsModal.style.display = 'flex';
    setTimeout(() => document.getElementById('customCimsNo')?.focus(), 50);
  });
}

if (closeCimsModalBtn && cimsModal) {
  closeCimsModalBtn.addEventListener('click', () => {
    cimsModal.style.display = 'none';
  });
  cimsModal.addEventListener('click', (e) => {
    if (e.target === cimsModal) cimsModal.style.display = 'none';
  });
}

const clearCustomCimsBtn = document.getElementById('clearCustomCimsBtn');
if (clearCustomCimsBtn) {
  clearCustomCimsBtn.addEventListener('click', () => {
    document.getElementById('customCimsNo').value = '';
    document.getElementById('customCimsDate').value = '';
    document.getElementById('customCimsDistrict').value = state.settings?.officeDistrictNp || 'सुनसरी';
    if (customCimsResult) {
      customCimsResult.style.display = 'none';
      customCimsResult.innerHTML = '';
    }
    document.getElementById('customCimsNo').focus();
  });
}

if (customCimsForm) {
  customCimsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const citizenshipNo = document.getElementById('customCimsNo').value.trim();
    const issueDateBs = document.getElementById('customCimsDate').value.trim();
    const issueDistrict = document.getElementById('customCimsDistrict').value.trim() || 'सुनसरी';
    const btn = document.getElementById('runCustomCimsBtn');

    btn.disabled = true;
    btn.textContent = '⏳ Checking CIMS...';
    customCimsResult.style.display = 'block';
    customCimsResult.innerHTML = `<div style="padding:12px; border-radius:10px; background:#eff6ff; color:#1d4ed8; font-weight:700; text-align:center;">🔍 Querying government CIMS via DONIDCR...</div>`;

    try {
      const res = await fetch('/api/donidcr/cims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ citizenshipNo, issueDateBs, issueDistrict })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'CIMS request failed');

      if (data.ok && data.normalized) {
        const n = data.normalized;
        const sec = data.elapsedMs ? ` in ${(data.elapsedMs / 1000).toFixed(2)}s` : '';
        const addrNp = [n.districtNe, n.localLevelNe, n.ward ? `वडा नं. ${n.ward}` : ''].filter(Boolean).join(', ');
        const addrEn = [n.districtEn, n.localLevelEn, n.ward ? `Ward ${n.ward}` : ''].filter(Boolean).join(', ');
        const copySummary = [
          `Citizenship No: ${n.citizenshipNo}`,
          `Issue Date BS: ${n.issueDateBs}`,
          `Name (NP): ${n.fullNameNe}`,
          `Name (EN): ${n.fullNameEn}`,
          `DOB (BS / AD): ${n.dobBsRaw || '-'} / ${n.dobAdRaw || '-'}`,
          `Gender: ${n.genderNe || '-'} (${n.genderEn || '-'})`,
          `Address (NP): ${addrNp || '-'}`,
          `Address (EN): ${addrEn || '-'}`,
          `Father: ${n.fatherNameNe || n.fatherNameEn || '-'}`,
          `Mother: ${n.motherNameNe || n.motherNameEn || '-'}`,
          n.spouseNameNe || n.spouseNameEn ? `Spouse: ${n.spouseNameNe || n.spouseNameEn}` : ''
        ].filter(Boolean).join('\n');

        customCimsResult.innerHTML = `
          <div style="border:1.5px solid #86efac; background:#f0fdf4; border-radius:10px; padding:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
              <strong style="color:#166534; font-size:0.9rem;">✅ CIMS Verified${sec}</strong>
              <button type="button" id="copyCimsResultBtn" class="btn btn-outline" style="padding:4px 10px; font-size:0.76rem; background:#fff;">📋 Copy</button>
            </div>
            <table style="width:100%; border-collapse:collapse; font-size:0.83rem; background:#fff; border-radius:6px; overflow:hidden;">
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; width:36%; color:#334155;">नाम, थर (NP)</td><td style="padding:6px 8px; font-weight:700; color:#0f172a;">${escapeHtml(n.fullNameNe || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">Full Name (EN)</td><td style="padding:6px 8px; font-weight:700; color:#0f172a;">${escapeHtml(n.fullNameEn || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">DOB (BS / AD)</td><td style="padding:6px 8px;">${escapeHtml(n.dobBsRaw || '—')} / ${escapeHtml(n.dobAdRaw || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">लिङ्ग (Gender)</td><td style="padding:6px 8px;">${escapeHtml([n.genderNe, n.genderEn].filter(Boolean).join(' / ') || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">ठेगाना (NP)</td><td style="padding:6px 8px;">${escapeHtml(addrNp || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">Address (EN)</td><td style="padding:6px 8px;">${escapeHtml(addrEn || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">बुवा (Father)</td><td style="padding:6px 8px;">${escapeHtml([n.fatherNameNe, n.fatherNameEn].filter(Boolean).join(' / ') || '—')}</td></tr>
              <tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 8px; font-weight:700; color:#334155;">आमा (Mother)</td><td style="padding:6px 8px;">${escapeHtml([n.motherNameNe, n.motherNameEn].filter(Boolean).join(' / ') || '—')}</td></tr>
              ${(n.spouseNameNe || n.spouseNameEn) ? `<tr><td style="padding:6px 8px; font-weight:700; color:#334155;">पति/पत्नी (Spouse)</td><td style="padding:6px 8px;">${escapeHtml([n.spouseNameNe, n.spouseNameEn].filter(Boolean).join(' / '))}</td></tr>` : ''}
            </table>
            <details style="margin-top:8px; font-size:0.76rem; color:#475569;">
              <summary style="cursor:pointer; font-weight:700;">Raw CIMS JSON</summary>
              <pre style="margin-top:6px; padding:8px; background:#0f172a; color:#e2e8f0; border-radius:6px; overflow:auto; max-height:180px;">${escapeHtml(JSON.stringify(data.raw || data.normalized, null, 2))}</pre>
            </details>
          </div>
        `;
        const copyBtn = document.getElementById('copyCimsResultBtn');
        if (copyBtn) {
          copyBtn.addEventListener('click', () => {
            navigator.clipboard?.writeText(copySummary);
            showToast('📋 Copied CIMS details to clipboard');
          });
        }
      } else {
        customCimsResult.innerHTML = `
          <div style="border:1.5px solid #fcd34d; background:#fffbeb; color:#92400e; border-radius:10px; padding:12px; font-size:0.86rem;">
            <strong>⚠️ No CIMS Data Returned</strong><br/>
            <span>${escapeHtml(data.message || data.error || 'No record found in CIMS. Many older or unindexed citizenship cards do not return CIMS data — double-check the number/issue date, or proceed using manual/OCR details.')}</span>
          </div>
        `;
      }
    } catch (err) {
      customCimsResult.innerHTML = `
        <div style="border:1.5px solid #fecaca; background:#fef2f2; color:#b91c1c; border-radius:10px; padding:12px; font-size:0.86rem;">
          <strong>❌ CIMS Error</strong><br/>
          <span>${escapeHtml(err.message || 'Could not query CIMS. Make sure DONIDCR Browser is logged in.')}</span>
        </div>
      `;
    } finally {
      btn.disabled = false;
      btn.textContent = '🔍 Verify in CIMS';
    }
  });
}

// Settings Modal
const settingsModal = document.getElementById('settingsModal');
const aiProviderSelect = document.getElementById('aiProviderSelect');

function syncProviderFields() {
  const p = aiProviderSelect.value;
  document.getElementById('geminiModelWrap').style.display = p === 'gemini' ? 'flex' : 'none';
  document.getElementById('geminiKeyWrap').style.display = p === 'gemini' ? 'flex' : 'none';
  document.getElementById('openaiModelWrap').style.display = p === 'openai' ? 'flex' : 'none';
  document.getElementById('openaiKeyWrap').style.display = p === 'openai' ? 'flex' : 'none';
}
aiProviderSelect.addEventListener('change', syncProviderFields);

const geminiModelSelect = document.getElementById('geminiModelSelect');
const geminiCustomModelInput = document.getElementById('geminiCustomModelInput');
if (geminiModelSelect && geminiCustomModelInput) {
  geminiModelSelect.addEventListener('change', () => {
    geminiCustomModelInput.style.display = geminiModelSelect.value === '__CUSTOM__' ? 'block' : 'none';
  });
}

function createWardSignatoryRow(sig = {}) {
  const tr = document.createElement('tr');
  tr.style.borderBottom = '1px solid #e2e8f0';
  tr.dataset.sigId = sig.id || `sig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const tdRole = document.createElement('td');
  tdRole.style.padding = '5px 6px';
  const roleSel = document.createElement('select');
  roleSel.className = 'ws-role';
  roleSel.style.cssText = 'width:100%; padding:5px 6px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.8rem; background:#fff;';
  roleSel.innerHTML = `
    <option value="chair">वडा अध्यक्ष (Adakshya)</option>
    <option value="member">वडा सदस्य (Sadasya)</option>
  `;
  roleSel.value = sig.role === 'chair' ? 'chair' : 'member';
  tdRole.appendChild(roleSel);
  tr.appendChild(tdRole);

  const tdNp = document.createElement('td');
  tdNp.style.padding = '5px 6px';
  const npIn = document.createElement('input');
  npIn.type = 'text';
  npIn.className = 'ws-name-np';
  npIn.value = sig.nameNp || '';
  npIn.placeholder = 'नाम, थर (नेपाली)';
  npIn.style.cssText = 'width:100%; padding:5px 7px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.82rem;';
  tdNp.appendChild(npIn);
  tr.appendChild(tdNp);

  const tdEn = document.createElement('td');
  tdEn.style.padding = '5px 6px';
  const enIn = document.createElement('input');
  enIn.type = 'text';
  enIn.className = 'ws-name-en';
  enIn.value = sig.nameEn || '';
  enIn.placeholder = 'Full Name (English)';
  enIn.style.cssText = 'width:100%; padding:5px 7px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.82rem;';
  tdEn.appendChild(enIn);
  tr.appendChild(tdEn);

  const tdAct = document.createElement('td');
  tdAct.style.cssText = 'padding:5px 4px; text-align:center;';
  const rmBtn = document.createElement('button');
  rmBtn.type = 'button';
  rmBtn.textContent = '✕';
  rmBtn.title = 'Remove';
  rmBtn.style.cssText = 'border:none; background:#fee2e2; color:#dc2626; border-radius:6px; width:24px; height:24px; cursor:pointer; font-weight:800; font-size:0.75rem;';
  rmBtn.onclick = () => tr.remove();
  tdAct.appendChild(rmBtn);
  tr.appendChild(tdAct);

  return tr;
}

function renderWardSignatoriesTable(settings = {}) {
  const tbody = document.getElementById('wardSignatoriesBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  for (const sig of getWardSignatories(settings)) {
    tbody.appendChild(createWardSignatoryRow(sig));
  }
}

function collectWardSignatoriesTable() {
  const tbody = document.getElementById('wardSignatoriesBody');
  if (!tbody) return [];
  const list = [];
  for (const tr of tbody.querySelectorAll('tr')) {
    const role = tr.querySelector('.ws-role')?.value === 'chair' ? 'chair' : 'member';
    const nameNp = (tr.querySelector('.ws-name-np')?.value || '').trim();
    const nameEn = (tr.querySelector('.ws-name-en')?.value || '').trim();
    if (!nameNp && !nameEn) continue;
    list.push({
      id: tr.dataset.sigId || `sig-${list.length + 1}`,
      role,
      nameNp,
      nameEn
    });
  }
  return list;
}

document.getElementById('addWardMemberBtn').addEventListener('click', () => {
  const tbody = document.getElementById('wardSignatoriesBody');
  if (!tbody) return;
  tbody.appendChild(createWardSignatoryRow({ role: 'member', nameNp: '', nameEn: '' }));
});

const DEFAULT_FREQUENT_RECEIVERS = [
  { id: 'rec-1', post: '', office: 'जिल्ला प्रशासन कार्यालय', address: 'इनरुवा, सुनसरी' },
  { id: 'rec-2', post: '', office: 'इनरुवा नगरपालिका, नगर कार्यपालिकाको कार्यालय', address: 'इनरुवा, सुनसरी' },
  { id: 'rec-3', post: '', office: 'भूमिसुधार तथा मालपोत कार्यालय', address: 'इनरुवा, सुनसरी' }
];

function getFrequentReceivers(settings = {}) {
  if (Array.isArray(settings.frequentReceivers)) {
    return settings.frequentReceivers;
  }
  return DEFAULT_FREQUENT_RECEIVERS;
}

function createFrequentReceiverRow(rec = {}) {
  const tr = document.createElement('tr');
  tr.style.borderTop = '1px solid #e2e8f0';
  tr.dataset.recId = rec.id || `rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const makeTdInput = (cls, val, placeholder) => {
    const td = document.createElement('td');
    td.style.padding = '5px 6px';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = cls;
    inp.value = val || '';
    inp.placeholder = placeholder;
    inp.style.cssText = 'width:100%; padding:5px 7px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.82rem;';
    td.appendChild(inp);
    return td;
  };

  tr.appendChild(makeTdInput('fr-post', rec.post, 'e.g. प्रमुख जिल्ला अधिकारी'));
  tr.appendChild(makeTdInput('fr-office', rec.office, 'कार्यालयको नाम'));
  tr.appendChild(makeTdInput('fr-address', rec.address, 'इनरुवा, सुनसरी'));

  const tdAct = document.createElement('td');
  tdAct.style.cssText = 'padding:5px 4px; text-align:center;';
  const rmBtn = document.createElement('button');
  rmBtn.type = 'button';
  rmBtn.textContent = '✕';
  rmBtn.title = 'Delete Receiver';
  rmBtn.style.cssText = 'border:none; background:#fee2e2; color:#dc2626; border-radius:6px; width:24px; height:24px; cursor:pointer; font-weight:800; font-size:0.75rem;';
  rmBtn.onclick = () => tr.remove();
  tdAct.appendChild(rmBtn);
  tr.appendChild(tdAct);

  return tr;
}

function renderFrequentReceiversTable(settings = {}) {
  const tbody = document.getElementById('frequentReceiversBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  for (const rec of getFrequentReceivers(settings)) {
    tbody.appendChild(createFrequentReceiverRow(rec));
  }
}

function collectFrequentReceiversTable() {
  const tbody = document.getElementById('frequentReceiversBody');
  if (!tbody) return [];
  const list = [];
  for (const tr of tbody.querySelectorAll('tr')) {
    const post = (tr.querySelector('.fr-post')?.value || '').trim();
    const office = (tr.querySelector('.fr-office')?.value || '').trim();
    const address = (tr.querySelector('.fr-address')?.value || '').trim();
    if (!post && !office && !address) continue;
    list.push({
      id: tr.dataset.recId || `rec-${list.length + 1}`,
      post,
      office,
      address
    });
  }
  return list;
}

document.getElementById('addFrequentReceiverBtn')?.addEventListener('click', () => {
  const tbody = document.getElementById('frequentReceiversBody');
  if (!tbody) return;
  tbody.appendChild(createFrequentReceiverRow({ post: '', office: '', address: 'इनरुवा, सुनसरी' }));
});

document.getElementById('openSettingsBtn').addEventListener('click', async () => {
  await loadInfo();
  const s = state.settings || {};
  const form = document.getElementById('settingsForm');
  for (const el of form.querySelectorAll('input[name], select[name]')) {
    if (el.type === 'checkbox') el.checked = Boolean(s[el.name]);
    else el.value = s[el.name] || '';
  }
  if (geminiModelSelect && geminiCustomModelInput) {
    const savedModel = (s.geminiModel || 'gemini-3.5-flash-lite').trim();
    const hasOption = Array.from(geminiModelSelect.options).some((o) => o.value === savedModel && o.value !== '__CUSTOM__');
    if (hasOption) {
      geminiModelSelect.value = savedModel;
      geminiCustomModelInput.value = '';
      geminiCustomModelInput.style.display = 'none';
    } else {
      geminiModelSelect.value = '__CUSTOM__';
      geminiCustomModelInput.value = savedModel;
      geminiCustomModelInput.style.display = 'block';
    }
  }
  renderWardSignatoriesTable(s);
  renderFrequentReceiversTable(s);
  syncProviderFields();
  settingsModal.style.display = 'flex';
});

document.getElementById('closeSettingsBtn').addEventListener('click', () => {
  settingsModal.style.display = 'none';
});
document.getElementById('cancelSettingsBtn').addEventListener('click', () => {
  settingsModal.style.display = 'none';
});

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const payload = {};
  for (const el of form.querySelectorAll('input[name], select[name]')) {
    payload[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  if (geminiModelSelect && geminiCustomModelInput && geminiModelSelect.value === '__CUSTOM__') {
    payload.geminiModel = geminiCustomModelInput.value.trim() || 'gemini-2.5-flash';
  }
  payload.wardSignatories = collectWardSignatoriesTable();
  payload.frequentReceivers = collectFrequentReceiversTable();
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    settingsModal.style.display = 'none';
    await loadInfo();
    showToast('✓ Settings saved!');
  }
});

// Firebase 24/7 Cloud Sync button (works independently on ANY staff PC, auto-deletes after local sync!)
function updateCloudSyncButton(fs = {}) {
  const btn = document.getElementById('tunnelToggleBtn');
  if (!btn) return;
  const perm = fs.permanentUrl || 'https://ward-qr.web.app';
  if (fs.enabled && fs.connected) {
    btn.textContent = '☁️ Cloud Live (ward-qr.web.app)';
    btn.style.background = '#15803d';
    btn.title = `24/7 Cloud Queue Connected (${perm}) — Synced: ${fs.syncedCount || 0} (auto-deletes from Firebase after local save). Click to copy URL or pause.`;
    btn.dataset.cloudEnabled = '1';
    btn.dataset.url = perm;
  } else if (fs.enabled) {
    btn.textContent = '⏳ Connecting Cloud...';
    btn.style.background = '#b45309';
    btn.title = fs.lastError ? `Reconnecting: ${fs.lastError}` : 'Connecting to ward-qr Firebase...';
    btn.dataset.cloudEnabled = '1';
    btn.dataset.url = perm;
  } else {
    btn.textContent = '☁️ Cloud Sync OFF';
    btn.style.background = '#334155';
    btn.title = 'Click to turn ON 24/7 Cloud Queue sync from ward-qr.web.app';
    btn.dataset.cloudEnabled = '0';
    btn.dataset.url = perm;
  }
}

function updateTunnelButton(t = {}) {
  updateCloudSyncButton({ enabled: Boolean(t.running), connected: Boolean(t.running), permanentUrl: t.permanentUrl });
}

const tunnelToggleBtn = document.getElementById('tunnelToggleBtn');
if (tunnelToggleBtn) {
  tunnelToggleBtn.addEventListener('click', async () => {
    const isEnabled = tunnelToggleBtn.dataset.cloudEnabled === '1';
    const perm = tunnelToggleBtn.dataset.url || 'https://ward-qr.web.app';
    if (isEnabled) {
      const pauseIt = confirm(`24/7 Permanent QR is LIVE!\n\nPublic Upload URL:\n${perm}\n\nAny citizen on any mobile data/Wi-Fi can upload anytime (even if this PC is off). Once synced to a staff PC, data is automatically deleted from Firebase.\n\nClick OK to PAUSE Cloud Sync on this PC, or Cancel to keep it active (and copy the link).`);
      if (!pauseIt) {
        navigator.clipboard?.writeText(perm).catch(() => {});
        showToast(`📋 Copied permanent link: ${perm}`);
        return;
      }
    }
    tunnelToggleBtn.disabled = true;
    try {
      const res = await fetch('/api/firebase-sync/toggle', { method: 'POST' });
      const st = await res.json();
      updateCloudSyncButton(st);
      showToast(st.enabled ? '☁️ Cloud Sync ON (ward-qr.web.app)' : '⏸️ Cloud Sync paused on this PC');
    } finally {
      tunnelToggleBtn.disabled = false;
    }
  });
}

// Real-time SSE updates
function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('firebase_sync_updated', (ev) => {
    try {
      updateCloudSyncButton(JSON.parse(ev.data));
    } catch {}
  });
  es.addEventListener('tunnel_updated', (ev) => {
    try {
      const t = JSON.parse(ev.data);
      updateTunnelButton(t);
      loadInfo();
    } catch {}
  });
  es.addEventListener('submission_created', (ev) => {
    const sub = JSON.parse(ev.data);
    state.submissions = [sub, ...state.submissions.filter((s) => s.id !== sub.id)];
    renderQueue();
    if (!state.selectedId) {
      selectSubmission(sub.id);
    }
    showToast(`📥 New scan received: Token #${String(sub.tokenNumber).padStart(3, '0')}`);
  });

  es.addEventListener('submission_updated', (ev) => {
    const sub = JSON.parse(ev.data);
    const idx = state.submissions.findIndex((s) => s.id === sub.id);
    if (idx !== -1) state.submissions[idx] = sub;
    else state.submissions.unshift(sub);
    renderQueue();
    if (state.selectedId === sub.id) {
      renderDetail(sub);
    }
    if (sub.status === 'printed' && sub.printMode === 'auto') {
      showToast(`🖨️ Auto-printed Token #${String(sub.tokenNumber).padStart(3, '0')}!`);
    }
  });

  es.addEventListener('submission_deleted', (ev) => {
    const { id } = JSON.parse(ev.data);
    state.submissions = state.submissions.filter((s) => s.id !== id);
    renderQueue();
    if (state.selectedId === id) {
      selectSubmission(state.submissions[0]?.id || null);
    }
  });

  es.addEventListener('settings_updated', () => {
    loadInfo();
  });

  es.onerror = () => {
    document.getElementById('liveIndicator').textContent = '○ Reconnecting...';
    document.getElementById('liveIndicator').style.color = '#d97706';
  };
  es.onopen = () => {
    document.getElementById('liveIndicator').textContent = '● Live';
    document.getElementById('liveIndicator').style.color = '#16a34a';
  };
}

// Persistent Workspace Panel Toggles (Live Queue & Uploaded Photos)
function syncLayoutToggles() {
  const hideQueue = localStorage.getItem('ward_hide_queue') === '1';
  const hidePhotos = localStorage.getItem('ward_hide_photos') === '1';
  document.body.classList.toggle('hide-queue', hideQueue);
  document.body.classList.toggle('hide-photos', hidePhotos);

  const qBtn = document.getElementById('toggleQueueBtn');
  const pBtn = document.getElementById('togglePhotosBtn');
  const iqBtn = document.getElementById('inlineToggleQueueBtn');
  const ipBtn = document.getElementById('inlineTogglePhotosBtn');

  if (qBtn) {
    qBtn.classList.toggle('toggle-off', hideQueue);
    qBtn.textContent = hideQueue ? '📋 Queue (Hidden)' : '📋 Queue';
  }
  if (pBtn) {
    pBtn.classList.toggle('toggle-off', hidePhotos);
    pBtn.textContent = hidePhotos ? '🖼️ Photos (Hidden)' : '🖼️ Photos';
  }
  if (iqBtn) iqBtn.textContent = hideQueue ? '📋 Show Queue' : '📋 Hide Queue';
  if (ipBtn) ipBtn.textContent = hidePhotos ? '🖼️ Show Photos' : '🖼️ Hide Photos';
}

function toggleQueuePanel() {
  const cur = localStorage.getItem('ward_hide_queue') === '1';
  localStorage.setItem('ward_hide_queue', cur ? '0' : '1');
  syncLayoutToggles();
}

function togglePhotosPanel() {
  const cur = localStorage.getItem('ward_hide_photos') === '1';
  localStorage.setItem('ward_hide_photos', cur ? '0' : '1');
  syncLayoutToggles();
}

['toggleQueueBtn', 'inlineToggleQueueBtn'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', toggleQueuePanel);
});
['togglePhotosBtn', 'inlineTogglePhotosBtn'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', togglePhotosPanel);
});
syncLayoutToggles();

function applyUserRoleUi(user) {
  state.user = user || null;
  const pill = document.getElementById('userRolePill');
  const logoutBtn = document.getElementById('logoutBtn');
  const settingsBtn = document.getElementById('openSettingsBtn');
  const deleteBtn = document.getElementById('deleteSubBtn');
  if (user) {
    const isAdmin = user.role === 'admin';
    if (pill) {
      pill.textContent = `👤 ${user.username}`;
      pill.style.display = 'inline-block';
    }
    if (logoutBtn) logoutBtn.style.display = 'inline-block';
    if (settingsBtn) settingsBtn.style.display = isAdmin ? '' : 'none';
    if (deleteBtn) deleteBtn.style.display = isAdmin ? '' : 'none';
  } else {
    if (pill) pill.style.display = 'none';
    if (logoutBtn) logoutBtn.style.display = 'none';
  }
}

const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.reload();
  });
}

async function bootDashboard() {
  await loadServices();
  await loadInfo();
  await loadSubmissions();
  connectEvents();
  refreshDonidcrStatus();
  setInterval(refreshDonidcrStatus, 6000);
}

const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    const btn = document.getElementById('loginSubmitBtn');
    errEl.style.display = 'none';
    btn.disabled = true;
    btn.textContent = '⏳ Signing in...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Invalid credentials');
      document.getElementById('loginOverlay').style.display = 'none';
      applyUserRoleUi(data.user);
      await bootDashboard();
      showToast(`✓ Welcome, ${data.user.username}!`);
    } catch (err) {
      errEl.textContent = err.message || 'Login failed';
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.textContent = '🔐 Sign In';
    }
  });
}

document.getElementById('openMtsSiteBtn')?.addEventListener('click', async () => {
  const btn = document.getElementById('openMtsSiteBtn');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Opening...';
  try {
    const res = await fetch('/api/multitechsys/open-browser', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Could not open Darta/Chalani site');
    showToast(data.message || '✓ Online Darta/Chalani opened!');
  } catch (err) {
    showToast(`❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

// Init
(async function init() {
  try {
    const meRes = await fetch('/api/auth/me');
    const me = await meRes.json();
    if (me.authEnabled && !me.user) {
      document.getElementById('loginOverlay').style.display = 'flex';
      setTimeout(() => document.getElementById('loginUsername')?.focus(), 50);
      return;
    }
    if (me.user) applyUserRoleUi(me.user);
  } catch {}
  await bootDashboard();
})();
