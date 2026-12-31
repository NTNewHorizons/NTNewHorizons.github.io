'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// RENDER — the blog page shell (`page`), top navigation bar (`topNav`) and
// small shared HTML fragments. Styles live in /styles/blog-styles.css; page
// behaviour in /scripts/blog.js (+ /scripts/blog-admin.js on the admin page).
// No inline <script>/<style>/on* handlers, so the pages work under a strict CSP.
// ──────────────────────────────────────────────────────────────────────────────

const { escapeHtml, getCurrentUser, csrfField } = require('./helpers');
const { SITE_URL, SITE_NAME, OG_IMAGE } = require('../lib/site');

const DEFAULT_DESCRIPTION = 'Official Nuclear Tech: New Horizons (NTNH / NT:NH) dev blog - updates, changelogs, sneak peeks, and devlogs.';

// Full HTML document. `opts.og` overrides OpenGraph title/description;
// `opts.scripts` adds page-specific script URLs after /scripts/blog.js.
// `opts.canonical`, `opts.noindex`, `opts.jsonLd` drive SEO tags.
function page(title, body, {
  og = {}, scripts = [], noindex = false, canonical = null, jsonLd = null,
} = {}) {
  const ogTitle       = escapeHtml(og.title ?? title);
  const ogDescription = escapeHtml(og.description ?? DEFAULT_DESCRIPTION);
  const pageUrl       = canonical || `${SITE_URL}/blog`;
  const headSchema = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      alternateName: ['NTNH', 'NT:NH'],
      url: `${SITE_URL}/`,
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: ['NTNH', 'NT:NH'],
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/resources/favicon-192.png`,
    },
  ];
  if (jsonLd) (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).forEach(item => headSchema.push(item));
  const scriptTags = ['/scripts/blog.js', ...scripts]
    .map(src => `<script src="${src}" defer></script>`).join('\n');
  const robotsTag = noindex ? '\n<meta name="robots" content="noindex, nofollow">' : '';
  const canonicalTag = !noindex && canonical ? `\n<link rel="canonical" href="${escapeHtml(canonical)}">` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${ogDescription}">${robotsTag}${canonicalTag}
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="96x96" href="/resources/favicon-96.png">
<link rel="icon" type="image/png" sizes="192x192" href="/resources/favicon-192.png">
<link rel="apple-touch-icon" sizes="180x180" href="/resources/apple-touch-icon.png">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="website">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${ogDescription}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${escapeHtml(pageUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${ogTitle}">
<meta name="twitter:description" content="${ogDescription}">
<meta name="twitter:image" content="${OG_IMAGE}">
<script type="application/ld+json">${JSON.stringify(headSchema).replace(/</g, '\\u003c')}</script>
<link rel="stylesheet" href="/styles/blog-styles.css">
${scriptTags}
</head>
<body>
${body}
<div class="blog-footer">
  This blog uses a session cookie for authentication (strictly necessary). No tracking cookies are used.
  <a href="/privacy-policy">Privacy Policy</a>
</div>
</body>
</html>`;
}

// ── Top navigation bar ───────────────────────────────────────────────────────

function logoutForm(req, action) {
  return `<form method="POST" action="${action}" class="contents-form">${csrfField(req)}
        <button type="submit" class="tnav-logout">[Logout]</button>
      </form>`;
}

function topNav(req) {
  const admin = req.session?.adminUser;
  const user  = admin ? null : getCurrentUser(req);
  let right;
  if (admin) {
    right = `
      <span class="tnav-user">&#9733; ${escapeHtml(admin.displayName)}</span>
      <a href="/blog/admin">Admin Panel</a>
      ${logoutForm(req, '/blog/admin/logout')}`;
  } else if (user) {
    right = `
      <span class="tnav-user">${escapeHtml(user.nickname)}</span>
      <a href="/blog/profile">Profile</a>
      ${logoutForm(req, '/blog/user/logout')}`;
  } else {
    right = `<a href="/blog/login">[Login]</a><a href="/blog/register">[Register]</a><a href="/blog/admin">[Admin Panel]</a>`;
  }
  return `<nav class="blog-topnav">
  <a href="/blog" class="tnav-brand">&#9762; NT:NH Blog</a>
  <a href="/">&larr; Main Site</a>
  <div class="tnav-right">${right}</div>
</nav>`;
}

// ── Page layouts ─────────────────────────────────────────────────────────────

// Small centred box used by login/register/verification pages.
function authPage(req, title, inner) {
  return page(`${title} - NT:NH Blog`, `
${topNav(req)}
<div class="auth-wrap">
  <h2>${escapeHtml(title)}</h2>
  ${inner}
</div>`, { noindex: true });
}

function notFoundPage(req, message = 'This page doesn&apos;t exist.') {
  return page('404 - NT:NH Blog', `
${topNav(req)}
<div class="content">
  <h1>404 - Not Found</h1>
  <p>${message}</p>
  <br>
  <a href="/blog" class="return">&lt; Back to blog</a>
</div>`, { noindex: true });
}

// ── Small HTML fragments ─────────────────────────────────────────────────────

const PIN_BADGE = '<span class="pin-badge">&#128204; PINNED</span>';

function blogImageEl(imageUrl) {
  if (imageUrl) return `<img src="${escapeHtml(imageUrl)}" class="blog-image" alt="" loading="lazy" />`;
  return `<div class="blog-image-placeholder">&#9762;</div>`;
}

// Flash messages are plain text; the "Error"/"Info" prefix picks the colour.
function flashHtml(flash) {
  if (!flash) return '';
  const cls = flash.startsWith('Error') ? 'error' : flash.startsWith('Info') ? 'info' : 'ok';
  return `<div class="msg ${cls}">${escapeHtml(flash)}</div>`;
}

function msgHtml(kind, text) {
  return `<div class="msg ${kind}">${text}</div>`;
}

// A POST form whose submit button asks for confirmation (see /scripts/blog.js).
function confirmForm(req, { action, confirm, button, buttonClass, hidden = {} }) {
  const inputs = Object.entries(hidden)
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(v)}" />`).join('');
  return `<form method="POST" action="${action}" class="inline-form" data-confirm="${escapeHtml(confirm)}">${csrfField(req)}${inputs}
      <button type="submit" class="${buttonClass}">${button}</button>
    </form>`;
}

module.exports = {
  page, topNav, authPage, notFoundPage,
  PIN_BADGE, blogImageEl, flashHtml, msgHtml, confirmForm,
};
