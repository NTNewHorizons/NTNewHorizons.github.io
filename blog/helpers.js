'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// HELPERS — escaping, slugs, form fields, sessions + auth guards, flash
// messages, validation, verification email, nickname cooldown, post sorting.
// ──────────────────────────────────────────────────────────────────────────────

const dns    = require('dns').promises;
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { readData } = require('./data');
const { SITE_URL } = require('../lib/site');

const HOUR_MS = 3600 * 1000;
const DAY_MS  = 24 * HOUR_MS;

// ── HTML / strings ───────────────────────────────────────────────────────────

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Hidden CSRF token input for POST forms. Accepts req or res; the token is set
// by lusca.csrf() (mounted on /blog in server.js) as res.locals._csrf.
function csrfField(reqOrRes) {
  const res   = reqOrRes.locals ? reqOrRes : reqOrRes.res;
  const token = res?.locals?._csrf || '';
  return `<input type="hidden" name="_csrf" value="${escapeHtml(token)}" />`;
}

// Strip leading/trailing dashes without a regex (a /-+$/ pattern is
// polynomial-time on long runs of "-").
function trimDashes(s) {
  let a = 0, b = s.length;
  while (a < b && s[a] === '-') a++;
  while (b > a && s[b - 1] === '-') b--;
  return s.slice(a, b);
}

function slugify(str) {
  const collapsed = String(str).slice(0, 500).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return trimDashes(trimDashes(collapsed).slice(0, 80));
}

function uniqueSlug(desired, existingPosts, excludeId) {
  const taken = new Set(existingPosts.filter(p => p.id !== excludeId).map(p => p.slug));
  let slug = desired, n = 2;
  while (taken.has(slug)) slug = `${desired}-${n++}`;
  return slug;
}

// A string form field. Missing / non-string values become ''.
function field(req, name, { trim = true } = {}) {
  const v = req.body?.[name];
  if (typeof v !== 'string') return '';
  return trim ? v.trim() : v;
}

// ── Session + auth guards ────────────────────────────────────────────────────

function isAdmin(req) { return !!req.session?.adminUser; }
function isUser(req)  { return !!req.session?.user?.id; }

function getCurrentUser(req) {
  const id = req.session?.user?.id;
  if (!id) return null;
  return readData('users.json').find(u => u.id === id) || null;
}

// Route guard for reader accounts: sets req.user, or redirects to login. A
// session whose user was deleted is dropped.
function requireUser(req, res, next) {
  if (!isUser(req)) {
    if (req.method === 'GET') flashSet(req, 'Error: You must be logged in to view that page.');
    return res.redirect('/blog/login');
  }
  const user = getCurrentUser(req);
  if (!user) return req.session.destroy(() => res.redirect('/blog/login'));
  req.user = user;
  next();
}

// Route guard for admins. Pages redirect to the admin login; actions get 403.
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  if (req.method === 'GET') return res.redirect('/blog/admin');
  res.status(403).send('Forbidden');
}

function flashGet(req) {
  const msg = req.session?.flash ?? null;
  if (req.session) delete req.session.flash;
  return msg;
}

function flashSet(req, msg) {
  if (req.session) req.session.flash = msg;
}

// Flash a message and redirect: `return flashRedirect(req, res, url, msg)`.
function flashRedirect(req, res, url, msg) {
  flashSet(req, msg);
  res.redirect(url);
}

// ── Passwords ────────────────────────────────────────────────────────────────

const BCRYPT_COST = 12;
// Used when there is no account, so an unknown email takes as long as a wrong
// password and logins don't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COST);

// True only if there is an account (hash) and the password matches it.
async function checkPassword(password, hash) {
  const ok = await bcrypt.compare(String(password || ''), hash || DUMMY_HASH);
  return ok && !!hash;
}

function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

// ── Validation ───────────────────────────────────────────────────────────────

const NICKNAME_RULE = 'Nickname must be 1–30 characters (letters, numbers, spaces, _ -).';
const MIN_PASSWORD  = 8;

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

async function hasEmailDomain(email) {
  const domain = email.split('@')[1];
  if (!domain) return false;
  try {
    const mx = await dns.resolveMx(domain);
    return Array.isArray(mx) && mx.length > 0;
  } catch {
    return true; // fail open - DNS errors may be temporary
  }
}

function isValidNickname(nick) {
  return /^[a-zA-Z0-9_\- ]{1,30}$/.test(nick);
}

// Admin display names can't be taken as reader nicknames.
function isReservedNick(nick, admins) {
  const low = nick.toLowerCase();
  return admins.some(a => (a.displayName || '').toLowerCase() === low);
}

function isNicknameTaken(nick, users, exceptUserId) {
  const low = nick.toLowerCase();
  return users.some(u => u.id !== exceptUserId && u.nickname.toLowerCase() === low);
}

// ── Verification email (Resend) ──────────────────────────────────────────────

const VERIFICATION_EXPIRY_HOURS = 48;

function emailConfigured() {
  return !!process.env.RESEND_API_KEY;
}

function verificationExpiry() {
  return new Date(Date.now() + VERIFICATION_EXPIRY_HOURS * HOUR_MS).toISOString();
}

async function sendVerificationEmail(email, token) {
  if (!emailConfigured()) return false;
  const verifyUrl = `${SITE_URL}/blog/verify/${token}`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type':  'application/json',
      },
      body: JSON.stringify({
        from:    process.env.RESEND_FROM_EMAIL || 'noreply@ntnewhorizons.com',
        to:      email,
        subject: 'Verify your email - NT:NH Blog',
        html: `<p>Thanks for registering on the Nuclear Tech: New Horizons blog!</p>
<p>Please verify your email by clicking the link below:</p>
<p><a href="${verifyUrl}">${verifyUrl}</a></p>
<p>This link expires in ${VERIFICATION_EXPIRY_HOURS} hours.</p>
<p>If you did not create an account, you can ignore this email.</p>`,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Nickname cooldown ────────────────────────────────────────────────────────

const NICK_COOLDOWN_DAYS = 7;

// Human-readable time left on the cooldown ("2d 4h"), or null if it is over.
function nickCooldownLeft(changedAt) {
  if (!changedAt) return null;
  const ms = new Date(changedAt).getTime() + NICK_COOLDOWN_DAYS * DAY_MS - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / DAY_MS);
  const h = Math.floor((ms % DAY_MS) / HOUR_MS);
  const m = Math.floor((ms % HOUR_MS) / 60000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// ── Posts / comments ─────────────────────────────────────────────────────────

// Pinned first (newest pin first), then by date, newest first.
function sortPosts(posts) {
  return [...posts].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned) return new Date(b.pinnedAt || 0) - new Date(a.pinnedAt || 0);
    return new Date(b.date) - new Date(a.date);
  });
}

// Number of comments per user id, across all posts.
function commentCountsByUser() {
  const counts = new Map();
  for (const list of Object.values(readData('comments.json'))) {
    for (const c of list) counts.set(c.userId, (counts.get(c.userId) || 0) + 1);
  }
  return counts;
}

module.exports = {
  escapeHtml,
  csrfField,
  slugify,
  uniqueSlug,
  field,
  isAdmin,
  isUser,
  getCurrentUser,
  requireUser,
  requireAdmin,
  flashGet,
  flashSet,
  flashRedirect,
  checkPassword,
  hashPassword,
  NICKNAME_RULE,
  MIN_PASSWORD,
  isValidEmail,
  hasEmailDomain,
  isValidNickname,
  isReservedNick,
  isNicknameTaken,
  VERIFICATION_EXPIRY_HOURS,
  emailConfigured,
  verificationExpiry,
  sendVerificationEmail,
  NICK_COOLDOWN_DAYS,
  nickCooldownLeft,
  sortPosts,
  commentCountsByUser,
};
