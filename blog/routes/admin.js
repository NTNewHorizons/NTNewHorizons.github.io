'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// ADMIN ROUTES — admin login, dashboard (posts + users tabs), post editor,
// image upload, delete post/user. Editor behaviour (toolbar, live preview,
// uploads, tabs) lives in /scripts/blog-admin.js.
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');
const crypto  = require('crypto');

const { readData, writeData } = require('../data');
const {
  escapeHtml, csrfField, field, flashGet, flashSet, flashRedirect, checkPassword,
  isAdmin, requireAdmin, sortPosts, slugify, uniqueSlug, commentCountsByUser,
} = require('../helpers');
const { SITE_URL } = require('../../lib/site');
const { page, topNav, flashHtml, msgHtml, confirmForm } = require('../render');
const { handleImageUpload } = require('../uploads');

const router = express.Router();

const ADMIN = '/blog/admin';

// Everything under /admin except the login form itself needs an admin session.
router.use('/admin', (req, res, next) => {
  if (req.path === '/' || req.path === '/login') return next();
  requireAdmin(req, res, next);
});

// ── Pages ─────────────────────────────────────────────────────────────────────

router.get('/admin', (req, res) => {
  if (!isAdmin(req)) return res.send(adminLoginPage(res));
  res.send(dashboardPage(req, { tab: 'posts' }));
});

router.get('/admin/edit/:id', (req, res) => {
  const post = readData('posts.json').find(p => p.id === req.params.id);
  if (!post) return flashRedirect(req, res, ADMIN, 'Error: Post not found.');
  res.send(dashboardPage(req, { tab: 'posts', editPost: post }));
});

router.get('/admin/users', (req, res) => {
  res.send(dashboardPage(req, { tab: 'users' }));
});

// ── Login / logout ────────────────────────────────────────────────────────────

router.post('/admin/login', async (req, res) => {
  const email    = field(req, 'email').toLowerCase();
  const password = field(req, 'password', { trim: false });
  const admin    = readData('admins.json').find(a => a.email === email);
  if (!(await checkPassword(password, admin?.passwordHash))) {
    return res.send(adminLoginPage(res, 'Invalid credentials.'));
  }
  req.session.adminUser = { email: admin.email, displayName: admin.displayName };
  res.redirect(ADMIN);
});

router.post('/admin/logout', (req, res) => {
  req.session.destroy(() => res.redirect(ADMIN));
});

// ── Image upload (fetch() from the editor; CSRF token in x-csrf-token) ───────

router.post('/admin/upload', handleImageUpload);

// ── Save / delete post ────────────────────────────────────────────────────────

// Cover images: absolute http(s) URLs, or paths on this site ("/resources/...").
// Parsed with URL so malformed hosts are rejected and "/\evil.com"-style
// paths that a browser would treat as another host fail the origin check.
function isImageUrl(raw) {
  if (/\s/.test(raw)) return false;
  let url;
  try { url = new URL(raw, SITE_URL); } catch { return false; }
  if (raw.startsWith('/') && !raw.startsWith('//')) return url.origin === SITE_URL;
  return /^https?:\/\//i.test(raw) && (url.protocol === 'http:' || url.protocol === 'https:');
}

router.post('/admin/post', (req, res) => {
  const id    = field(req, 'id');
  const posts = readData('posts.json');
  const idx   = id ? posts.findIndex(p => p.id === id) : -1;

  if (id && idx === -1) return flashRedirect(req, res, ADMIN, 'Error: Post not found.');

  if (field(req, 'action') === 'delete') {
    if (idx !== -1) {
      const [removed] = posts.splice(idx, 1);
      writeData('posts.json', posts);
      // Comments are keyed by post id, which is never reused, so a failure
      // here only leaves an invisible orphan thread.
      const comments = readData('comments.json');
      if (comments[removed.id]) {
        delete comments[removed.id];
        writeData('comments.json', comments);
      }
    }
    return res.redirect(ADMIN);
  }

  const title = field(req, 'title');
  if (!title) {
    return flashRedirect(req, res, id ? `${ADMIN}/edit/${id}` : ADMIN, 'Error: Title is required.');
  }

  const back = id ? `${ADMIN}/edit/${id}` : ADMIN;

  const imageUrl = field(req, 'imageUrl');
  if (imageUrl && !isImageUrl(imageUrl)) {
    return flashRedirect(req, res, back, 'Error: Cover image must be an http(s) URL or a path starting with /.');
  }

  const slug = slugify(field(req, 'slug') || title);
  if (!slug) {
    return flashRedirect(req, res, back, 'Error: The slug (or the title, if the slug is blank) needs letters or numbers.');
  }

  const now      = new Date().toISOString();
  const admin    = req.session.adminUser;
  const pinned   = field(req, 'pinned') === 'on';
  const existing = idx !== -1 ? posts[idx] : null;
  const fields = {
    title,
    slug:      uniqueSlug(slug, posts, id || null),
    summary:   field(req, 'summary'),
    imageUrl,
    content:   field(req, 'content', { trim: false }),
    published: field(req, 'published') === 'on',
    pinned,
    // Keep the original pin time while a post stays pinned.
    pinnedAt:  pinned ? (existing?.pinned ? existing.pinnedAt : now) : null,
  };

  if (existing) {
    posts[idx] = {
      ...existing,
      ...fields,
      date:      field(req, 'date') || existing.date,
      updatedAt: now,
      updatedBy: admin.displayName,
    };
  } else {
    posts.unshift({
      id:            crypto.randomBytes(8).toString('hex'),
      ...fields,
      date:          field(req, 'date') || now.slice(0, 10),
      author:        admin.displayName,
      authorDisplay: admin.displayName,
      createdAt:     now,
    });
  }

  writeData('posts.json', posts);
  res.redirect(ADMIN);
});

// ── Delete user ───────────────────────────────────────────────────────────────

router.post('/admin/users/delete', (req, res) => {
  const userId = field(req, 'userId');
  if (userId) {
    const users = readData('users.json');
    const kept  = users.filter(u => u.id !== userId);
    if (kept.length !== users.length) {
      writeData('users.json', kept);
      flashSet(req, 'User account deleted.');
    }
  }
  res.redirect(`${ADMIN}/users`);
});

// ──────────────────────────────────────────────────────────────────────────────
// PAGE RENDERERS
// ──────────────────────────────────────────────────────────────────────────────

function adminLoginPage(res, error = '') {
  return page('Blog Admin - NT:NH', `
<div class="login-box">
  <h2>Admin Login</h2>
  ${error ? msgHtml('error', escapeHtml(error)) : ''}
  <form method="POST" action="${ADMIN}/login">${csrfField(res)}
    <p><label for="a-email">Email:</label><br>
    <input class="admin-input" id="a-email" type="email" name="email"
           autocomplete="email" required placeholder="admin@example.com" /></p>
    <p><label for="a-pw">Password:</label><br>
    <input class="admin-input" id="a-pw" type="password" name="password"
           autocomplete="current-password" required /></p>
    <button class="admin-btn" type="submit">[ LOGIN ]</button>
  </form>
  <br>
  <p class="small dim center">You can also log in via <a href="/blog/login">/blog/login</a></p>
  <br><a href="/blog">&lt; Back to blog</a>
</div>`, { noindex: true });
}

function postRow(req, p) {
  const title = p.published
    ? `<a href="/blog/post/${escapeHtml(p.slug)}" target="_blank">${escapeHtml(p.title)}</a>`
    : `<span class="dim">${escapeHtml(p.title)} [draft]</span>`;
  return `
<tr${p.pinned ? ' class="is-pinned"' : ''}>
  <td>${p.pinned ? '&#128204; ' : ''}${escapeHtml(p.date)}</td>
  <td>${title}</td>
  <td>${escapeHtml(p.authorDisplay || p.author)}</td>
  <td>${p.published ? '<span class="ok-text">Yes</span>' : '<span class="err-text">Draft</span>'}</td>
  <td>${p.pinned ? '<span class="pin-text">&#128204; Pinned</span>' : '<span class="dim">-</span>'}</td>
  <td>
    <a href="${ADMIN}/edit/${escapeHtml(p.id)}" class="admin-btn small">[Edit]</a>
    &nbsp;
    ${confirmForm(req, {
      action: `${ADMIN}/post`, confirm: 'Delete this post and its comments?',
      button: '[Delete]', buttonClass: 'admin-btn small danger',
      hidden: { id: p.id, action: 'delete' },
    })}
  </td>
</tr>`;
}

function userRow(req, u, commentCount) {
  return `
<tr>
  <td class="tiny muted">${escapeHtml(u.id.slice(0, 10))}&hellip;</td>
  <td><b>${escapeHtml(u.nickname)}</b>${u.verified ? '' : ' <span class="tiny err-text">(unverified)</span>'}</td>
  <td class="small">${escapeHtml(u.email)}</td>
  <td class="small">${new Date(u.registeredAt).toLocaleDateString('en-GB')}</td>
  <td>${commentCount}</td>
  <td>
    ${confirmForm(req, {
      action: `${ADMIN}/users/delete`, confirm: `Delete user "${u.nickname}"?`,
      button: '[Delete]', buttonClass: 'admin-btn small danger',
      hidden: { userId: u.id },
    })}
  </td>
</tr>`;
}

const TOOLBAR = [
  [['bold', '<b>B</b>', 'Bold (Ctrl+B)'], ['italic', '<i>I</i>', 'Italic (Ctrl+I)'], ['strike', '~~S~~', 'Strikethrough']],
  [['h1', 'H1', 'Heading 1'], ['h2', 'H2', 'Heading 2'], ['h3', 'H3', 'Heading 3']],
  [['ul', '&bull; List', 'Bullet list'], ['ol', '1. List', 'Numbered list'],
   ['quote', '&ldquo; Quote', 'Blockquote'], ['hr', '- HR', 'Horizontal rule']],
  [['link', '&#128279; Link', 'Hyperlink (Ctrl+K)'], ['imgurl', '&#128247; URL', 'Insert image URL'],
   ['code', '&grave;code&grave;', 'Inline code'], ['codeblock', '&#9998; Block', 'Code block'],
   ['table', '&#9776; Table', 'Table']],
];

function toolbarHtml() {
  const groups = TOOLBAR.map(group => `
    <div class="md-group">${group.map(([action, label, title]) =>
      `<button type="button" class="md-btn" title="${title}" data-md="${action}">${label}</button>`).join('')}
    </div>`);
  groups.push(`
    <div class="md-group">
      <button type="button" class="md-btn upload-btn" id="mdImgUploadBtn"
              title="Upload image and insert into post" data-pick="mdImgFileInput">&#128228; Upload Img</button>
      <input type="file" id="mdImgFileInput" accept="image/*" class="hidden-input">
    </div>`);
  return `<div class="md-toolbar" id="mdToolbar">${groups.join('\n    <div class="md-toolbar-sep"></div>')}\n  </div>`;
}

function editorHtml(req, ep) {
  const isNew = !ep.id;
  const today = new Date().toISOString().slice(0, 10);
  const val   = key => escapeHtml(ep[key] || '');
  const coverOk = !!ep.imageUrl && isImageUrl(ep.imageUrl);
  return `
<h3>${isNew ? 'New Post' : `Editing: ${val('title')}`}</h3>
<form method="POST" action="${ADMIN}/post" id="postForm"${isNew ? ' data-new="1"' : ''}>${csrfField(req)}
  ${isNew ? '' : `<input type="hidden" name="id" value="${val('id')}" />`}
  <table>
    <tr>
      <td class="col-label"><label for="titleInput">Title *</label></td>
      <td><input class="admin-input full-width" type="text" name="title" id="titleInput"
          value="${val('title')}" required /></td>
    </tr>
    <tr>
      <td><label for="slugInput">Slug</label></td>
      <td><input class="admin-input full-width" type="text" name="slug" id="slugInput"
          value="${val('slug')}" placeholder="auto-generated from title if blank" /></td>
    </tr>
    <tr>
      <td><label for="dateInput">Date</label></td>
      <td><input class="admin-input" type="date" name="date" id="dateInput"
          value="${escapeHtml(ep.date || today)}" /></td>
    </tr>
    <tr>
      <td><label for="imageUrlInput">Cover Image</label></td>
      <td>
        <div class="cover-row">
          <input class="admin-input" type="text" name="imageUrl" id="imageUrlInput"
              value="${val('imageUrl')}" placeholder="https://... or /resources/screenshots/..." />
          <button type="button" class="admin-btn small" id="coverUploadBtn" data-pick="coverFileInput">&#128247; Upload</button>
          <input type="file" id="coverFileInput" accept="image/*" class="hidden-input">
          <span class="upload-status" id="coverStatus"></span>
        </div>
        <img id="coverPreview"${coverOk ? ` src="${val('imageUrl')}"` : ''}
             class="cover-preview${coverOk ? ' show' : ''}" alt="Cover preview">
      </td>
    </tr>
    <tr>
      <td><label for="summaryInput">Summary</label></td>
      <td><input class="admin-input full-width" type="text" name="summary" id="summaryInput"
          value="${val('summary')}" maxlength="300"
          placeholder="Short description shown on the listing page" /></td>
    </tr>
    <tr>
      <td>Published</td>
      <td><label><input type="checkbox" name="published" ${ep.published ? 'checked' : ''} />
          &nbsp;Published (unchecked = draft)</label></td>
    </tr>
    <tr>
      <td>Pin</td>
      <td>
        <div class="pin-row">
          <label class="pin-label">
            <input type="checkbox" name="pinned" ${ep.pinned ? 'checked' : ''} />
            <span class="pin-icon">&#128204;</span>
            <span>Pin this post to the top of the blog</span>
          </label>
          ${ep.pinned && ep.pinnedAt ? `<span class="dim tiny">Pinned ${new Date(ep.pinnedAt).toLocaleDateString('en-GB')}</span>` : ''}
        </div>
      </td>
    </tr>
  </table>

  <br>
  <b>Content (Markdown):</b>
  ${toolbarHtml()}

  <div class="preview-wrap md-editor-wrap">
    <div>
      <div class="editor-label">Editor</div>
      <textarea name="content" id="mdEditor" rows="26" class="md-editor">${val('content')}</textarea>
    </div>
    <div>
      <div class="editor-label">Preview</div>
      <div class="preview-pane blog-entry" id="mdPreview"></div>
    </div>
  </div>

  <br>
  <button class="admin-btn" type="submit">[ ${isNew ? 'SAVE POST' : 'SAVE CHANGES'} ]</button>
  ${isNew ? '' : `&nbsp; <a href="${ADMIN}">Cancel</a>`}
</form>`;
}

function dashboardPage(req, { tab, editPost = null }) {
  const admin  = req.session.adminUser;
  const posts  = sortPosts(readData('posts.json'));
  const users  = readData('users.json');
  const counts = commentCountsByUser();

  const postRows = posts.length
    ? posts.map(p => postRow(req, p)).join('\n')
    : '<tr><td colspan="6" class="muted">No posts yet.</td></tr>';
  const userRows = users.length
    ? users.map(u => userRow(req, u, counts.get(u.id) || 0)).join('\n')
    : '<tr><td colspan="6" class="muted">No registered users yet.</td></tr>';

  const tabButton = (name, label) =>
    `<button type="button" class="admin-tab${tab === name ? ' active' : ''}" data-tab="${name}">${label}</button>`;
  const panelClass = name => `admin-panel${tab === name ? ' active' : ''}`;

  return page('Blog Admin - NT:NH', `
${topNav(req)}
<div class="admin-wrap">
  <h2>Blog Admin Panel</h2>
  <div class="admin-meta">
    Logged in as <b class="ok-text">${escapeHtml(admin.displayName)}</b>
    &nbsp;-&nbsp;
    <form method="POST" action="${ADMIN}/logout" class="inline-form">${csrfField(req)}
      <button type="submit" class="admin-btn small danger">[Logout]</button>
    </form>
    &nbsp;-&nbsp;
    <a href="/blog">View blog</a>
  </div>

  ${flashHtml(flashGet(req))}

  <div class="admin-tabs">
    ${tabButton('posts', `Posts (${posts.length})`)}
    ${tabButton('users', `Users (${users.length})`)}
  </div>

  <div class="${panelClass('posts')}" id="tab-posts">
    ${editorHtml(req, editPost || {})}
    <hr class="section-break">
    <h3>All Posts</h3>
    <table>
      <tr><th>Date</th><th>Title</th><th>Author</th><th>Published</th><th>Pinned</th><th>Actions</th></tr>
      ${postRows}
    </table>
  </div>

  <div class="${panelClass('users')}" id="tab-users">
    <h3>Registered Users</h3>
    <p class="muted small">Reader accounts used for commenting.</p>
    <table>
      <tr><th>ID</th><th>Nickname</th><th>Email</th><th>Registered</th><th>Comments</th><th>Action</th></tr>
      ${userRows}
    </table>
  </div>
</div>`, {
    scripts: ['https://cdn.jsdelivr.net/npm/marked@9/marked.min.js', '/scripts/blog-admin.js'],
    noindex: true,
  });
}

module.exports = router;
