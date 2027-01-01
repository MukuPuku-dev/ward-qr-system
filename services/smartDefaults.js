// Smart demographic defaults, BS->AD date conversion, and DONIDCR code mappers
// Ported from versp-vital-automation for the Office QR System.

const SURNAME_RULES = [
  {
    match: /(?:ansari|khan|ali|miya|miyan|khatun|parween|parveen|sheikh|siddiqui|alam|hussain|mansuri|rain|nadaf|अन्सारी|खान|अली|मियाँ|खातुन|प्रविण)/i,
    casteCd: '7',
    casteNp: 'मुस्लिम',
    religionCd: '3',
    religionNp: 'ईस्लाम',
    motherTongueCd: '7'
  },
  {
    match: /(?:chaudhary|tharu|gachhadar|dangaura|kathariya|चौधरी|थारु|थारू|गच्छदार)/i,
    casteCd: '4',
    casteNp: 'थारू',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '6'
  },
  {
    match: /(?:shrestha|maharjan|shakya|pradhan|tuladhar|manandhar|bajracharya|tamrakar|amatya|joshi|श्रेष्ठ|महर्जन|शाक्य|प्रधान)/i,
    casteCd: '6',
    casteNp: 'नेवार',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '1'
  },
  {
    match: /(?:tamang|lama|ghising|moktan|bomjan|yonjan|तामाङ|लामा|घिसिङ|मोक्तान)/i,
    casteCd: '5',
    casteNp: 'तामाङ्',
    religionCd: '2',
    religionNp: 'बौद्ध',
    motherTongueCd: '1'
  },
  {
    match: /(?:magar|thapa magar|rana magar|pun|gharti|ale|मगर|पुन|घर्ती)/i,
    casteCd: '3',
    casteNp: 'मगर',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '1'
  },
  {
    match: /(?:rai|limbu|subba|yakha|sunuwar|राई|लिम्बु|सुब्बा)/i,
    casteCd: '0',
    casteNp: 'राई',
    religionCd: '4',
    religionNp: 'किराँत',
    motherTongueCd: '1'
  },
  {
    match: /(?:mehta|koiri|kushwaha|मेहता|कोइरी|कुशवाहा)/i,
    casteCd: '0',
    casteNp: 'कोइरी/कुशवाहा',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '3'
  },
  {
    match: /(?:yadav|mandal|sah|saha|pandit|jha|mishra|thakur|mahato|singh|यादव|मण्डल|साह|पण्डित|झा|मिश्र|ठाकुर|महतो)/i,
    casteCd: '0',
    casteNp: 'यादव',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '3'
  },
  {
    match: /(?:pokharel|adhikari|khatiwada|karki|bhattarai|sharma|kafle|dahal|ghimire|neupane|regmi|poudel|paudel|thapa|basnet|khadka|bista|kc|k\.c\.|पोखरेल|अधिकारी|खतिवडा|कार्की|भट्टराई|शर्मा|काफ्ले|दाहाल|घिमिरे|न्यौपाने|थापा|बस्नेत|खड्का)/i,
    casteCd: '1',
    casteNp: 'ब्राह्मण (पहाडी )',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '1'
  }
];

function nepaliToAsciiDigits(str) {
  const map = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  return String(str || '').replace(/[०-९]/g, (ch) => map[ch] || ch);
}

function inferDemographics(lastName = '', role = 'adult') {
  const clean = String(lastName || '').trim();
  const matched = SURNAME_RULES.find((r) => r.match.test(clean));

  const base = matched || {
    casteCd: '0',
    casteNp: 'कोइरी/कुशवाहा',
    religionCd: '1',
    religionNp: 'हिन्दू',
    motherTongueCd: '1'
  };

  const isFemaleAdult = role === 'mother' || role === 'wife';
  return {
    casteCd: base.casteCd,
    casteNp: base.casteNp,
    religionCd: base.religionCd,
    religionNp: base.religionNp,
    motherTongueCd: base.motherTongueCd,
    educationCd: isFemaleAdult ? '10' : '12', // एस.एल.सी / प्रमाणपत्र
    educationNp: 'साक्षर',
    occupationCd: isFemaleAdult ? '11' : '5' // गृहणी / कृषी
  };
}

function withDemographicDefaults(person = {}, fallbackLastName = '', role = 'adult') {
  const last = person.lastNameEng || person.lastNameLoc || person.nameDisplay || fallbackLastName || '';
  const d = inferDemographics(last, role);
  return {
    ...person,
    casteCd: person.casteCd || d.casteCd,
    casteNp: person.casteNp || d.casteNp,
    religionCd: person.religionCd || d.religionCd,
    religionNp: person.religionNp || d.religionNp,
    motherTongueCd: person.motherTongueCd || d.motherTongueCd,
    educationCd: person.educationCd || d.educationCd,
    occupationCd: person.occupationCd || d.occupationCd
  };
}

// Exact Bikram Sambat (BS) month lengths for years 2000 to 2099
// Anchored at 2000-01-01 BS === 1943-04-14 AD (standard Nepal Panchanga table)
const BS_MONTH_DAYS = {
  2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2062: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
  2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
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
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2091: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2092: [30, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2093: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2094: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2095: [31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30],
  2096: [30, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2097: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2098: [31, 31, 32, 31, 31, 31, 29, 30, 29, 30, 29, 31],
  2099: [31, 31, 32, 31, 31, 31, 30, 29, 29, 30, 30, 30]
};

// Convert BS (Bikram Sambat) date to exact companion AD date
// Required by DONIDCR Direct POST & Auto-Fill (every *Loc BS date needs its exact companion AD date)
function bsToAd(y, m, d) {
  const by = Number(nepaliToAsciiDigits(y));
  const bm = Number(nepaliToAsciiDigits(m));
  const bd = Number(nepaliToAsciiDigits(d));
  if (!by || !bm || !bd || bm < 1 || bm > 12 || bd < 1 || bd > 32) {
    return { year: '', month: '', day: '' };
  }
  if (BS_MONTH_DAYS[by]) {
    let totalDays = 0;
    for (let yr = 2000; yr < by; yr++) {
      const months = BS_MONTH_DAYS[yr];
      for (let i = 0; i < 12; i++) totalDays += months[i];
    }
    const curMonths = BS_MONTH_DAYS[by];
    for (let i = 0; i < bm - 1; i++) totalDays += curMonths[i];
    totalDays += (bd - 1);
    const baseAd = Date.UTC(1943, 3, 14); // 2000-01-01 BS === 1943-04-14 AD
    const target = new Date(baseAd + totalDays * 86400000);
    return {
      year: String(target.getUTCFullYear()),
      month: String(target.getUTCMonth() + 1).padStart(2, '0'),
      day: String(target.getUTCDate()).padStart(2, '0')
    };
  }
  // Fallback for dates outside 2000-2099 BS
  const anchorAd = Date.UTC(2026, 11, 9);
  const bsDays = (by - 2083) * 365.2425 + (bm - 8) * 30.436875 + (bd - 23);
  const target = new Date(anchorAd + Math.round(bsDays) * 86400000);
  return {
    year: String(target.getUTCFullYear()),
    month: String(target.getUTCMonth() + 1).padStart(2, '0'),
    day: String(target.getUTCDate()).padStart(2, '0')
  };
}

// Convert AD date string (YYYY-MM-DD or YYYY/MM/DD) to exact BS date string (YYYY/MM/DD)
function adToBs(adDateStr) {
  const raw = nepaliToAsciiDigits(String(adDateStr || '').trim());
  const m = raw.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  // If already a BS year (2050-2099), normalize to YYYY/MM/DD
  if (y >= 2050 && y <= 2099) {
    return `${y}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
  }
  const targetUtc = Date.UTC(y, mo - 1, d);
  const baseAd = Date.UTC(1943, 3, 14); // 2000-01-01 BS === 1943-04-14 AD
  let remaining = Math.round((targetUtc - baseAd) / 86400000);
  if (remaining < 0) return '';
  for (let yr = 2000; yr <= 2099; yr++) {
    const months = BS_MONTH_DAYS[yr];
    for (let idx = 0; idx < 12; idx++) {
      if (remaining < months[idx]) {
        return `${yr}/${String(idx + 1).padStart(2, '0')}/${String(remaining + 1).padStart(2, '0')}`;
      }
      remaining -= months[idx];
    }
  }
  return '';
}

function todayBsApprox() {
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const baseAd = Date.UTC(1943, 3, 14);
  let remaining = Math.round((todayUtc - baseAd) / 86400000);
  if (remaining >= 0) {
    for (let yr = 2000; yr <= 2099; yr++) {
      const months = BS_MONTH_DAYS[yr];
      for (let mo = 0; mo < 12; mo++) {
        if (remaining < months[mo]) {
          return {
            year: String(yr),
            month: String(mo + 1).padStart(2, '0'),
            day: String(remaining + 1).padStart(2, '0')
          };
        }
        remaining -= months[mo];
      }
    }
  }
  // Fallback
  const anchorAd = Date.UTC(2026, 11, 9);
  const diffDays = Math.round((todayUtc - anchorAd) / 86400000);
  let day = 23 + diffDays;
  let month = 8;
  let year = 2083;
  while (day > 30) { day -= 30; month += 1; if (month > 12) { month = 1; year += 1; } }
  while (day < 1) { day += 30; month -= 1; if (month < 1) { month = 12; year -= 1; } }
  return {
    year: String(year),
    month: String(month).padStart(2, '0'),
    day: String(day).padStart(2, '0')
  };
}

// Compute Nepali Fiscal Year (e.g. "2074/75") from BS year & month
// Shrawan (04) starts the new fiscal year; Baisakh-Ashad (01-03) belongs to previous year's FY
function computeFiscalYearFromBs(year, month) {
  const y = Number(nepaliToAsciiDigits(year));
  const m = Number(nepaliToAsciiDigits(month));
  if (!y || y < 2000) return '';
  const startYear = m && m <= 3 ? y - 1 : y;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}/${endShort}`;
}

// Common Nepal District Name -> DONIDCR / CIMS District Code map
const DISTRICT_CODE_MAP = {
  'ताप्लेजुङ': '1', 'taplejung': '1',
  'पाँचथर': '2', 'panchthar': '2',
  'इलाम': '3', 'ilam': '3',
  'झापा': '4', 'jhapa': '4',
  'संखुवासभा': '5', 'sankhuwasabha': '5',
  'तेह्रथुम': '6', 'terhathum': '6',
  'भोजपुर': '7', 'bhojpur': '7',
  'धनकुटा': '8', 'dhankuta': '8',
  'मोरङ': '9', 'मोरङ्ग': '9', 'morang': '9',
  'सुनसरी': '10', 'sunsari': '10',
  'सोलुखुम्बु': '11', 'solukhumbu': '11',
  'खोटाङ': '12', 'khotang': '12',
  'ओखलढुंगा': '13', 'okhaldhunga': '13',
  'उदयपुर': '14', 'udayapur': '14',
  'सप्तरी': '15', 'saptari': '15',
  'सिराहा': '16', 'सिरहा': '16', 'siraha': '16',
  'धनुषा': '17', 'dhanusha': '17',
  'महोत्तरी': '18', 'mahottari': '18',
  'सर्लाही': '19', 'sarlahi': '19',
  'सिन्धुली': '20', 'sindhuli': '20',
  'रामेछाप': '21', 'ramechhap': '21',
  'दोलखा': '22', 'dolakha': '22',
  'सिन्धुपाल्चोक': '23', 'sindhupalchok': '23',
  'काभ्रेपलाञ्चोक': '24', 'kavrepalanchok': '24', 'kavre': '24',
  'ललितपुर': '25', 'lalitpur': '25',
  'भक्तपुर': '26', 'bhaktapur': '26',
  'काठमाडौं': '27', 'काठमाडौँ': '27', 'kathmandu': '27',
  'नुवाकोट': '28', 'nuwakot': '28',
  'रसुवा': '29', 'rasuwa': '29',
  'धादिङ': '30', 'dhading': '30',
  'मकवानपुर': '31', 'makwanpur': '31',
  'रौतहट': '32', 'rautahat': '32',
  'बारा': '33', 'bara': '33',
  'पर्सा': '34', 'parsa': '34',
  'चितवन': '35', 'chitwan': '35',
  'गोरखा': '36', 'gorkha': '36',
  'लमजुङ': '37', 'लमजुङ्ग': '37', 'lamjung': '37',
  'तनहुँ': '38', 'तनहु': '38', 'tanahun': '38', 'tanahu': '38',
  'स्याङ्जा': '39', 'स्याङजा': '39', 'syangja': '39',
  'कास्की': '40', 'kaski': '40',
  'मनाङ': '41', 'manang': '41',
  'मुस्ताङ': '42', 'mustang': '42',
  'म्याग्दी': '43', 'myagdi': '43',
  'पर्वत': '44', 'parbat': '44',
  'बागलुङ': '45', 'बाग्लुङ': '45', 'baglung': '45',
  'गुल्मी': '46', 'gulmi': '46',
  'पाल्पा': '47', 'palpa': '47',
  'नवलपरासी (बर्दघाट सुस्ता पश्चिम)': '48', 'नवलपरासी (ब.सु.पश्चिम)': '48', 'नवलपरासी पश्चिम': '48', 'परासी': '48', 'nawalparasi west': '48', 'parasi': '48',
  'रुपन्देही': '49', 'रूपन्देही': '49', 'rupandehi': '49',
  'कपिलवस्तु': '50', 'kapilvastu': '50', 'kapilbastu': '50',
  'अर्घाखाँची': '51', 'अर्घाखांची': '51', 'arghakhanchi': '51',
  'प्यूठान': '52', 'प्युठान': '52', 'pyuthan': '52',
  'रोल्पा': '53', 'rolpa': '53',
  'रुकुम (पश्चिम भाग)': '54', 'रुकुम पश्चिम': '54', 'पश्चिम रुकुम': '54', 'rukum west': '54',
  'सल्यान': '55', 'salyan': '55',
  'दाङ': '56', 'दाङ्ग': '56', 'dang': '56',
  'बाँके': '57', 'बांके': '57', 'banke': '57',
  'बर्दिया': '58', 'bardiya': '58', 'bardia': '58',
  'सुर्खेत': '59', 'surkhet': '59',
  'दैलेख': '60', 'dailekh': '60',
  'जाजरकोट': '61', 'jajarkot': '61',
  'डोल्पा': '62', 'dolpa': '62',
  'जुम्ला': '63', 'jumla': '63',
  'कालिकोट': '64', 'kalikot': '64',
  'मुगु': '65', 'mugu': '65',
  'हुम्ला': '66', 'humla': '66',
  'बाजुरा': '67', 'bajura': '67',
  'बझाङ': '68', 'bajhang': '68',
  'अछाम': '69', 'achham': '69',
  'डोटी': '70', 'doti': '70',
  'कैलाली': '71', 'kailali': '71',
  'कञ्चनपुर': '72', 'कन्चनपुर': '72', 'kanchanpur': '72',
  'डडेल्धुरा': '73', 'dadeldhura': '73',
  'बैतडी': '74', 'baitadi': '74',
  'दार्चुला': '75', 'darchula': '75',
  'रुकुम (पूर्वी भाग)': '76', 'रुकुम पूर्व': '76', 'पूर्वी रुकुम': '76', 'rukum east': '76',
  'नवलपरासी (बर्दघाट सुस्ता पूर्व)': '77', 'नवलपरासी (ब.सु.पूर्व)': '77', 'नवलपरासी पूर्व': '77', 'नवलपुर': '77', 'nawalparasi east': '77', 'nawalpur': '77'
};

function districtNameToCode(nameOrCode, fallback = '10') {
  const clean = nepaliToAsciiDigits(String(nameOrCode || '').trim());
  if (!clean) return fallback;
  if (/^\d{1,2}$/.test(clean)) return clean;
  const lower = clean.toLowerCase();
  if (DISTRICT_CODE_MAP[clean]) return DISTRICT_CODE_MAP[clean];
  if (DISTRICT_CODE_MAP[lower]) return DISTRICT_CODE_MAP[lower];

  // Handle split districts (Nawalparasi East=77 / West=48, Rukum East=76 / West=54) regardless of punctuation/abbreviations
  if (/नवलपरासी|nawalparasi|नवलपुर|nawalpur/i.test(clean)) {
    if (/पश्चिम|west/i.test(clean)) return '48';
    return '77';
  }
  if (/रुकुम|rukum/i.test(clean)) {
    if (/पूर्व|पूर्वी|east/i.test(clean)) return '76';
    return '54';
  }

  // Match longer keys first so specific district names beat shorter substrings
  const entries = Object.entries(DISTRICT_CODE_MAP).sort((a, b) => b[0].length - a[0].length);
  for (const [k, v] of entries) {
    if (lower.includes(k) || clean.includes(k)) return v;
  }
  return fallback;
}

function districtCodeToNameNp(code) {
  const c = nepaliToAsciiDigits(String(code || '').trim());
  if (!c) return '';
  for (const [k, v] of Object.entries(DISTRICT_CODE_MAP)) {
    if (v === c && /[\u0900-\u097F]/.test(k)) return k;
  }
  return '';
}

function districtCodeToNameEn(code) {
  const c = nepaliToAsciiDigits(String(code || '').trim());
  if (!c) return '';
  for (const [k, v] of Object.entries(DISTRICT_CODE_MAP)) {
    if (v === c && /^[a-z\s]+$/i.test(k)) return k.toUpperCase();
  }
  return '';
}

function mapGenderToCd(val) {
  const s = String(val || '').trim().toLowerCase();
  if (/^(2|महिला|female|f)$/.test(s)) return '2';
  if (/^(3|अन्य|other|o)$/.test(s)) return '3';
  return '1';
}

function mapBirthSiteToCd(val) {
  const s = String(val || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/घर|home/i.test(s)) return '3';
  if (/स्वास्थ्य|health/i.test(s)) return '2';
  if (/अन्य|other/i.test(s)) return '4';
  return '1'; // अस्पताल
}

function mapBirthHelperToCd(val) {
  const s = String(val || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/परिवार|family/i.test(s)) return '1';
  if (/नर्स|nurse/i.test(s)) return '2';
  if (/स्वास्थ्य|health/i.test(s)) return '3';
  if (/अन्य|other/i.test(s)) return '5';
  return '4'; // डाक्टर
}

function mapBirthProcessToCd(val) {
  const s = String(val || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/शल्यक्रिया|surgery|cesarean/i.test(s)) return '2';
  if (/औजार|instrument/i.test(s)) return '3';
  if (/भ्याकुम|vacuum/i.test(s)) return '4';
  if (/फर्सेप|forceps/i.test(s)) return '5';
  return '1'; // सामान्य
}

function mapReligionToCd(val) {
  const s = String(val || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/बौद्ध|buddhist/i.test(s)) return '2';
  if (/ईस्लाम|इस्लाम|मुस्लिम|islam|muslim/i.test(s)) return '3';
  if (/किराँत|किरात|kirat/i.test(s)) return '4';
  if (/ईसाई|इसार्इ|christian/i.test(s)) return '5';
  if (/सिख|sikh/i.test(s)) return '6';
  return '1'; // हिन्दू
}

function mapEducationToCd(val, fallback = '12') {
  const s = String(val || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/निरक्षर|illiterate/i.test(s)) return '1';
  if (/प्राथमिक|primary/i.test(s)) return '5';
  if (/माध्यामिक|secondary/i.test(s)) return '8';
  if (/एसएलसी|slc|see|१०/i.test(s)) return '10';
  if (/प्रमाणपत्र|\+2|12/i.test(s)) return '12';
  if (/स्नातकोत्तर|master/i.test(s)) return '14';
  if (/स्नाताक|स्नातक|bachelor/i.test(s)) return '13';
  if (/साक्षर|literate/i.test(s)) return '21';
  return fallback;
}

module.exports = {
  SURNAME_RULES,
  nepaliToAsciiDigits,
  inferDemographics,
  withDemographicDefaults,
  bsToAd,
  adToBs,
  todayBsApprox,
  computeFiscalYearFromBs,
  districtNameToCode,
  districtCodeToNameNp,
  districtCodeToNameEn,
  mapGenderToCd,
  mapBirthSiteToCd,
  mapBirthHelperToCd,
  mapBirthProcessToCd,
  mapReligionToCd,
  mapEducationToCd
};
