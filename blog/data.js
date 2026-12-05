'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// DATA LAYER — JSON flat-file storage for the blog.
// Files live in blog-data/ (blocked from static access in server.js) and are
// read from disk on every call, so edits (e.g. scripts/add-admin.js) apply
// without a restart. Writes go to a temp file that is renamed into place, so
// an interrupted write never leaves a half-written JSON file behind.
// ──────────────────────────────────────────────────────────────────────────────

const fs   = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'blog-data');

// File name → empty value. Also fixes the expected shape (array vs object).
const DEFAULTS = {
  'admins.json':   [],
  'posts.json':    [],
  'users.json':    [],
  'comments.json': {}, // { [postId]: Comment[] }
};

const filePath = file => path.join(DATA_DIR, file);

function emptyValue(file) {
  return Array.isArray(DEFAULTS[file]) ? [] : {};
}

function hasExpectedShape(file, data) {
  if (Array.isArray(DEFAULTS[file])) return Array.isArray(data);
  return data !== null && typeof data === 'object' && !Array.isArray(data);
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function writeJsonAtomic(p, data) {
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, p);
}

function readData(file) {
  try {
    const data = readJson(filePath(file));
    return hasExpectedShape(file, data) ? data : emptyValue(file);
  } catch {
    return emptyValue(file);
  }
}

function writeData(file, data) {
  writeJsonAtomic(filePath(file), data);
}

// ── Setup ────────────────────────────────────────────────────────────────────

fs.mkdirSync(DATA_DIR, { recursive: true });
const created = new Set();
for (const [file, empty] of Object.entries(DEFAULTS)) {
  if (!fs.existsSync(filePath(file))) {
    writeData(file, empty);
    created.add(file);
  }
}

// ── One-time migration: comments keyed by post slug → by post id ─────────────
// Before it, every key in comments.json was a post slug. It runs once
// (recorded in migrations.json) and always rebuilds from a backup of the
// original file, so a crash part-way through simply re-runs it:
//   - a thread whose slug belongs to a post moves to that post's id;
//   - a thread whose slug matches no post is kept as "legacy:<slug>". No post
//     id or slug can contain ":", so it is never shown or picked up later.
// Rollback to slug-keyed code: restore comments.json from the backup.

const MIGRATIONS_FILE = filePath('migrations.json');
const COMMENTS_BACKUP = filePath('comments.slug-keyed.bak.json');
const COMMENTS_BY_ID  = 'comments-by-post-id';

function readMigrations() {
  try {
    const m = readJson(MIGRATIONS_FILE);
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
}

function markMigrated(name) {
  writeJsonAtomic(MIGRATIONS_FILE, { ...readMigrations(), [name]: new Date().toISOString() });
}

function migrateCommentKeys() {
  if (readMigrations()[COMMENTS_BY_ID]) return;
  if (created.has('comments.json')) return markMigrated(COMMENTS_BY_ID); // fresh install

  if (!fs.existsSync(COMMENTS_BACKUP)) {
    // Byte copy, so even an unreadable file is preserved as it was.
    const tmp = `${COMMENTS_BACKUP}.${process.pid}.tmp`;
    fs.copyFileSync(filePath('comments.json'), tmp);
    fs.renameSync(tmp, COMMENTS_BACKUP);
  }
  let legacy;
  try { legacy = readJson(COMMENTS_BACKUP); } catch { legacy = null; }
  if (!hasExpectedShape('comments.json', legacy)) {
    throw new Error(`Comment migration: ${COMMENTS_BACKUP} is not a JSON object; fix or remove it and restart.`);
  }

  const idBySlug = new Map(readData('posts.json').map(p => [p.slug, p.id]));
  const migrated = {};
  for (const [slug, thread] of Object.entries(legacy)) {
    if (!Array.isArray(thread)) continue;
    const key = idBySlug.get(slug) || `legacy:${slug}`;
    migrated[key] = [...(migrated[key] || []), ...thread];
  }
  writeData('comments.json', migrated);
  markMigrated(COMMENTS_BY_ID);
}
migrateCommentKeys();

module.exports = { readData, writeData };
