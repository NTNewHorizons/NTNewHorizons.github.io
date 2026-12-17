'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// NT:NH website. Middleware and routes, in the order they run:
//   security + session + rate limit → agent discovery → /api → /blog →
//   EJS pages → /.well-known → puzzle page → allowlisted static files → 404
// ──────────────────────────────────────────────────────────────────────────────

require('dotenv').config();

const path    = require('path');
const express = require('express');
const session = require('express-session');
const lusca   = require('lusca');
const { rateLimit } = require('express-rate-limit');

const { linkHeaders, markdownForAgents } = require('./lib/agents');

const PORT = 3000;
const ROOT = __dirname;
const FIFTEEN_MIN = 15 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind nginx: req.ip is the real client address
app.set('view engine', 'ejs');
app.set('views', path.join(ROOT, 'views'));
// Site URL / name / OG image for partials/head.ejs (one source: lib/site.js).
const { SITE_URL, SITE_NAME, OG_IMAGE } = require('./lib/site');
Object.assign(app.locals, { SITE_URL, SITE_NAME, OG_IMAGE });

const render404 = (req, res) => res.status(404).render('404', { currentPage: '404' });

// ── Core middleware ──────────────────────────────────────────────────────────

app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.json({ limit: '2mb' }));

// Session: blog logins, flash messages and the CSRF secret.
app.use(session({
  secret:            process.env.SESSION_SECRET || 'ntnh-blog-change-this-secret-in-prod',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:   process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge:   24 * 60 * 60 * 1000,
  },
}));

// Global per-IP limit; generous because a page load pulls many static assets.
app.use(rateLimit({
  windowMs: FIFTEEN_MIN,
  limit: 3000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
}));

app.use(linkHeaders);
app.use(markdownForAgents);

// Decoded request path, or null if it isn't valid percent-encoding.
function decodedPath(req) {
  try { return decodeURIComponent(req.path); } catch { return null; }
}

// ── API proxies ──────────────────────────────────────────────────────────────

app.use('/api', require('./routes/api'));

// ── Blog (raw-HTML router; must come before express.static) ─────────────────

// Brute-force guard for credential / email-sending endpoints.
const authLimiter = rateLimit({
  windowMs: FIFTEEN_MIN,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: 'Too many attempts. Please wait 15 minutes and try again.',
});
for (const p of ['/blog/login', '/blog/register', '/blog/admin/login', '/blog/resend-verification']) {
  app.post(p, authLimiter);
}

// CSRF: synchronizer token stored in the session, on /blog only (the only
// part of the site with forms), so main pages set no cookie. Forms send it as
// the hidden `_csrf` field; fetch() uploads in the x-csrf-token header.
app.use('/blog', lusca.csrf(), require('./blog/router'));

// Friendly page for a missing/stale CSRF token (e.g. a form left open past the
// session expiry). Other errors fall through to Express's default handler.
app.use('/blog', (err, req, res, next) => {
  if (!/^CSRF token/.test(err?.message)) return next(err);
  res.status(403).send('<!DOCTYPE html><meta charset="utf-8"><title>Form expired</title>' +
    '<p>This form has expired or was submitted from another site. ' +
    'Go back, reload the page and try again.</p>');
});

// ── EJS pages ────────────────────────────────────────────────────────────────

const PAGES = ['index', 'about', 'download', 'guide', 'privacy-policy', 'terms-of-service'];
const renderPage = name => (req, res) => res.render(name, { currentPage: name });

app.get('/', renderPage('index'));
for (const name of PAGES) app.get(`/${name}`, renderPage(name));

// Hosting partners: data in lib/partners.js, order shuffled per request.
const { shuffledPartners } = require('./lib/partners');
app.get('/partners', (req, res) =>
  res.render('partners', { currentPage: 'partners', partners: shuffledPartners() }));

app.use('/.well-known', require('./routes/well-known'));

// The puzzle page lives at /42_4C_?? (linked as /42_4C_%3F%3F), but "?" can't
// appear in a filename on Windows, so the file is stored as 42_4C_QQ.html.
app.use((req, res, next) => {
  const p = decodedPath(req);
  if (p === '/42_4C_??' || p === '/42_4C_??.html') return res.sendFile(path.join(ROOT, '42_4C_QQ.html'));
  next();
});

// ── Static files + 404 ───────────────────────────────────────────────────────
// Allowlist: only these folders and root files are public. Everything else in
// the project (source, node_modules, blog-data, config) is never served.

const STATIC_DIRS = ['styles', 'scripts', 'resources'];
const PUBLIC_ROOT_FILES = new Set([
  'robots.txt', 'sitemap.xml', 'splash.txt', 'servers.json',
  'auth.md', 'AGENTS.md', 'README.md',      // agent-facing docs
  'gooners.webm', 'guess_what.jpg',         // easter eggs
]);

for (const dir of STATIC_DIRS) {
  app.use(`/${dir}`, express.static(path.join(ROOT, dir))); // dotfiles ignored by default
}
// Root files: match the decoded path (so /AGENTS%2Emd works too) and send the
// name taken from the allowlist, relative to ROOT.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const name = (decodedPath(req) || '').slice(1);
  if (!PUBLIC_ROOT_FILES.has(name)) return next();
  res.sendFile(name, { root: ROOT });
});
app.use(render404);

app.listen(PORT, () => {
  console.log(`Site running at http://localhost:${PORT}`);
});
