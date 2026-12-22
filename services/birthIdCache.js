// Safe local Birth-ID cache (never matches by name alone!)
// Keyed strictly by citizenship number+district and/or full name+DOB+father's name.

const fs = require('fs');
const path = require('path');

const CACHE_PATH = path.join(__dirname, '..', 'data', 'birth-id-cache.json');

function readBirthCache() {
  try {
    if (fs.existsSync(CACHE_PATH)) {
      return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    }
  } catch {}
  return {};
}

function writeBirthCache(cache) {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
}

function buildLocalPersonKeys({
  ctzNo = '',
  ctzIssueDistrictCd = '10',
  firstNameEng = '',
  lastNameEng = '',
  dobYearLoc = '',
  dobMonthLoc = '',
  dobDayLoc = '',
  fatherFirstNameEng = '',
  fatherLastNameEng = ''
} = {}) {
  const keys = [];
  if (ctzNo && String(ctzNo).trim()) {
    keys.push(`ctz:${String(ctzNo).trim()}|${String(ctzIssueDistrictCd || '10').trim()}`);
  }
  if (firstNameEng && dobYearLoc) {
    const name = `${firstNameEng} ${lastNameEng || ''}`.trim().toLowerCase();
    const dob = `${String(dobYearLoc).trim()}-${String(dobMonthLoc || '').trim().padStart(2, '0')}-${String(dobDayLoc || '').trim().padStart(2, '0')}`;
    const father = `${fatherFirstNameEng || ''} ${fatherLastNameEng || ''}`.trim().toLowerCase();
    keys.push(`person:${name}|${dob}|${father}`);
  }
  return keys;
}

function lookupBirthCache(keys = []) {
  if (!Array.isArray(keys) || keys.length === 0) return null;
  const cache = readBirthCache();
  for (const k of keys) {
    if (cache[k]?.birthId) {
      return { key: k, ...cache[k] };
    }
  }
  return null;
}

function saveBirthCache(keys = [], birthId, meta = {}) {
  if (!birthId || !Array.isArray(keys) || keys.length === 0) return;
  const cache = readBirthCache();
  const entry = {
    birthId: String(birthId).trim(),
    ...meta,
    savedAt: new Date().toISOString()
  };
  for (const k of keys) {
    if (k) cache[k] = entry;
  }
  writeBirthCache(cache);
}

module.exports = {
  CACHE_PATH,
  readBirthCache,
  buildLocalPersonKeys,
  lookupBirthCache,
  saveBirthCache
};
