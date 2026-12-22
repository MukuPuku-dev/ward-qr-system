const fs = require('fs');
const path = require('path');

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function valOrDots(val, dots = '......................') {
  const trimmed = String(val || '').trim();
  return trimmed ? `<span class="filled">${esc(trimmed)}</span>` : `<span class="dots">${dots}</span>`;
}

function renderWardLetterShell({ data, subjectNp, addresseeHtml, bodyHtml }) {
  const mun = data.municipalityNameNp || 'इनरुवा नगरपालिका';
  const ward = data.wardNoNp || '२';
  const dist = data.officeDistrictNp || 'सुनसरी';
  const prov = data.provinceNameNp || 'कोशी प्रदेश, नेपाल';
  const fy = data.fiscalYearNp || '२०८३/०८४';
  const dispatch = data.dispatchNoNp || '';
  const dateBs = data.applicationDateBs || '';
  const chairName = data.wardChairNameNp || 'विश्वनाथ ठाकुर';
  const chairTitle = data.wardChairTitleNp || 'वडा अध्यक्ष';
  const preprinted = Boolean(data.usePreprintedLetterhead);

  return `<!DOCTYPE html>
<html lang="ne">
<head>
  <meta charset="UTF-8" />
  <title>${esc(subjectNp)} - ${esc(data.fullNameNp || '')}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm 18mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: #fff; color: #000;
      font-family: 'Nirmala UI', 'Noto Sans Devanagari', 'Mangal', 'Segoe UI', Arial, sans-serif;
      font-size: 11.5pt; line-height: 1.7;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .page { width: 100%; max-width: 174mm; margin: 0 auto; }
    .letterhead {
      text-align: center;
      border-bottom: 2px solid #000;
      padding-bottom: 8px;
      margin-bottom: 12px;
      line-height: 1.35;
    }
    .letterhead .mun { font-size: 16pt; font-weight: 800; }
    .letterhead .ward { font-size: 13pt; font-weight: 700; }
    .letterhead .place { font-size: 10.5pt; }
    .preprinted-spacer { height: 34mm; }
    .meta-row {
      display: flex; justify-content: space-between; align-items: flex-start;
      margin-bottom: 22px; font-size: 10.8pt; line-height: 1.55;
    }
    .subject {
      text-align: center; font-weight: 700; font-size: 12pt;
      margin: 14px 0 18px;
      text-decoration: underline; text-underline-offset: 4px;
    }
    .addressee {
      font-weight: 600; margin-bottom: 14px; line-height: 1.55;
    }
    .body-text {
      text-align: justify;
      text-indent: 34px;
      margin-bottom: 14px;
    }
    .filled { font-weight: 600; }
    .signature-block {
      margin-top: 64px;
      display: flex;
      justify-content: flex-end;
    }
    .sig-inner {
      text-align: center;
      min-width: 190px;
      line-height: 1.55;
    }
    .sig-line {
      border-top: 1px dotted #000;
      margin-bottom: 4px;
      padding-top: 4px;
    }
    @media screen {
      body { background: #e5e7eb; padding: 18px 0; }
      .page {
        background: #fff; width: 210mm; max-width: 210mm; min-height: 297mm;
        padding: 16mm 18mm; box-shadow: 0 8px 30px rgba(0,0,0,0.14);
      }
    }
  </style>
</head>
<body>
  <div class="page">
    ${preprinted ? '<div class="preprinted-spacer"></div>' : `
    <div class="letterhead">
      <div class="mun">${esc(mun)}</div>
      <div class="ward">${esc(ward)} नं. वडा कार्यालय</div>
      <div class="place">इनरुवा, ${esc(dist)} · ${esc(prov)}</div>
    </div>`}

    <div class="meta-row">
      <div>
        <div>प. सं. : ${valOrDots(fy, '............')}</div>
        <div>च. नं. : ${valOrDots(dispatch, '............')}</div>
      </div>
      <div>
        <div>मिति : ${valOrDots(dateBs, '................')}</div>
      </div>
    </div>

    <div class="subject">विषय : ${esc(subjectNp)}</div>

    <div class="addressee">${addresseeHtml}</div>

    ${bodyHtml}

    <div class="signature-block">
      <div class="sig-inner">
        <div class="sig-line"><strong>${esc(chairName)}</strong></div>
        <div>${esc(chairTitle)}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildNepaliAddressPhrase(data) {
  const dist = data.permDistrictNp || data.officeDistrictNp || 'सुनसरी';
  const mun = data.permMunicipalityNp || data.municipalityNameNp || 'इनरुवा नगरपालिका';
  const ward = data.permWardNp || data.wardNoNp || '२';
  const former = data.formerWardNp ? `साविक वडा नं. ${esc(data.formerWardNp)} हाल ` : '';
  return `जिल्ला ${esc(dist)}, ${former}${esc(mun)} वडा नं. ${esc(ward)}`;
}

function renderUnmarriedHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const gf = data.grandfatherNameNp ? `श्री ${esc(data.grandfatherNameNp)} को ${data.genderNp === 'महिला' ? 'नातिनी' : 'नाति'}, ` : '';
  const parents = [data.fatherNameAddressNp, data.motherNameAddressNp].filter(Boolean).join(' तथा ');
  const rel = data.genderNp === 'महिला' ? 'छोरी' : 'छोरा';
  const age = data.ageYears ? `वर्ष ${esc(data.ageYears)} को ` : '';
  const cit = data.citizenshipNo ? `(ना.प्र.नं. ${esc(data.citizenshipNo)}) ` : '';

  const bodyHtml = `
    <p class="body-text">
      प्रस्तुत विषयमा ${addr} मा स्थायी बसोबास गरी बस्ने ${gf}${valOrDots(parents, '....................')} को ${rel} ${age}${valOrDots(data.fullNameNp, '......................')} ${cit} ले यस वडा कार्यालयमा पेश गर्नुभएको माग निवेदन तथा स्थलगत सर्जमिन मुचुल्का अनुसार निज आजको मितिसम्म <strong>अविवाहित</strong> रहेको व्यहोरा प्रमाणित साथ सिफारिस गरिन्छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: 'अविवाहित प्रमाणित सिफारिस सम्बन्धमा ।',
    addresseeHtml: 'यो जो जससँग सम्बन्धित छ ।',
    bodyHtml
  });
}

function renderPermanentResidenceHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const since = data.livingSinceBs ? `मिति ${esc(data.livingSinceBs)} देखि ` : '';
  const cit = data.citizenshipNo ? `ना.प्र.नं. ${esc(data.citizenshipNo)} भएका ` : '';
  const addressee = data.addressedToNp ? esc(data.addressedToNp) : 'यो जो जससँग सम्बन्धित छ ।';

  const bodyHtml = `
    <p class="body-text">
      उपरोक्त सम्बन्धमा ${addr} मा स्थायी बसोबास गर्ने ${cit}${valOrDots(data.fatherNameAddressNp, '..................')} को ${esc(data.relationLabelNp || 'छोरा')} ${valOrDots(data.fullNameNp, '......................')} ले यस वडा कार्यालयमा दिनुभएको माग निवेदन अनुसार निज ${since}${addr} मा स्थायी रुपमा बसोबास गर्दै आउनुभएको व्यहोरा सिफारिस गरिन्छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: 'स्थायी बसोबास सम्बन्धी सिफारिस ।',
    addresseeHtml: addressee,
    bodyHtml
  });
}

function renderEconomicHardshipHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const target = data.targetOfficeNp
    ? `श्री ${esc(data.targetOfficeNp)} ।`
    : `श्रीमान् नगर प्रमुख ज्यू,<br/>${esc(data.municipalityNameNp || 'इनरुवा नगरपालिका')}, नगर कार्यपालिकाको कार्यालय, इनरुवा, सुनसरी ।`;
  const beneficiary = data.patientRelationNp
    ? `निजको ${esc(data.patientRelationNp)}`
    : `निज ${valOrDots(data.fullNameNp, '..................')}`;
  const purpose = data.purposeDetailNp
    ? `${esc(data.purposeDetailNp)} को लागि`
    : 'उपचार तथा आर्थिक सहायताको लागि';

  const bodyHtml = `
    <p class="body-text">
      प्रस्तुत विषयमा ${addr} मा स्थायी बसोबास गर्ने ना.प्र.नं. ${valOrDots(data.citizenshipNo, '..............')} भएका ${valOrDots(data.fullNameNp, '......................')} ले यस वडा कार्यालयमा दिनुभएको माग निवेदन अनुसार निजको घरपरिवारको आर्थिक अवस्था अत्यन्तै कमजोर / विपन्न रहेको र ${beneficiary} को ${purpose} आर्थिक सहयोग / सहुलियतको आवश्यकता परेको हुँदा नियमानुसार आवश्यक सहयोग तथा सहुलियत उपलब्ध गराइदिनुहुन सिफारिस साथ अनुरोध छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: 'आर्थिक विपन्नता सिफारिस गरिएको सम्बन्धमा ।',
    addresseeHtml: target,
    bodyHtml
  });
}

function renderElectricityMeterHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const meterType = data.meterTypeNp || 'घरायसी विद्युत मिटर';
  const kitta = data.kittaNo ? ` कित्ता नं. ${esc(data.kittaNo)} को` : '';
  const isAgro = meterType.includes('कृषि');
  const addressee = isAgro
    ? `श्री ${esc(data.municipalityNameNp || 'इनरुवा नगरपालिका')}, नगर कार्यपालिकाको कार्यालय, इनरुवा, सुनसरी ।`
    : `श्री नेपाल विद्युत प्राधिकरण,<br/>वितरण केन्द्र, इनरुवा, सुनसरी ।`;

  const bodyHtml = `
    <p class="body-text">
      प्रस्तुत विषयमा ${addr} मा स्थायी बसोबास गर्ने ना.प्र.नं. ${valOrDots(data.citizenshipNo, '..............')} भएका ${valOrDots(data.fullNameNp, '......................')} ले यस वडा कार्यालयमा दिनुभएको माग निवेदन अनुसार निजको नाममा दर्ता रहेको${kitta} घर/जग्गामा ${esc(meterType)} जडान गर्नको लागि अत्यावश्यक भएको हुँदा नियमानुसार <strong>${esc(meterType)}</strong> उपलब्ध गराई जडान गरिदिनुहुन सिफारिस साथ अनुरोध छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: `${meterType} जडान सिफारिस सम्बन्धमा ।`,
    addresseeHtml: addressee,
    bodyHtml
  });
}

function renderSamePersonHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const addressee = data.addressedToNp
    ? esc(data.addressedToNp)
    : `श्री जिल्ला प्रशासन कार्यालय,<br/>इनरुवा, ${esc(data.officeDistrictNp || 'सुनसरी')} ।`;

  const bodyHtml = `
    <p class="body-text">
      प्रस्तुत विषयमा ${addr} मा स्थायी बसोबास गर्ने ${valOrDots(data.fullNameNp, '......................')} ले यस वडा कार्यालयमा दिनुभएको माग निवेदन अनुसार निजको ना.प्र.प.नं. ${valOrDots(data.citizenshipNo, '..............')} (जारी मिति ${valOrDots(data.issueDateBs, '............')}) भएको नेपाली नागरिकता प्रमाणपत्रमा नाम <strong>${valOrDots(data.fullNameNp, '..................')}</strong> उल्लेख भएको र निजको ${valOrDots(data.otherDocTypeNp, '....................')} मा नाम <strong>${valOrDots(data.otherDocNameNp, '..................')}</strong> उल्लेख भएको हुँदा दुवै फरक-फरक नाम गरेको व्यक्ति अलग-अलग नभई एउटै व्यक्ति भएको व्यहोरा सिफारिस साथ अनुरोध छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: 'दुई नाम गरेको एउटै व्यक्ति प्रमाणित सिफारिस सम्बन्धमा ।',
    addresseeHtml: addressee,
    bodyHtml
  });
}

function renderMarriageVerifyHtml(data) {
  const addr = buildNepaliAddressPhrase(data);
  const gf = data.grandfatherNameNp ? `${esc(data.grandfatherNameNp)} को ${data.genderNp === 'महिला' ? 'नातिनी' : 'नाति'}, ` : '';
  const parents = [data.fatherNameAddressNp, data.motherNameAddressNp].filter(Boolean).join(' तथा ');
  const rel = data.genderNp === 'महिला' ? 'छोरी' : 'छोरा';
  const spouseFather = data.spouseFatherNp ? `${esc(data.spouseFatherNp)} को ${data.genderNp === 'महिला' ? 'छोरा' : 'छोरी'} ` : '';

  const bodyHtml = `
    <p class="body-text">
      प्रस्तुत विषयमा ${addr} मा स्थायी बसोबास गरी बस्ने ना.प्र.नं. ${valOrDots(data.citizenshipNo, '..............')} भएका ${valOrDots(data.fullNameNp, '......................')} ले यस वडा कार्यालयमा दिनुभएको माग निवेदन अनुसार ${gf}${valOrDots(parents, '..................')} को ${rel} ${valOrDots(data.fullNameNp, '......................')} को ${spouseFather}<strong>${valOrDots(data.spouseNameNp || data.spouseNameAddressNp, '......................')}</strong> सँग मिति <strong>${valOrDots(data.marriageDateBs, '................')}</strong> गते सामाजिक परम्परा अनुसार वैवाहिक सम्बन्ध कायम भएको व्यहोरा प्रमाणित गरिन्छ ।
    </p>`;

  return renderWardLetterShell({
    data,
    subjectNp: 'विवाह प्रमाणित सिफारिस सम्बन्धमा ।',
    addresseeHtml: 'यो जो जससँग सम्बन्धित छ ।',
    bodyHtml
  });
}

function renderEnglishRelationshipHtml(data) {
  const titleCase = (str) => String(str || '').trim().replace(/\s+/g, ' ');
  const wardEn = String(data.wardNoEn || data.permWardEn || '2').trim();
  const formerWard = String(data.formerWardEn || '').trim();
  const distRaw = titleCase(data.permDistrictEn || 'Sunsari');
  const distEn = distRaw.toUpperCase() === distRaw
    ? distRaw.charAt(0).toUpperCase() + distRaw.slice(1).toLowerCase()
    : distRaw;
  const munRaw = titleCase(data.permMunicipalityEn || 'Inaruwa').replace(/\s+Municipality$/i, '');
  const munEn = munRaw.toUpperCase() === munRaw
    ? munRaw.charAt(0).toUpperCase() + munRaw.slice(1).toLowerCase()
    : munRaw;
  const provEn = data.provinceNameEn || 'Koshi Province, Nepal';
  const dateAd = data.applicationDateAd || new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const preprinted = Boolean(data.usePreprintedLetterhead);

  const rawTitle = (data.applicantTitle || '').trim();
  const titlePrefix = rawTitle || (data.genderEn === 'Female' ? 'Mrs.' : 'Mr.');
  const relWord = data.genderEn === 'Female' ? 'daughter' : 'son';
  const grandWord = data.genderEn === 'Female' ? 'granddaughter' : 'grandson';
  const cleanName = titleCase(data.fullNameEn || '').replace(/^(Mr\.?|Mrs\.?|Miss\.?|Ms\.?)\s+/i, '');
  const applicantDisplayName = `${titlePrefix} ${cleanName || '........................'}`;

  const addHonorific = (n, defaultPrefix) => {
    const t = titleCase(n);
    if (!t) return '';
    if (/^(Mr\.?|Mrs\.?|Miss\.?|Ms\.?|Late)\s+/i.test(t)) return t;
    return `${defaultPrefix} ${t}`;
  };

  const gfName = addHonorific(data.grandfatherNameEn, 'Mr.');
  const gfClause = gfName ? `${grandWord} of <strong>${esc(gfName)}</strong>, ` : '';
  const faName = addHonorific(data.fatherNameEn, 'Mr.');
  const moName = addHonorific(data.motherNameEn, 'Mrs.');
  const parentsHtml = [
    faName ? `<strong>${esc(faName)}</strong>` : '',
    moName ? `<strong>${esc(moName)}</strong>` : ''
  ].filter(Boolean).join(' and ');

  const nidPart = data.nidNo ? `, National Identity card no. ${esc(data.nidNo)}` : '';
  const passPart = data.passportNo ? `${nidPart ? ' / ' : ', '}Passport No. ${esc(data.passportNo)}` : '';

  const parentsClause = parentsHtml ? `${gfClause}${relWord} of ${parentsHtml}, ` : gfClause;
  const citClause = data.citizenshipNo ? `, holder of Nepali Citizenship certificate no. ${esc(data.citizenshipNo)}${nidPart}${passPart}` : `${nidPart}${passPart}`;

  const addressClause = (formerWard && formerWard !== wardEn)
    ? `permanent resident of <strong>${esc(munEn)} Municipality Ward No. ${esc(formerWard)}, ${esc(distEn)} District, 1 No Province, Nepal</strong>, and has been changed to <strong>${esc(munEn)} Municipality Ward No. ${esc(wardEn)}, ${esc(distEn)} District, ${esc(provEn)}</strong>`
    : `permanent resident of <strong>${esc(munEn)} Municipality Ward No. ${esc(wardEn)}, ${esc(distEn)} District, ${esc(provEn)}</strong>`;

  // Build rows from editable familyMembersEn (Name | Relation | DocNo) first, else structured familyMembers array
  const rows = [];
  const extraLines = String(data.familyMembersEn || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (extraLines.length > 0) {
    for (const line of extraLines) {
      const parts = line.includes('|')
        ? line.split('|').map((p) => p.trim())
        : line.split(/\s+[-–]\s+/).map((p) => p.trim());
      rows.push({
        name: parts[0] || line,
        rel: parts[1] || 'Family Member',
        cit: parts[2] || '-'
      });
    }
  } else if (Array.isArray(data.familyMembers) && data.familyMembers.length > 0) {
    for (const m of data.familyMembers) {
      if (!m || !m.name) continue;
      rows.push({
        name: String(m.name).trim(),
        rel: String(m.relation || 'Family Member').trim(),
        cit: String(m.docNo || '-').trim()
      });
    }
  }

  if (rows.length === 0) {
    rows.push({ name: applicantDisplayName, cit: data.citizenshipNo || '-', rel: 'Applicant' });
    if (faName) rows.push({ name: faName, cit: '-', rel: "Applicant's Father" });
    if (moName) rows.push({ name: moName, cit: '-', rel: "Applicant's Mother" });
  }

  const hasBirthCertNo = rows.some((r) => /^\d{10,16}$/.test(String(r.cit || '').trim()));
  const docColHeader = hasBirthCertNo ? 'Citizenship/Birth Certificate No.' : 'Citizenship Certificate No.';

  // Choose 3 or 4 columns for Photo Verification grid so everything fits cleanly on 1 single A4 page
  const photoCols = rows.length <= 3 ? rows.length || 1 : (rows.length === 6 ? 3 : 4);
  const compactMode = rows.length >= 5;
  const ultraCompact = rows.length >= 7;
  const chairName = addHonorific(data.wardChairNameEn || 'Bishwanath Thakur', 'Mr.');
  const chairTitle = (data.wardChairTitleEn || 'Ward Chairman').replace(/^Ward Chairperson$/i, 'Ward Chairman');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Relationship Verification - ${esc(cleanName || 'Certificate')}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm 15mm 8mm 15mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: #fff; color: #000;
      font-family: 'Calibri', 'Segoe UI', Arial, sans-serif;
      font-size: ${ultraCompact ? '9.6pt' : compactMode ? '10pt' : '10.8pt'};
      line-height: ${ultraCompact ? '1.3' : compactMode ? '1.36' : '1.48'};
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .page {
      width: 100%; max-width: 180mm; margin: 0 auto;
      display: flex; flex-direction: column;
      height: 277mm; max-height: 277mm; overflow: hidden;
    }
    /* Exact blank space at top for pre-printed Ward 2 letter pad paper (~48mm from paper edge to date) */
    .preprinted-spacer { height: 37mm; flex-shrink: 0; }
    .date-line {
      text-align: right; font-size: 10pt; font-weight: 500;
      padding-bottom: 3px; border-bottom: 1px solid #333;
      margin-bottom: ${ultraCompact ? '8px' : compactMode ? '10px' : '16px'};
      flex-shrink: 0;
    }
    .subject {
      text-align: center; font-weight: 700; font-size: ${ultraCompact ? '11.5pt' : '12.2pt'};
      text-decoration: underline; margin-bottom: 2px;
    }
    .to-whom {
      text-align: center; font-weight: 700; font-size: ${ultraCompact ? '11pt' : '11.6pt'};
      text-decoration: underline; margin-bottom: ${ultraCompact ? '7px' : compactMode ? '9px' : '14px'};
    }
    p.body-p { text-align: justify; margin: 0 0 ${ultraCompact ? '6px' : compactMode ? '8px' : '12px'}; }
    table.rel-table {
      width: 100%; border-collapse: collapse;
      margin: 2px 0 ${ultraCompact ? '5px' : compactMode ? '7px' : '10px'};
      font-size: ${ultraCompact ? '8.6pt' : compactMode ? '9.1pt' : '10pt'};
      line-height: 1.18;
    }
    table.rel-table th, table.rel-table td {
      border: 1px solid #000; padding: ${ultraCompact ? '2px 6px' : compactMode ? '2.5px 6px' : '4.5px 8px'}; text-align: left;
    }
    table.rel-table th { font-weight: 700; background: #fff; }
    .photo-heading {
      font-weight: 700; text-decoration: underline;
      font-size: ${ultraCompact ? '9.8pt' : '10.2pt'}; margin: 2px 0 ${ultraCompact ? '5px' : compactMode ? '7px' : '10px'};
    }
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(${photoCols}, 1fr);
      gap: ${ultraCompact ? '7px 8px' : compactMode ? '10px 10px' : '14px 14px'};
      margin-bottom: ${ultraCompact ? '6px' : compactMode ? '8px' : '14px'};
      justify-items: center;
    }
    .photo-item { text-align: center; width: 100%; }
    .photo-box {
      /* Exact physical PP photo box size from Ward 2 Word template — never shrink */
      width: 28.5mm;
      height: 33mm;
      border: 1px solid #000;
      margin: 0 auto 3px;
      background: #fff;
    }
    .photo-name { font-weight: 700; font-size: ${ultraCompact ? '8.4pt' : compactMode ? '8.8pt' : '9.5pt'}; line-height: 1.15; }
    .photo-rel { font-weight: 700; font-size: ${ultraCompact ? '8pt' : compactMode ? '8.4pt' : '9.1pt'}; line-height: 1.15; }
    .legal-note {
      text-align: justify; font-size: ${ultraCompact ? '8.8pt' : compactMode ? '9.2pt' : '9.8pt'};
      line-height: 1.28;
      margin-top: 2px; margin-bottom: ${ultraCompact ? '8px' : compactMode ? '12px' : '18px'};
    }
    .bottom-block { margin-top: auto; flex-shrink: 0; }
    .sig-wrap { display: flex; justify-content: flex-end; margin-bottom: 4px; }
    .sig-inner { text-align: center; min-width: 185px; line-height: 1.22; font-size: ${ultraCompact ? '9.4pt' : '10pt'}; }
    .sig-dots { letter-spacing: 1px; margin-bottom: 1px; font-weight: 700; }
    .sig-name { font-weight: 700; }
    .sig-title { font-weight: 700; }
    .footer-contact {
      text-align: center; font-size: 8.8pt; font-weight: 700; line-height: 1.28;
      padding-top: 2px;
    }
    .footer-contact .email { color: #1d4ed8; text-decoration: underline; }
    @media screen {
      body { background: #e5e7eb; padding: 18px 0; }
      .page {
        background: #fff; width: 210mm; max-width: 210mm; height: 297mm; max-height: 297mm;
        padding: 10mm 15mm 8mm 15mm; box-shadow: 0 8px 30px rgba(0,0,0,0.14);
      }
    }
  </style>
</head>
<body>
  <div class="page">
    <!-- Always leave blank space at top for pre-printed Ward 2 letter pad paper -->
    <div class="preprinted-spacer"></div>

    <div class="date-line">${esc(dateAd)}</div>

    <div class="subject">Subject : Relationship Verification.</div>
    <div class="to-whom">To Whom It May Concern</div>

    <p class="body-p">
      This is to certify that applicant <strong>${esc(applicantDisplayName)}</strong>${citClause}, ${parentsClause}${addressClause}, has the following relationship with the under mentioned.
    </p>

    <table class="rel-table">
      <thead>
        <tr>
          <th style="width: 38px;">S.N</th>
          <th>Name</th>
          <th>${esc(docColHeader)}</th>
          <th>Relationship with the Applicant</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r, i) => `
          <tr>
            <td>${i + 1}.</td>
            <td>${esc(r.name)}</td>
            <td>${esc(r.cit)}</td>
            <td>${esc(r.rel)}</td>
          </tr>`).join('')}
      </tbody>
    </table>

    <div class="photo-heading">Photo Verification</div>
    <div class="photo-grid">
      ${rows.map((r) => `
        <div class="photo-item">
          <div class="photo-box"></div>
          <div class="photo-name">${esc(r.name)}</div>
          <div class="photo-rel">(${esc(r.rel)})</div>
        </div>`).join('')}
    </div>

    <div class="legal-note">
      This letter is issued on the basis of the applicant's written self-declaration, official inquiry and investigation carried out at the local level, confirmation by competent witnesses, and in accordance with Section 12 of the Local Government Operation Act, 2074 B.S. (2017 A.D.).
    </div>

    <div class="bottom-block">
      <div class="sig-wrap">
        <div class="sig-inner">
          <div class="sig-dots">.................................</div>
          <div class="sig-name">${esc(chairName)}</div>
          <div class="sig-title">${esc(chairTitle)}</div>
          <div class="sig-title">${esc(wardEn)} no. Ward Office</div>
        </div>
      </div>
      <div class="footer-contact">
        <div>Email : <span class="email">twonumberwardoffice@gmail.com</span></div>
        <div>Phone No. : +977-9842238895, +977-9815348097</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function toNepaliDigits(num) {
  const map = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
  return String(num).replace(/\d/g, (d) => map[Number(d)]);
}

function renderNepaliRelationshipHtml(data) {
  const mun = data.permMunicipalityNp || data.municipalityNameNp || 'इनरुवा नगरपालिका';
  const ward = data.permWardNp || data.wardNoNp || '२';
  const dist = data.permDistrictNp || data.officeDistrictNp || 'सुनसरी';
  const prov = data.provinceNameNp || 'कोशी प्रदेश, नेपाल';
  const fy = data.fiscalYearNp || '२०८३/०८४';
  const dispatch = data.dispatchNoNp || '';
  const dateBs = data.applicationDateBs || '';
  const chairName = data.wardChairNameNp || 'विश्वनाथ ठाकुर';
  const chairTitle = data.wardChairTitleNp || 'वडा अध्यक्ष';
  const preprinted = Boolean(data.usePreprintedLetterhead);

  const addr = buildNepaliAddressPhrase(data);
  const relWord = data.genderNp === 'महिला' ? 'छोरी' : 'छोरा';
  const grandWord = data.genderNp === 'महिला' ? 'नातिनी' : 'नाति';
  const gfName = String(data.grandfatherNameNp || '').trim();
  const faName = String(data.fatherNameNp || data.fatherNameAddressNp || '').trim();
  const moName = String(data.motherNameNp || data.motherNameAddressNp || '').trim();

  const gfClause = gfName ? `${esc(gfName)} को ${grandWord}, ` : '';
  const parentsJoined = [faName, moName].filter(Boolean).join(' तथा ');
  const parentsClause = parentsJoined ? `${gfClause}<strong>${esc(parentsJoined)}</strong> को ${relWord} ` : gfClause;

  // Build rows from editable familyMembersNp or structured familyMembers array
  const rows = [];
  if (Array.isArray(data.familyMembers) && data.familyMembers.length > 0) {
    for (const m of data.familyMembers) {
      if (!m || !String(m.name || '').trim()) continue;
      rows.push({
        name: String(m.name).trim(),
        rel: String(m.relation || 'परिवार सदस्य').trim(),
        cit: String(m.docNo || '-').trim() || '-'
      });
    }
  } else {
    const extraLines = String(data.familyMembersNp || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of extraLines) {
      const parts = line.includes('|')
        ? line.split('|').map((p) => p.trim())
        : line.split(/\s+[-–]\s+/).map((p) => p.trim());
      rows.push({
        name: parts[0] || line,
        rel: parts[1] || 'परिवार सदस्य',
        cit: parts[2] || '-'
      });
    }
  }

  const applicantName = String(data.fullNameNp || rows[0]?.name || '').trim();
  const applicantCit = String(data.citizenshipNo || (rows[0]?.cit && rows[0].cit !== '-' ? rows[0].cit : '')).trim();
  if (rows.length === 0) {
    rows.push({ name: applicantName || '........................', cit: applicantCit || '-', rel: 'आवेदक' });
  }

  const citClause = applicantCit ? ` (ना.प्र.नं. ${esc(applicantCit)})` : '';
  const photoCols = rows.length <= 3 ? rows.length || 1 : (rows.length === 6 ? 3 : 4);
  const compactMode = rows.length >= 5;
  const ultraCompact = rows.length >= 7;

  return `<!DOCTYPE html>
<html lang="ne">
<head>
  <meta charset="UTF-8" />
  <title>नाता प्रमाणित प्रमाण-पत्र - ${esc(applicantName || 'प्रमाण-पत्र')}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm 15mm 8mm 15mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: #fff; color: #000;
      font-family: 'Nirmala UI', 'Noto Sans Devanagari', 'Mangal', 'Segoe UI', Arial, sans-serif;
      font-size: ${ultraCompact ? '9.5pt' : compactMode ? '10pt' : '10.8pt'};
      line-height: ${ultraCompact ? '1.32' : compactMode ? '1.4' : '1.52'};
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .page {
      width: 100%; max-width: 180mm; margin: 0 auto;
      display: flex; flex-direction: column;
      height: 277mm; max-height: 277mm; overflow: hidden;
    }
    .preprinted-spacer { height: 34mm; flex-shrink: 0; }
    .letterhead {
      text-align: center; border-bottom: 2px solid #000;
      padding-bottom: 6px; margin-bottom: 8px; line-height: 1.3; flex-shrink: 0;
    }
    .letterhead .mun { font-size: 15pt; font-weight: 800; }
    .letterhead .ward { font-size: 12.2pt; font-weight: 700; }
    .letterhead .place { font-size: 9.8pt; }
    .meta-row {
      display: flex; justify-content: space-between; align-items: flex-start;
      margin-bottom: ${ultraCompact ? '6px' : compactMode ? '8px' : '12px'};
      font-size: 9.8pt; line-height: 1.4; flex-shrink: 0;
    }
    .subject {
      text-align: center; font-weight: 700; font-size: ${ultraCompact ? '11pt' : '11.8pt'};
      text-decoration: underline; text-underline-offset: 3px; margin-bottom: 3px;
    }
    .addressee {
      text-align: center; font-weight: 700; font-size: ${ultraCompact ? '10.2pt' : '10.8pt'};
      margin-bottom: ${ultraCompact ? '6px' : compactMode ? '8px' : '12px'};
    }
    p.body-p { text-align: justify; margin: 0 0 ${ultraCompact ? '6px' : compactMode ? '8px' : '10px'}; }
    table.rel-table {
      width: 100%; border-collapse: collapse;
      margin: 2px 0 ${ultraCompact ? '5px' : compactMode ? '7px' : '10px'};
      font-size: ${ultraCompact ? '8.6pt' : compactMode ? '9.1pt' : '9.8pt'};
      line-height: 1.22;
    }
    table.rel-table th, table.rel-table td {
      border: 1px solid #000; padding: ${ultraCompact ? '2px 6px' : compactMode ? '2.5px 6px' : '4px 8px'}; text-align: left;
    }
    table.rel-table th { font-weight: 700; background: #fff; }
    .photo-heading {
      font-weight: 700; text-decoration: underline;
      font-size: ${ultraCompact ? '9.5pt' : '10pt'}; margin: 2px 0 ${ultraCompact ? '5px' : compactMode ? '7px' : '9px'};
    }
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(${photoCols}, 1fr);
      gap: ${ultraCompact ? '6px 8px' : compactMode ? '9px 10px' : '13px 14px'};
      margin-bottom: ${ultraCompact ? '5px' : compactMode ? '7px' : '12px'};
      justify-items: center;
    }
    .photo-item { text-align: center; width: 100%; }
    .photo-box {
      width: 28.5mm;
      height: 33mm;
      border: 1px solid #000;
      margin: 0 auto 3px;
      background: #fff;
    }
    .photo-name { font-weight: 700; font-size: ${ultraCompact ? '8.2pt' : compactMode ? '8.6pt' : '9.2pt'}; line-height: 1.18; }
    .photo-rel { font-weight: 700; font-size: ${ultraCompact ? '7.8pt' : compactMode ? '8.2pt' : '8.8pt'}; line-height: 1.18; }
    .legal-note {
      text-align: justify; font-size: ${ultraCompact ? '8.5pt' : compactMode ? '9pt' : '9.5pt'};
      line-height: 1.3;
      margin-top: 2px; margin-bottom: ${ultraCompact ? '6px' : compactMode ? '10px' : '14px'};
    }
    .bottom-block { margin-top: auto; flex-shrink: 0; }
    .sig-wrap { display: flex; justify-content: flex-end; margin-bottom: 4px; }
    .sig-inner { text-align: center; min-width: 185px; line-height: 1.28; font-size: ${ultraCompact ? '9.2pt' : '9.8pt'}; }
    .sig-dots { letter-spacing: 1px; margin-bottom: 1px; font-weight: 700; }
    .sig-name { font-weight: 700; }
    .sig-title { font-weight: 700; }
    .footer-contact {
      text-align: center; font-size: 8.5pt; font-weight: 700; line-height: 1.25;
      padding-top: 2px;
    }
    @media screen {
      body { background: #e5e7eb; padding: 18px 0; }
      .page {
        background: #fff; width: 210mm; max-width: 210mm; height: 297mm; max-height: 297mm;
        padding: 10mm 15mm 8mm 15mm; box-shadow: 0 8px 30px rgba(0,0,0,0.14);
      }
    }
  </style>
</head>
<body>
  <div class="page">
    ${preprinted ? '<div class="preprinted-spacer"></div>' : `
    <div class="letterhead">
      <div class="mun">${esc(mun)}</div>
      <div class="ward">${esc(ward)} नं. वडा कार्यालय</div>
      <div class="place">इनरुवा, ${esc(dist)} · ${esc(prov)}</div>
    </div>`}

    <div class="meta-row">
      <div>
        <div>प. सं. : ${valOrDots(fy, '............')}</div>
        <div>च. नं. : ${valOrDots(dispatch, '............')}</div>
      </div>
      <div>
        <div>मिति : ${valOrDots(dateBs, '................')}</div>
      </div>
    </div>

    <div class="subject">विषय : नाता प्रमाणित प्रमाण-पत्र ।</div>
    <div class="addressee">श्री जो जससँग सम्बन्धित छ ।</div>

    <p class="body-p">
      उपरोक्त सम्बन्धमा ${addr} मा स्थायी बसोबास गरी बस्ने ${parentsClause}आवेदक <strong>${esc(applicantName || '........................')}</strong>${citClause} ले यस वडा कार्यालयमा पेश गर्नुभएको निवेदन तथा संलग्न कागजातको आधारमा निजको देहाय बमोजिमका व्यक्तिहरूसँग देहाय अनुसारको नाता सम्बन्ध रहेको व्यहोरा प्रमाणित गरिन्छ ।
    </p>

    <table class="rel-table">
      <thead>
        <tr>
          <th style="width: 42px;">क्र.सं.</th>
          <th>नाम, थर</th>
          <th>नागरिकता / जन्म दर्ता नं.</th>
          <th>आवेदकसँगको नाता</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r, i) => `
          <tr>
            <td>${toNepaliDigits(i + 1)}.</td>
            <td>${esc(r.name)}</td>
            <td>${esc(r.cit)}</td>
            <td>${esc(r.rel)}</td>
          </tr>`).join('')}
      </tbody>
    </table>

    <div class="photo-heading">फोटो प्रमाणित :</div>
    <div class="photo-grid">
      ${rows.map((r) => `
        <div class="photo-item">
          <div class="photo-box"></div>
          <div class="photo-name">${esc(r.name)}</div>
          <div class="photo-rel">(${esc(r.rel)})</div>
        </div>`).join('')}
    </div>

    <div class="legal-note">
      यो प्रमाण-पत्र आवेदकको स्वघोषणा, संलग्न प्रमाण कागजात तथा स्थानीय सरकार सञ्चालन ऐन, २०७४ को दफा १२ बमोजिम जारी गरिएको हो ।
    </div>

    <div class="bottom-block">
      <div class="sig-wrap">
        <div class="sig-inner">
          <div class="sig-dots">.................................</div>
          <div class="sig-name">${esc(chairName)}</div>
          <div class="sig-title">${esc(chairTitle)}</div>
          <div class="sig-title">${esc(ward)} नं. वडा कार्यालय</div>
        </div>
      </div>
      <div class="footer-contact">
        <div>Email : twonumberwardoffice@gmail.com · Phone : +977-9842238895, +977-9815348097</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function renderCitizenshipCopyHtml(data = {}) {
  const pageMode = data._pageMode === 'front' || data._pageMode === 'back' ? data._pageMode : 'both';
  const showFront = pageMode === 'both' || pageMode === 'front';
  const showBack = pageMode === 'both' || pageMode === 'back';
  const npNum = (v) => toNepaliDigits(String(v || ''));
  const toAsciiDigits = (v) => String(v || '').replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));

  const officeNameNp = data.officeNameNp || 'जिल्ला प्रशासन कार्यालय';
  const officeDistrictNp = data.officeDistrictNp || data.issueDistrictNp || 'सुनसरी';
  const citizenshipNo = npNum(data.citizenshipNo || '');
  const issueDateBs = npNum(data.issueDateBs || '');
  const issueDistrictNp = data.issueDistrictNp || officeDistrictNp;
  const citizenshipTypeNp = data.citizenshipTypeNp || 'वंशज';
  const fullNameNp = data.fullNameNp || '';
  const fullNameEn = (data.fullNameEn || '').toUpperCase();
  const genderNp = data.genderNp || '';
  const genderEn = data.genderEn || '';
  const phone = npNum(data.phone || '');
  const birthDistrictNp = data.birthDistrictNp || '';
  const birthMunicipalityWardNp = npNum(data.birthMunicipalityWardNp || '');
  const birthPlaceEn = toAsciiDigits(data.birthPlaceEn || '').toUpperCase();
  const permDistrictNp = data.permDistrictNp || '';
  const permMunicipalityNp = data.permMunicipalityNp || '';
  const permWardNp = npNum(data.permWardNp || '');
  const permDistrictEn = toAsciiDigits(data.permDistrictEn || '').toUpperCase();
  const permMunicipalityEn = toAsciiDigits(data.permMunicipalityEn || '').toUpperCase();
  const permWardEn = toAsciiDigits(data.permWardEn || data.permWardNp || '');
  const dobBsYear = npNum(data.dobBsYear || '');
  const dobBsMonth = npNum(data.dobBsMonth || '');
  const dobBsDay = npNum(data.dobBsDay || '');
  const dobAdYear = toAsciiDigits(data.dobAdYear || '');
  const dobAdMonth = toAsciiDigits(data.dobAdMonth || '');
  const dobAdDay = toAsciiDigits(data.dobAdDay || '');
  const fatherNameAddressNp = npNum(data.fatherNameAddressNp || '');
  const fatherCitTypeNp = data.fatherCitTypeNp || '';
  const motherNameAddressNp = npNum(data.motherNameAddressNp || '');
  const motherCitTypeNp = data.motherCitTypeNp || '';
  const spouseNameAddressNp = npNum(data.spouseNameAddressNp || '');
  const spouseCitTypeNp = data.spouseCitTypeNp || '';
  const applicationDateBs = npNum(data.applicationDateBs || '');
  const wardChairNameNp = data.wardChairNameNp || 'विश्वनाथ ठाकुर';
  const wardChairTitleNp = data.wardChairTitleNp || 'वडा अध्यक्ष';
  const isFemale = /महिला|female|^f$/i.test(String(data.genderNp || data.genderEn || '').trim());
  const rawRel = String(data.relationLabelNp || '').trim();
  const relationLabelNp = isFemale
    ? (rawRel && rawRel !== 'छोरा' ? rawRel : (spouseNameAddressNp ? 'पत्नी' : 'छोरी'))
    : (rawRel && rawRel !== 'छोरी' && rawRel !== 'पत्नी' ? rawRel : 'छोरा');
  const ageYears = data.ageYears ? npNum(data.ageYears) : '...';
  const useSpouse = isFemale && Boolean(spouseNameAddressNp) && (relationLabelNp === 'पत्नी' || relationLabelNp === 'श्रीमती');
  const guardianName = useSpouse
    ? spouseNameAddressNp
    : (fatherNameAddressNp || motherNameAddressNp || '');
  const genderPossessive = isFemale ? 'की' : 'को';

  const dobBsCombined = [dobBsYear, dobBsMonth, dobBsDay].filter(Boolean).join('/');
  const permAddressLineNp = [
    permDistrictNp ? `जिल्ला: ${permDistrictNp}` : '',
    permMunicipalityNp,
    permWardNp ? `वडा नं. ${permWardNp}` : ''
  ].filter(Boolean).join(' ');

  return `<!DOCTYPE html>
<html lang="ne">
<head>
  <meta charset="UTF-8" />
  <title>नेपाली नागरिकताको प्रमाण-पत्रको प्रतिलिपी पाउँ - ${esc(fullNameNp || 'Application')}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm 14mm 10mm 15mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: #fff; color: #000;
      font-family: 'Nirmala UI', 'Noto Sans Devanagari', 'Mangal', 'Segoe UI', Arial, sans-serif;
      font-size: 10.2pt; line-height: 1.42;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .page {
      width: 100%; max-width: 181mm; margin: 0 auto;
      height: 277mm; max-height: 277mm; overflow: hidden;
    }
    .page-front.has-next { page-break-after: always; break-after: page; }
    .page-back.has-prev { page-break-before: always; break-before: page; }
    .header-left { line-height: 1.35; margin-bottom: 4px; }
    .header-left .district { text-decoration: underline; text-underline-offset: 2px; font-weight: 600; }
    .subject { text-align: center; font-weight: 700; font-size: 11.2pt; margin: 2px 0 5px; text-decoration: underline; text-underline-offset: 3px; }
    .salutation { margin-bottom: 2px; }
    .para { text-align: justify; margin: 0 0 4px; text-indent: 26px; }
    .details-list { margin: 3px 0 6px 16px; padding: 0; list-style: none; }
    .details-list li { margin-bottom: 2.5px; display: flex; align-items: baseline; gap: 6px; }
    .details-list .num { min-width: 22px; flex-shrink: 0; }
    .details-list .content { flex: 1; }
    .filled { font-weight: 600; color: #000; }
    .dots { letter-spacing: 0.5px; }
    .en { font-family: 'Segoe UI', Arial, sans-serif; font-size: 9.6pt; }
    .subline { display: block; margin-top: 1px; }
    .two-col-inline { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .declaration { text-align: justify; text-indent: 26px; margin: 5px 0 6px; }
    .sig-row { display: flex; justify-content: space-between; align-items: flex-start; margin: 4px 0 8px; gap: 16px; }
    .thumb-wrap { width: 52mm; flex-shrink: 0; }
    .thumb-title { text-align: center; font-weight: 700; font-size: 9.8pt; margin-bottom: 2px; }
    .thumb-table { width: 52mm; border-collapse: collapse; table-layout: fixed; }
    .thumb-table th, .thumb-table td { border: 1.2px solid #000; text-align: center; width: 26mm; }
    .thumb-table th { font-weight: 600; padding: 2px 4px; font-size: 9.6pt; }
    .thumb-table td { height: 27mm; }
    .applicant-sig { flex: 1; padding-left: 14px; padding-top: 8px; line-height: 1.7; }
    .applicant-sig .title { font-weight: 700; text-decoration: underline; text-underline-offset: 2px; }
    .sifaris-heading { text-align: center; font-weight: 700; font-size: 11pt; margin: 6px 0 5px; text-decoration: underline; text-underline-offset: 3px; }
    .sifaris-body { text-align: justify; margin: 0 0 4px; line-height: 1.48; }
    .bottom-grid { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 8px; gap: 12px; }
    .stamp-col { width: 32%; padding-top: 6px; line-height: 2.1; }
    .photo-box {
      width: 35mm;
      height: 43mm;
      flex-shrink: 0;
      border: 1.2px solid #000;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 6px 5px;
      font-size: 9.2pt;
      line-height: 1.4;
      background: #fff;
    }
    .chair-col { flex: 1; padding-left: 6px; padding-top: 6px; line-height: 1.8; }
    .office-use-head {
      text-align: center; font-weight: 700; font-size: 10.6pt;
      text-decoration: underline; text-underline-offset: 3px;
      margin: 0 0 6px;
    }
    .office-use-grid { display: flex; justify-content: space-between; gap: 14px; font-size: 9.4pt; line-height: 1.5; margin-bottom: 4px; }
    .office-use-col { flex: 1; }
    .u-bold { font-weight: 700; text-decoration: underline; text-underline-offset: 2px; }
    .back-two-col { display: flex; justify-content: space-between; gap: 14px; font-size: 9.4pt; line-height: 1.52; margin-bottom: 10px; }
    .back-col { flex: 1; }
    .sanakhat-head { text-align: center; font-weight: 700; font-size: 10.8pt; text-decoration: underline; text-underline-offset: 3px; margin: 8px 0 6px; }
    .sanakhat-para { text-align: justify; font-size: 9.5pt; line-height: 1.52; margin: 0 0 10px; }
    .sanakhat-sig-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin: 6px 0 10px; font-size: 9.4pt; }
    .sanakhat-left { width: 34%; line-height: 1.8; }
    .sanakhat-mid { width: 52mm; flex-shrink: 0; }
    .sanakhat-right { flex: 1; text-align: justify; line-height: 1.5; }
    .proof-grid { display: flex; gap: 36px; margin: 4px 0 10px 18px; font-size: 9.5pt; line-height: 1.65; }
    .final-sig-row { display: flex; justify-content: space-between; margin-top: 34px; text-align: center; font-size: 9.6pt; }
    .final-sig-item { width: 28%; border-top: 1px solid #000; padding-top: 4px; font-weight: 600; }
    @media screen {
      body { background: #e5e7eb; padding: 18px 0; }
      .page { background: #fff; width: 210mm; max-width: 210mm; height: 297mm; max-height: 297mm; padding: 9mm 14mm 9mm 15mm; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.14); margin-bottom: 18px; }
    }
  </style>
</head>
<body>
  ${showFront ? `<div class="page page-front${showBack ? ' has-next' : ''}">
    <div class="header-left">
      <div>श्रीमान् प्रमुख जिल्ला अधिकारी ज्यू,</div>
      <div>${esc(officeNameNp)}</div>
      <div class="district">${esc(officeDistrictNp)}</div>
    </div>

    <div class="subject">विषय:- नेपाली नागरिकताको प्रमाण-पत्रको प्रतिलिपी पाउँ ।</div>

    <div class="salutation">महोदय,</div>
    <p class="para">
      मैले मेजिष्ट्रेट अफिस ......................... अञ्चलाधीशको कार्यालय/ ................. गोश्वरा कार्यालय र यसै कार्यालयबाट देहायको विवरण भएको नेपाली नागरिकता प्रमाणपत्र लिएकोमा सो प्रमाणपत्रको सक्कल, झुत्रो भएको/हराएको/नयाँ ढाँचाको आवश्यक भएको हुँदा सोको प्रतिलिपी पाउनका लागि सो नागरिकता प्रमाणपत्रको सक्कल/नक्कल प्रति संलग्न राखि रु १३ (तेह्र) को टिकट टाँसी सिफारिस सहित यो निवेदन पेश गरेको छु ।
    </p>
    <p class="para">मैले नागरिकता प्रमाण-पत्र लिँदाको विवरण यस प्रकार छ ।</p>

    <ol class="details-list">
      <li><span class="num">१.</span><span class="content">ना.प्र.नं. ${valOrDots(citizenshipNo, '..................')} &nbsp; मिति: ${valOrDots(issueDateBs, '................')} &nbsp; ${valOrDots(issueDistrictNp, '............')} &nbsp; किसिम: ${valOrDots(citizenshipTypeNp, '............')}</span></li>
      <li><span class="num">२.</span><span class="content">नाम, थर: ${valOrDots(fullNameNp, '........................')} &nbsp; <span class="en">Full Name (In Block): ${valOrDots(fullNameEn, '....................................')}</span></span></li>
      <li><span class="num">३.</span><span class="content">लिङ्ग: ${valOrDots(genderNp, '..........')} &nbsp; <span class="en">Sex: ${valOrDots(genderEn, '..........')}</span> &nbsp; सम्पर्क नं.: ${valOrDots(phone, '..............................')}</span></li>
      <li><span class="num">४.</span><span class="content">जन्म स्थान: जिल्ला ${valOrDots(birthDistrictNp, '............')}, ${valOrDots(birthMunicipalityWardNp, '..................')} &nbsp; <span class="en">Place of Birth (in block): ${valOrDots(birthPlaceEn, '..............................')}</span></span></li>
      <li><span class="num">५.</span><span class="content">स्थायी बास स्थान: &nbsp; ${permAddressLineNp ? `<span class="filled">${esc(permAddressLineNp)}</span>` : 'जिल्ला: .................. न.पा./गा.पा. .................. वडा नं. ......'}</span></li>
      <li><span class="num">६.</span><span class="content en">Permanent Address:- District: ${valOrDots(permDistrictEn, '................')} &nbsp; Municipality: ${valOrDots(permMunicipalityEn, '....................')} &nbsp; WARD NO. ${valOrDots(permWardEn, '......')}</span></li>
      <li><span class="num">७.</span><span class="content">जन्म मिति: ${valOrDots(dobBsYear, '........')} साल ${valOrDots(dobBsMonth, '......')} महिना ${valOrDots(dobBsDay, '......')} गते<span class="subline en">Date of Birth (AD): ${valOrDots(dobAdYear, '............')} Year &nbsp; ${valOrDots(dobAdMonth, '................')} Month &nbsp; ${valOrDots(dobAdDay, '................')} Day</span></span></li>
      <li><span class="num">८.</span><span class="content two-col-inline"><span>बुवाको नाम, थर र वतन: ${valOrDots(fatherNameAddressNp, '..............................')}</span><span>नागरिकताको किसिम: ${valOrDots(fatherCitTypeNp, '................')}</span></span></li>
      <li><span class="num">९.</span><span class="content two-col-inline"><span>आमाको नाम, थर र वतन: ${valOrDots(motherNameAddressNp, '..............................')}</span><span>नागरिकताको किसिम: ${valOrDots(motherCitTypeNp, '................')}</span></span></li>
      <li><span class="num">१०.</span><span class="content two-col-inline"><span>पति/पत्नीको नाम, थर र वतन: ${valOrDots(spouseNameAddressNp, '..........................')}</span><span>नागरिकताको किसिम: ${valOrDots(spouseCitTypeNp, '................')}</span></span></li>
    </ol>

    <p class="declaration">
      माथि लेखिएको विवरण मैले जिल्ला प्रशासन कार्यालयबाट लिएको नं. : ${valOrDots(citizenshipNo, '..................')} को ना.प्र.प. को व्यहोरासँग दुरुस्त छ, फरक छैन । लेखिएको व्यहोरा झुठा ठहरेमा कानून बमोजिम सहुँला बुझाउँला ।
    </p>

    <div class="sig-row">
      <div class="thumb-wrap">
        <div class="thumb-title">औंठा छाप</div>
        <table class="thumb-table">
          <thead><tr><th>दायाँ</th><th>बायाँ</th></tr></thead>
          <tbody><tr><td></td><td></td></tr></tbody>
        </table>
      </div>
      <div class="applicant-sig">
        <div class="title">निवेदकको</div>
        <div>दस्तखत: ................................................</div>
        <div>नाम, थर: ${valOrDots(fullNameNp, '....................................')}</div>
        <div>मिति: ${valOrDots(applicationDateBs, '........................')}</div>
      </div>
    </div>

    <div class="sifaris-heading">प्रतिलिपी ना. प्र. प. को लागि सिफारिस</div>

    <p class="sifaris-body">
      जिल्ला ${valOrDots(birthDistrictNp, '............')}, ${valOrDots(birthMunicipalityWardNp, '..................')} मा मिति ${valOrDots(dobBsCombined, '................')} सालमा जन्म भई हालसम्म ${valOrDots(permMunicipalityNp, '......................')} वडा नं. ${valOrDots(permWardNp, '......')} मा स्थायी रुपमा बसोबास गरी आएका यसमा लेखिएको श्रीमान्/श्रीमती ${valOrDots(guardianName, '........................')} ${genderPossessive} ${esc(relationLabelNp)} वर्ष ${esc(ageYears)} ${genderPossessive} ${valOrDots(fullNameNp, '........................')} लाई म राम्ररी चिन्दछु । निजको माग बमोजिम उपयुक्त विवरण भएको नं. : ${valOrDots(citizenshipNo, '..................')} मिति: ${valOrDots(issueDateBs, '................')}, ${valOrDots(issueDistrictNp, '............')} को नागरिकता प्रमाणपत्रको सक्कल प्रति झुत्रो भएको/हराएको/नयाँ ढाँचाको आवश्यक भएको व्यहोरा साँचो हुँदा प्रतिलिपी बनाई दिएमा फरक नपर्ने व्यहोरा सिफारिस गर्दछु । उक्त विवरण झुठो ठहरे कानून बमोजिम सहुँला बुझाउँला ।
    </p>
    <div style="margin-bottom: 4px;">मिति: ${valOrDots(applicationDateBs, '........................')}</div>

    <div class="bottom-grid">
      <div class="stamp-col">
        <div>कार्यालयको नाम र छाप</div>
        <div>...................................</div>
      </div>
      <div class="photo-box">
        पासपोर्ट<br />साइजको दुवै<br />कान देखिने दुई<br />प्रति फोटो
      </div>
      <div class="chair-col">
        <div>सिफारिस गर्नेको दस्तखत: .............................</div>
        <div>नाम, थर: ${valOrDots(wardChairNameNp, '............................')}</div>
        <div>पद: ${valOrDots(wardChairTitleNp, '............................')}</div>
      </div>
    </div>
  </div>` : ''}

  ${showBack ? `<!-- PAGE 2: Back Page (कार्यालय प्रयोजन / संशोधन / सनाखत) -->
  <div class="page page-back${showFront ? ' has-prev' : ''}">
    <div class="office-use-head">कार्यालय प्रयोजनको लागि मात्र</div>
    <div class="office-use-grid">
      <div class="office-use-col">
        <div class="u-bold">हालको विवरण:</div>
        <div>१) ना.प्र.नं.: .......................... &nbsp; २) लिङ्ग: ................</div>
      </div>
      <div class="office-use-col">
        <div>३) नाम, थर: ...................................................</div>
        <div>४) जारी मिति: .................................................</div>
      </div>
    </div>
    <div class="back-two-col">
      <div class="back-col">
        <div>५) जन्म मिति: .........................................</div>
        <div>६) जन्म स्थान: ........................................</div>
        <div>७) स्थायी ठेगाना: ......................................</div>
        <div>८) बुवाको नाम, थर: ....................................</div>
        <div>९) आमाको नाम, थर: ...................................</div>
        <div>१०) पति/पत्नीको नाम, थर: ............................</div>
        <div>११) जारी गर्ने अधिकारी: ................................</div>
        <div>१२) दर्ता: ...............................................</div>
        <div>१३) पटक: ...............................................</div>
        <div class="u-bold" style="margin-top:8px;">संशोधनको लागि माग गरेको विवरण:</div>
        <div>१) नाम, थर: ...........................................</div>
      </div>
      <div class="back-col">
        <div class="en">Full Name (In Block): ...................................</div>
        <div>२) जन्म मिति: ........... साल ........... महिना ....... गते</div>
        <div class="en">Date of Birth (AD): ........... Year ...... Month ....... Day</div>
        <div>३) जन्म स्थान: ..........................................</div>
        <div class="en">Place of Birth (In Block): ..............................</div>
        <div>४) स्थायी ठेगाना: ........................................</div>
        <div class="en">Permanent Address: District..............................</div>
        <div class="en">Municipality ............................ Ward No. .........</div>
        <div>५) पति/पत्नीको नाम, थर: ................................</div>
        <div>६) बुवाको नाम, थर: ......................................</div>
        <div>७) आमाको नाम, थर: .....................................</div>
        <div>८) अन्य: ..................................................</div>
      </div>
    </div>

    <div class="sanakhat-head">सनाखत</div>
    <p class="sanakhat-para">
      निवेदक ................................................ मेरो आफ्नो .............................................. नाताका हुन् । निजले संशोधनका लागि माग गरेको उल्लेखित विवरण ठीक साँचो हो । पछिसम्म फरक पर्ने छैन । फरक परेमा प्रचलित कानून बमोजिम सहुँला बुझाउँला भनी कार्यालयमा उपस्थित भई सनाखत सही छाप गर्ने निवेदनको .....................................................
    </p>

    <div class="sanakhat-sig-grid">
      <div class="sanakhat-left">
        <div>नाम, थर: .....................................</div>
        <div>ना.प्र.नं.: ......................................</div>
        <div style="margin-top:6px;">दस्तखत: .....................................</div>
        <div style="margin-top:6px;">मिति: .........................................</div>
      </div>
      <div class="sanakhat-mid">
        <div class="thumb-title">औंठा छाप</div>
        <table class="thumb-table">
          <thead><tr><th>दायाँ</th><th>बायाँ</th></tr></thead>
          <tbody><tr><td></td><td></td></tr></tbody>
        </table>
      </div>
      <div class="sanakhat-right">
        <div>संशोधनको लागि माग भएको उल्लेखित विवरण ठीक साँचो हो । फरक परेमा कानून बमोजिम सहुँला बुझाउँला भनी सही छाप गर्ने निवेदक</div>
        <div style="margin-top:12px;">दस्तखत: ..............................</div>
      </div>
    </div>

    <div style="font-weight:600;">पेश भएको प्रमाण:</div>
    <div class="proof-grid">
      <div>
        <div>१) ........................................</div>
        <div>२) ........................................</div>
        <div>३) ........................................</div>
      </div>
      <div>
        <div>४) ........................................</div>
        <div>५) ........................................</div>
      </div>
    </div>

    <div style="margin-top:6px;">श्रीमान्</div>
    <p class="sanakhat-para" style="text-indent:28px; margin-top:6px;">
      निवेदकले संलग्न गरेको उल्लेखित प्रमाणहरूको आधारमा नागरिकता ऐन २०६३ को दफा १७ बमोजिम ............................................................................... संशोधित प्रतिलिपी दिन मनासिव देखि निर्णयार्थ पेश गरेको छु ।
    </p>

    <div class="final-sig-row">
      <div class="final-sig-item">सनाखत गराउने</div>
      <div class="final-sig-item">पेश गर्ने</div>
      <div class="final-sig-item">सदर गर्ने</div>
    </div>
  </div>` : ''}
</body>
</html>`;
}

function renderBirthSummaryHtml(data = {}) {
  return `<!DOCTYPE html>
<html lang="ne"><head><meta charset="UTF-8" /><title>DONIDCR Birth Registration Summary</title>
<style>
  body { font-family: 'Nirmala UI', 'Segoe UI', sans-serif; background: #f1f5f9; padding: 24px; color: #0f172a; }
  .sheet { max-width: 760px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 24px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); }
  h2 { color: #1e3a8a; border-bottom: 2px solid #2563eb; padding-bottom: 8px; margin-bottom: 16px; }
  h3 { color: #334155; margin: 16px 0 8px; font-size: 1rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.94rem; }
  td { border: 1px solid #cbd5e1; padding: 7px 10px; }
  td:first-child { font-weight: 700; width: 38%; background: #f8fafc; }
  .note { background: #eff6ff; border: 1px solid #bfdbfe; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; color: #1e3a8a; font-size: 0.9rem; }
</style></head>
<body><div class="sheet">
  <h2>👶 जन्म दर्ता (DONIDCR Auto-Fill Data Summary)</h2>
  <div class="note">Click <strong>⚡ Auto-Fill in DONIDCR</strong> in the dashboard to automatically fill all compulsory fields below into <strong>online.donidcr.gov.np</strong>.</div>
  <h3>१. बच्चाको विवरण (Child Details)</h3>
  <table>
    <tr><td>नाम (नेपालीमा)</td><td>${esc([data.firstNameLoc, data.middleNameLoc, data.lastNameLoc].filter(Boolean).join(' '))}</td></tr>
    <tr><td>Name (English)</td><td>${esc([data.firstNameEng, data.middleNameEng, data.lastNameEng].filter(Boolean).join(' '))}</td></tr>
    <tr><td>जन्म मिति (वि.सं.)</td><td>${esc([data.birthYearLoc, data.birthMonthLoc, data.birthDayLoc].filter(Boolean).join('-'))}</td></tr>
    <tr><td>लिङ्ग / जात / जन्म प्रकार</td><td>${esc(data.genderNp)} / ${esc(data.casteNp)} / ${esc(data.birthTypeNp || 'एकल')}</td></tr>
    <tr><td>जन्मस्थान / प्रक्रिया / मद्दतदाता</td><td>${esc(data.birthSiteNp)} ${data.hospitalNameLoc ? `(${esc(data.hospitalNameLoc)})` : ''} · ${esc(data.birthProcessNp)} · ${esc(data.birthHelperNp)}</td></tr>
  </table>
  <h3>२. बाजेको विवरण (Grandfather)</h3>
  <table>
    <tr><td>नाम (नेपाली / English)</td><td>${esc([data.gfatherFnameLoc, data.gfatherMnameLoc, data.gfatherLnameLoc].filter(Boolean).join(' '))} / ${esc([data.gfatherFnameEng, data.gfatherMnameEng, data.gfatherLnameEng].filter(Boolean).join(' '))}</td></tr>
  </table>
  <h3>३. बाबुको विवरण (Father)</h3>
  <table>
    <tr><td>नाम (नेपाली / English)</td><td>${esc([data.fatherFnameLoc, data.fatherMnameLoc, data.fatherLnameLoc].filter(Boolean).join(' '))} / ${esc([data.fatherFnameEng, data.fatherMnameEng, data.fatherLnameEng].filter(Boolean).join(' '))}</td></tr>
    <tr><td>जन्म मिति (वि.सं.)</td><td>${esc([data.fatherDobYearLoc, data.fatherDobMonthLoc, data.fatherDobDayLoc].filter(Boolean).join('-'))}</td></tr>
    <tr><td>ना.प्र.नं. / जारी मिति / जिल्ला</td><td>${esc(data.fatherCtzNo)} · ${esc([data.fatherCtzIssueYearLoc, data.fatherCtzIssueMonthLoc, data.fatherCtzIssueDayLoc].filter(Boolean).join('-'))} · ${esc(data.fatherCtzIssueDistrictNp)}</td></tr>
    <tr><td>शिक्षा / धर्म / जात</td><td>${esc(data.fatherEducationNp)} / ${esc(data.fatherReligionNp)} / ${esc(data.fatherCasteNp)}</td></tr>
  </table>
  <h3>४. आमाको विवरण (Mother)</h3>
  <table>
    <tr><td>नाम (नेपाली / English)</td><td>${esc([data.motherFnameLoc, data.motherMnameLoc, data.motherLnameLoc].filter(Boolean).join(' '))} / ${esc([data.motherFnameEng, data.motherMnameEng, data.motherLnameEng].filter(Boolean).join(' '))}</td></tr>
    <tr><td>जन्म मिति (वि.सं.)</td><td>${esc([data.motherDobYearLoc, data.motherDobMonthLoc, data.motherDobDayLoc].filter(Boolean).join('-'))}</td></tr>
    <tr><td>ना.प्र.नं. / जारी मिति / जिल्ला</td><td>${esc(data.motherCtzNo)} · ${esc([data.motherCtzIssueYearLoc, data.motherCtzIssueMonthLoc, data.motherCtzIssueDayLoc].filter(Boolean).join('-'))} · ${esc(data.motherCtzIssueDistrictNp)}</td></tr>
    <tr><td>शिक्षा / धर्म / जात</td><td>${esc(data.motherEducationNp)} / ${esc(data.motherReligionNp)} / ${esc(data.motherCasteNp)}</td></tr>
  </table>
  <h3>५. सूचक र विवाह दर्ता (Informant &amp; Parents' Marriage)</h3>
  <table>
    <tr><td>सूचक / सम्पर्क नं.</td><td>${esc(data.informantRole || 'बाबु')} · ${esc(data.phone)}</td></tr>
    ${(data.marriageRegNo || data.marriageYearLoc) ? `<tr><td>बाबु-आमाको विवाह दर्ता नं. / मिति</td><td>${esc(data.marriageRegNo || '—')} · ${esc([data.marriageYearLoc, data.marriageMonthLoc, data.marriageDayLoc].filter(Boolean).join('-') || '—')}</td></tr>` : ''}
  </table>
</div></body></html>`;
}

function imageFileToDataUri(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return '';
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return '';
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
  try {
    return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
  } catch {
    return '';
  }
}

function renderPhotocopyHtml(data = {}) {
  const rawPaths = [
    ...(Array.isArray(data.photocopyPaths) ? data.photocopyPaths : []),
    data.frontImagePath,
    data.backImagePath
  ].filter(Boolean);
  const seen = new Set();
  const images = [];
  for (const p of rawPaths) {
    if (seen.has(p)) continue;
    seen.add(p);
    const uri = imageFileToDataUri(p);
    if (uri) images.push(uri);
  }

  const mode = String(data.layoutMode || 'auto').toLowerCase();
  const isIdCard = mode === 'id_card' || mode.includes('id card');
  const isTwoPerPage = isIdCard || mode === 'two_per_page' || (mode === 'auto' && images.length === 2);
  const perPage = isTwoPerPage ? 2 : 1;
  const bw = data.bwMode !== false;
  const filterCss = bw ? 'grayscale(100%) contrast(1.14)' : 'contrast(1.06)';

  const pages = [];
  for (let i = 0; i < images.length; i += perPage) {
    pages.push(images.slice(i, i + perPage));
  }

  const imgCss = isIdCard
    ? 'max-width: 112mm; max-height: 85mm; width: auto; height: auto; object-fit: contain;'
    : perPage === 2
      ? 'max-width: 186mm; max-height: 132mm; width: auto; height: auto; object-fit: contain;'
      : 'max-width: 190mm; max-height: 277mm; width: auto; height: auto; object-fit: contain;';

  return `<!DOCTYPE html>
<html lang="ne">
<head>
  <meta charset="UTF-8" />
  <title>Photocopy Print (${images.length} photo${images.length === 1 ? '' : 's'})</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: #fff;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .sheet {
      width: 190mm;
      height: 277mm;
      max-height: 277mm;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: ${isIdCard ? 'flex-start' : 'center'};
      gap: ${isIdCard ? '14mm' : '8mm'};
      padding-top: ${isIdCard ? '18mm' : '0'};
      overflow: hidden;
    }
    .sheet.has-next { page-break-after: always; break-after: page; }
    .photo-item {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
    }
    .photo-item img {
      ${imgCss}
      filter: ${filterCss};
      display: block;
    }
    .empty {
      font-family: 'Nirmala UI', 'Segoe UI', sans-serif;
      color: #64748b;
      font-size: 13pt;
      text-align: center;
    }
    @media screen {
      body { background: #e5e7eb; padding: 18px 0; }
      .sheet {
        background: #fff;
        width: 210mm;
        height: 297mm;
        max-height: 297mm;
        padding: 10mm;
        padding-top: ${isIdCard ? '28mm' : '10mm'};
        box-shadow: 0 8px 30px rgba(0,0,0,0.14);
        margin-bottom: 18px;
      }
    }
  </style>
</head>
<body>
  ${pages.length > 0
    ? pages.map((group, idx) => `
      <div class="sheet${idx < pages.length - 1 ? ' has-next' : ''}">
        ${group.map((uri) => `<div class="photo-item"><img src="${uri}" alt="Photocopy" /></div>`).join('')}
      </div>`).join('')
    : '<div class="sheet"><div class="empty">फोटोकपीको लागि फोटो अपलोड गरिएको छैन (No photo uploaded)</div></div>'}
</body>
</html>`;
}

function renderCitizenshipFormHtml(data = {}) {
  switch (data.serviceType) {
    case 'photocopy':
      return renderPhotocopyHtml(data);
    case 'birth_registration':
      return renderBirthSummaryHtml(data);
    case 'unmarried':
      return renderUnmarriedHtml(data);
    case 'permanent_residence':
      return renderPermanentResidenceHtml(data);
    case 'economic_hardship':
      return renderEconomicHardshipHtml(data);
    case 'electricity_meter':
      return renderElectricityMeterHtml(data);
    case 'same_person':
      return renderSamePersonHtml(data);
    case 'marriage_verify':
      return renderMarriageVerifyHtml(data);
    case 'english_relationship':
      return renderEnglishRelationshipHtml(data);
    case 'nepali_relationship':
      return renderNepaliRelationshipHtml(data);
    case 'citizenship_copy':
    default:
      return renderCitizenshipCopyHtml(data);
  }
}

module.exports = {
  renderCitizenshipFormHtml
};
