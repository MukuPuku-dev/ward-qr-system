const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, ensureDirs } = require('./storage');

const USERS_PATH = path.join(DATA_DIR, 'users.json');
const SECRET_PATH = path.join(DATA_DIR, 'session-secret.txt');
const COOKIE_NAME = 'ward_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getSessionSecret() {
  ensureDirs();
  if (fs.existsSync(SECRET_PATH)) {
    const s = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (s.length >= 32) return s;
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, fresh, 'utf8');
  return fresh;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function readUsersRaw() {
  ensureDirs();
  if (!fs.existsSync(USERS_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsersRaw(list) {
  ensureDirs();
  fs.writeFileSync(USERS_PATH, JSON.stringify(list, null, 2), 'utf8');
}

function hasUsers() {
  return readUsersRaw().length > 0;
}

function listUsers() {
  return readUsersRaw().map((u) => ({
    username: u.username,
    role: u.role === 'admin' ? 'admin' : 'staff',
    createdAt: u.createdAt || null
  }));
}

function upsertUser(username, password, role = 'staff') {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser) throw new Error('Username is required');
  if (!cleanPass || cleanPass.length < 4) throw new Error('Password must be at least 4 characters');
  const normRole = role === 'admin' ? 'admin' : 'staff';

  const list = readUsersRaw();
  const idx = list.findIndex((u) => u.username.toLowerCase() === cleanUser.toLowerCase());
  const { salt, hash } = hashPassword(cleanPass);
  const entry = {
    username: cleanUser,
    role: normRole,
    salt,
    hash,
    createdAt: idx >= 0 ? (list[idx].createdAt || new Date().toISOString()) : new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  saveUsersRaw(list);
  return { username: entry.username, role: entry.role };
}

function deleteUser(username) {
  const clean = String(username || '').trim().toLowerCase();
  const list = readUsersRaw();
  const next = list.filter((u) => u.username.toLowerCase() !== clean);
  if (next.length === list.length) return false;
  if (!next.some((u) => u.role === 'admin')) {
    throw new Error('Cannot delete the last admin account.');
  }
  saveUsersRaw(next);
  return true;
}

function verifyLogin(username, password) {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean || !password) return null;
  const user = readUsersRaw().find((u) => u.username.toLowerCase() === clean);
  if (!user) return null;
  if (!verifyPassword(password, user.salt, user.hash)) return null;
  return { username: user.username, role: user.role === 'admin' ? 'admin' : 'staff' };
}

function signToken(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!obj.exp || Date.now() > obj.exp) return null;
    return { username: obj.u, role: obj.r === 'admin' ? 'admin' : 'staff' };
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const map = {};
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  return verifyToken(cookies[COOKIE_NAME]);
}

function setSessionCookie(res, user) {
  const token = signToken({ u: user.username, r: user.role, exp: Date.now() + SESSION_TTL_MS });
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

module.exports = {
  hasUsers,
  listUsers,
  upsertUser,
  deleteUser,
  verifyLogin,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie
};
