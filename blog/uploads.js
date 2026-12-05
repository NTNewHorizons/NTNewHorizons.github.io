'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// IMAGE UPLOADS — multer middleware for admin image uploads plus a magic-byte
// check. Files are stored in resources/blog-uploads/ (8 MB, jpg/png/gif/webp).
// ──────────────────────────────────────────────────────────────────────────────

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', 'resources', 'blog-uploads');
const UPLOAD_URL = '/resources/blog-uploads/';
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename:    (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, Date.now() + '_' + crypto.randomBytes(6).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  // NOTE: no SVG - SVG can carry <script> and executes same-origin (stored XSS).
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(jpe?g|png|gif|webp)$/i.test(path.extname(file.originalname))),
});

// True if the file's first bytes are a JPEG/PNG/GIF/WebP signature. Catches
// disguised files (e.g. HTML inside a .png) that pass the extension filter.
function isRealImage(filepath) {
  const b = Buffer.alloc(12);
  try {
    const fd = fs.openSync(filepath, 'r');
    try { fs.readSync(fd, b, 0, 12, 0); } finally { fs.closeSync(fd); }
  } catch { return false; }
  const ascii = (from, to) => b.toString('latin1', from, to);
  return (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF)           // JPEG
      || (b[0] === 0x89 && ascii(1, 4) === 'PNG')                    // PNG
      || ascii(0, 4) === 'GIF8'                                      // GIF
      || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');        // WebP
}

// Express handler: accepts one "image" field, validates it and answers
// { url } or { error }.
function handleImageUpload(req, res) {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'No valid image file received (jpg/png/gif/webp, max 8 MB)' });
    // Rebuild the path from our own upload dir + the server-generated name
    // (never trust req.file.path), and make sure it stays inside UPLOAD_DIR.
    const filename = path.basename(String(req.file.filename || ''));
    const filepath = path.resolve(UPLOAD_DIR, filename);
    if (!filename || !filepath.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload' });
    }
    if (!isRealImage(filepath)) {
      fs.unlink(filepath, () => {});
      return res.status(400).json({ error: 'File content does not match an image type' });
    }
    res.json({ url: UPLOAD_URL + filename });
  });
}

module.exports = { handleImageUpload };
