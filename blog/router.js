'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// BLOG ROUTER — thin assembly point. All route logic lives in routes/:
//   routes/public.js   → blog index, post pages, comments
//   routes/auth.js     → register, login, logout, email verification
//   routes/profile.js  → user profile, nickname, password
//   routes/admin.js    → admin panel, post editor, uploads
// Shared infrastructure: data.js (storage), helpers.js (utils + guards),
// render.js (page shell), uploads.js (multer), markdown.js (marked).
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');
const { notFoundPage } = require('./render');

const router = express.Router();

router.use(require('./routes/public'));
router.use(require('./routes/auth'));
router.use(require('./routes/profile'));
router.use(require('./routes/admin'));

// Catch-all 404 - must stay last.
router.use((req, res) => res.status(404).send(notFoundPage(req)));

module.exports = router;
