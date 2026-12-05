'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// DATA LAYER — JSON flat-file storage for the blog.
// Files live in blog-data/ (blocked from static access in server.js) and are
// read from disk on every call, so edits (e.g. scripts/add-admin.js) apply
// without a restart.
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

fs.mkdirSync(DATA_DIR, { recursive: true });
for (const [file, empty] of Object.entries(DEFAULTS)) {
  const p = path.join(DATA_DIR, file);
  if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify(empty, null, 2));
}

function emptyValue(file) {
  const d = DEFAULTS[file];
  return Array.isArray(d) ? [] : { ...d };
}

function readData(file) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    if (Array.isArray(DEFAULTS[file]) !== Array.isArray(data)) return emptyValue(file);
    return data;
  } catch {
    return emptyValue(file);
  }
}

function writeData(file, data) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
}

// comments.json used to be keyed by post slug, which broke on renames and let
// a reused slug pick up old comments. It is keyed by post id now; move any
// slug-keyed thread of an existing post over (keys matching no post are left
// alone - they are never displayed).
function migrateCommentKeys() {
  const posts    = readData('posts.json');
  const comments = readData('comments.json');
  const ids      = new Set(posts.map(p => p.id));
  const idBySlug = new Map(posts.map(p => [p.slug, p.id]));
  let changed = false;
  for (const key of Object.keys(comments)) {
    if (ids.has(key) || !idBySlug.has(key)) continue;
    const id = idBySlug.get(key);
    comments[id] = [...(comments[id] || []), ...comments[key]];
    delete comments[key];
    changed = true;
  }
  if (changed) writeData('comments.json', comments);
}
migrateCommentKeys();

module.exports = { readData, writeData };
