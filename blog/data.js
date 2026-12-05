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
// Before it, every key in comments.json was a post slug. Progress is recorded
// in migrations.json ("started", then "done"):
//   1. Every input is read and validated first (marker, original comments,
//      posts). If anything is unreadable or wrongly shaped, nothing is
//      changed: the problem is logged and the site starts normally.
//      With no posts at all (but comments present) it waits for a later start.
//   2. The original comments.json is byte-copied to the backup, then the
//      converted file is written, then the step is marked "done". A crash in
//      between leaves "started"; the next start rebuilds from the backup only
//      while comments.json is still byte-identical to it.
// Conversion of each key:
//   - the slug of a post            → that post's id (slugs win: before the
//                                     migration every key was a slug);
//   - already an existing post's id → kept (written while a migration was
//                                     being skipped);
//   - anything else                 → "legacy:<key>". No post id or slug can
//                                     contain ":", so it is never shown or
//                                     picked up by a later post.
// Rollback to slug-keyed code: restore comments.json from the backup.

const MIGRATIONS_FILE = filePath('migrations.json');
const COMMENTS_BACKUP = filePath('comments.slug-keyed.bak.json');
const COMMENTS_BY_ID  = 'comments-by-post-id';

// A data file that must be readable and well-formed; throws otherwise.
function readStrict(p, file) {
  let data;
  try { data = readJson(p); } catch (err) { throw new Error(`${p} is unreadable (${err.message})`); }
  if (!hasExpectedShape(file, data)) throw new Error(`${p} is not a JSON ${Array.isArray(DEFAULTS[file]) ? 'array' : 'object'}`);
  return data;
}

// {} only when the file doesn't exist yet; a damaged marker throws, so it is
// never mistaken for "migration not run".
function readMigrations() {
  if (!fs.existsSync(MIGRATIONS_FILE)) return {};
  let m;
  try { m = readJson(MIGRATIONS_FILE); } catch (err) { throw new Error(`${MIGRATIONS_FILE} is unreadable (${err.message})`); }
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error(`${MIGRATIONS_FILE} is not a JSON object`);
  return m;
}

function markMigration(name, state) {
  writeJsonAtomic(MIGRATIONS_FILE, { ...readMigrations(), [name]: { state, at: new Date().toISOString() } });
}

function convertCommentKeys(comments, posts) {
  const idBySlug = new Map(posts.map(p => [p.slug, p.id]));
  const ids      = new Set(posts.map(p => p.id));
  const out = {};
  for (const [key, thread] of Object.entries(comments)) {
    if (!Array.isArray(thread)) continue;
    const target = idBySlug.get(key) || (ids.has(key) ? key : `legacy:${key}`);
    out[target] = [...(out[target] || []), ...thread];
  }
  return out;
}

function migrateCommentKeys() {
  const state = readMigrations()[COMMENTS_BY_ID]?.state;
  if (state === 'done') return;
  if (!state && created.has('comments.json')) return markMigration(COMMENTS_BY_ID, 'done'); // fresh install

  const hasBackup = fs.existsSync(COMMENTS_BACKUP);
  if (state !== 'started' && hasBackup) {
    throw new Error(`${COMMENTS_BACKUP} exists but ${MIGRATIONS_FILE} has no record of the migration; ` +
      'not replaying an old backup over the current comments. Remove the backup if comments.json is the original.');
  }
  // "started" + backup: a crash after the backup was taken; comments.json may
  // already be converted, so rebuild from the backup. "started" without a
  // backup: a crash before it was taken; comments.json is still the original.
  const fromBackup = state === 'started' && hasBackup;

  // Validate everything before touching any file.
  const comments = readStrict(fromBackup ? COMMENTS_BACKUP : filePath('comments.json'), 'comments.json');
  const posts    = readStrict(filePath('posts.json'), 'posts.json');
  // No posts to map threads to (e.g. posts.json was missing and has just been
  // created empty): converting now would hide every thread. Wait instead.
  if (!posts.length && Object.keys(comments).length) {
    throw new Error(`${filePath('posts.json')} has no posts, so no comment thread can be matched; deferred`);
  }
  const migrated = convertCommentKeys(comments, posts);

  if (fromBackup) {
    // Rebuild from the backup only if comments.json is untouched since it was
    // taken (crash before the converted write). If it already holds exactly
    // the converted data, just finish. Anything else means comments were
    // written meanwhile - don't overwrite them.
    const current = fs.readFileSync(filePath('comments.json'));
    if (!current.equals(fs.readFileSync(COMMENTS_BACKUP))) {
      if (JSON.stringify(readStrict(filePath('comments.json'), 'comments.json')) === JSON.stringify(migrated)) {
        return markMigration(COMMENTS_BY_ID, 'done');
      }
      throw new Error(`comments.json changed after the migration started; not rebuilding it from ${COMMENTS_BACKUP}`);
    }
  } else {
    if (state !== 'started') markMigration(COMMENTS_BY_ID, 'started');
    const tmp = `${COMMENTS_BACKUP}.${process.pid}.tmp`;
    fs.copyFileSync(filePath('comments.json'), tmp); // byte copy of the original
    fs.renameSync(tmp, COMMENTS_BACKUP);
  }
  writeData('comments.json', migrated);
  markMigration(COMMENTS_BY_ID, 'done');
}

try {
  migrateCommentKeys();
} catch (err) {
  console.error(`[blog] Comment migration skipped, blog-data left unchanged: ${err.message}`);
}

module.exports = { readData, writeData };
