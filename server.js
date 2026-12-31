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
const { SITE_URL, SITE_NAME, OG_IMAGE, SOCIAL_LINKS } = require('./lib/site');
Object.assign(app.locals, { SITE_URL, SITE_NAME, OG_IMAGE, SOCIAL_LINKS });
const { readData } = require('./blog/data');
const { loadReleases } = require('./routes/api');
const { renderReleasesHtml } = require('./lib/releases');

const render404 = (req, res) => res.status(404).render('404', { currentPage: '404' });

// Canonical host + path: www → apex, /index → /.
app.use((req, res, next) => {
  if (req.hostname === 'www.ntnewhorizons.com') {
    return res.redirect(301, SITE_URL + req.originalUrl);
  }
  if (req.path === '/index' || req.path === '/index.html') {
    return res.redirect(301, '/' + req.originalUrl.slice(req.path.length));
  }
  next();
});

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

const PAGES = ['index', 'about', 'guide', 'privacy-policy', 'terms-of-service'];
const renderPage = name => (req, res) => res.render(name, { currentPage: name });

app.get('/', renderPage('index'));
for (const name of PAGES) app.get(`/${name}`, renderPage(name));

// Download page: releases are cached server-side and rendered into the HTML so
// crawlers see the changelog without running JS.
app.get('/download', async (req, res) => {
  let releases = [];
  let releasesHtml = '';
  try {
    releases = await loadReleases();
    if (!Array.isArray(releases)) releases = [];
    releasesHtml = renderReleasesHtml(releases);
  } catch (err) {
    console.error('Download page releases error:', err.message);
  }
  res.render('download', { currentPage: 'download', releases, releasesHtml });
});

// Hosting partners: data in lib/partners.js, order shuffled per request.
const { shuffledPartners } = require('./lib/partners');
app.get('/partners', (req, res) =>
  res.render('partners', { currentPage: 'partners', partners: shuffledPartners() }));

// Sitemap: public pages + published blog posts (no auth, admin or easter eggs).
app.get('/sitemap.xml', (req, res) => {
  const xmlEscape = s => String(s).replace(/[<>&'"]/g, c => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  }[c]));
  const isoDate = d => {
    if (!d) return '';
    const s = String(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00+00:00`;
    const t = new Date(s);
    return isNaN(t) ? '' : t.toISOString();
  };
  const urls = [
    { loc: '/', priority: '1.0' },
    { loc: '/download', priority: '0.9' },
    { loc: '/guide', priority: '0.9' },
    { loc: '/about', priority: '0.7' },
    { loc: '/partners', priority: '0.7' },
    { loc: '/blog', priority: '0.8' },
    { loc: '/privacy-policy', priority: '0.3' },
    { loc: '/terms-of-service', priority: '0.3' },
  ];
  const posts = readData('posts.json')
    .filter(p => p.published && p.slug)
    .map(p => ({
      loc: `/blog/post/${encodeURIComponent(p.slug)}`,
      lastmod: isoDate(p.updatedAt || p.date),
      priority: '0.7',
    }));
  const all = [...urls, ...posts];
  const body = all.map(u => `  <url>
    <loc>${xmlEscape(SITE_URL + u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${xmlEscape(u.lastmod)}</lastmod>` : ''}
    <priority>${u.priority}</priority>
  </url>`).join('\n');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`);
});

// Root favicon (real ICO at resources/favicon.ico).
app.get('/favicon.ico', (req, res) => res.sendFile('resources/favicon.ico', { root: ROOT }));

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
  'robots.txt', 'splash.txt', 'servers.json',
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
