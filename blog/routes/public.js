'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// PUBLIC ROUTES — blog index, individual post pages, and comments.
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');
const crypto  = require('crypto');

const { readData, writeData } = require('../data');
const { marked } = require('../markdown');
const {
  escapeHtml, csrfField, field, sortPosts, flashGet, flashRedirect, getCurrentUser,
} = require('../helpers');
const {
  page, topNav, notFoundPage, PIN_BADGE, blogImageEl, flashHtml, confirmForm,
} = require('../render');
const { SITE_URL, SITE_NAME, OG_IMAGE } = require('../../lib/site');

const router = express.Router();

const MAX_COMMENT = 2000;

function findPublishedPost(slug) {
  return readData('posts.json').find(p => p.slug === slug && p.published) || null;
}

// The logged-in reader or admin as a commenter, or null.
function currentCommenter(req) {
  const admin = req.session?.adminUser;
  if (admin) return { id: `admin:${admin.email}`, nickname: admin.displayName, isAdmin: true };
  const user = getCurrentUser(req);
  if (user) return { id: user.id, nickname: user.nickname, isAdmin: false };
  return null;
}

const commentsUrl = slug => `/blog/post/${encodeURIComponent(slug)}#comments`;

// ── Blog index ────────────────────────────────────────────────────────────────

function postPanel(post, commentCount) {
  return `
<div class="blog-panel${post.pinned ? ' is-pinned' : ''}">
  ${post.pinned ? '<span class="pin-corner">&#128204; PINNED</span>' : ''}
  ${blogImageEl(post.imageUrl)}
  <div class="blog-desc">
    <h3>${post.pinned ? PIN_BADGE : ''}<a href="/blog/post/${escapeHtml(post.slug)}">${escapeHtml(post.title)}</a></h3>
    ${escapeHtml(post.date)} &middot; ${commentCount} comment${commentCount !== 1 ? 's' : ''}<hr>
    ${escapeHtml(post.summary || '')}
  </div>
</div>`;
}

router.get('/', (req, res) => {
  const posts    = sortPosts(readData('posts.json').filter(p => p.published));
  const comments = readData('comments.json');

  const panels = posts.length
    ? posts.map(p => postPanel(p, (comments[p.id] || []).length)).join('\n')
    : '<p class="index-empty">No posts yet - check back soon.</p>';

  res.send(page('NT:NH Dev Blog - Nuclear Tech: New Horizons Updates & Changelogs', `
${topNav(req)}
<div class="content">
  <h1 class="center">NT:NH Dev Blog</h1>
  <p>Official Nuclear Tech: New Horizons (NTNH / NT:NH) dev blog - update changelogs, sneak peeks, and devlogs.</p>
  <p>Weekly dev sneak peeks are posted here, along with modpack updates and the occasional random post.</p>
  ${flashHtml(flashGet(req))}
  ${panels}
</div>`, {
    canonical: `${SITE_URL}/blog`,
    og: { description: 'Official Nuclear Tech: New Horizons (NTNH / NT:NH) dev blog - update changelogs, sneak peeks, and devlogs.' },
  }));
});

// ── Single post + comments ────────────────────────────────────────────────────

function commentHtml(req, post, c, commenter) {
  const isOwn  = !!commenter && commenter.id === c.userId;
  const delBtn = (commenter?.isAdmin || isOwn)
    ? confirmForm(req, {
        action: `/blog/post/${escapeHtml(post.slug)}/comment/${escapeHtml(c.id)}/delete`,
        confirm: 'Delete this comment?',
        button: '[delete]',
        buttonClass: 'comment-del',
      })
    : '';
  return `
<div class="comment" id="c-${escapeHtml(c.id)}">
  ${delBtn}
  <span class="comment-nick">${escapeHtml(c.nickname)}</span>
  ${isOwn ? '<span class="comment-own">(you)</span>' : ''}
  <span class="comment-date">${new Date(c.date).toLocaleString('en-GB')}</span>
  <div class="comment-text">${escapeHtml(c.content)}</div>
</div>`;
}

function commentFormHtml(req, post, commenter) {
  if (!commenter) {
    return `<div class="comment-gate">
         <b>Want to join the discussion?</b><br>
         <a href="/blog/login">[Login]</a> &nbsp; or &nbsp;
         <a href="/blog/register">[Create a free account]</a> to leave a comment.
       </div>`;
  }
  const actor = commenter.isAdmin
    ? `<b class="ok-text">${escapeHtml(commenter.nickname)}</b> - <a href="/blog/admin">Admin panel</a>`
    : `<b class="ok-text">${escapeHtml(commenter.nickname)}</b> - <a href="/blog/profile">change nickname</a>`;
  return `<div class="comment-form">
         <hr>
         <p>Commenting as ${actor}</p>
         <form method="POST" action="/blog/post/${escapeHtml(post.slug)}/comment">${csrfField(req)}
           <textarea name="content" rows="5" maxlength="${MAX_COMMENT}"
             placeholder="Write a comment... (max ${MAX_COMMENT} characters)"></textarea>
           <button type="submit">Post Comment</button>
         </form>
       </div>`;
}

router.get('/post/:slug', (req, res) => {
  const post = findPublishedPost(req.params.slug);
  if (!post) return res.status(404).send(notFoundPage(req, 'Post not found.'));

  const commenter = currentCommenter(req);
  const comments  = readData('comments.json')[post.id] || [];
  const commentsHtml = comments.length
    ? comments.map(c => commentHtml(req, post, c, commenter)).join('\n')
    : '<p class="empty-note">No comments yet. Be the first!</p>';

  const postUrl = `${SITE_URL}/blog/post/${encodeURIComponent(post.slug)}`;
  const description = post.summary || `${post.title} - a Nuclear Tech: New Horizons (NTNH) dev blog post.`;
  const imageUrl = post.imageUrl
    ? (/^https?:\/\//i.test(post.imageUrl) ? post.imageUrl : SITE_URL + post.imageUrl)
    : OG_IMAGE;
  const postLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.date,
    dateModified: post.updatedAt || post.date,
    author: {
      '@type': 'Person',
      name: post.authorDisplay || post.author || 'NTNH Team',
    },
    image: imageUrl,
    url: postUrl,
    mainEntityOfPage: postUrl,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/resources/favicon-192.png` },
    },
  };

  res.send(page(`${post.title} - Nuclear Tech: New Horizons Blog`, `
${topNav(req)}
<div class="content">
  <h1 class="center">${post.pinned ? PIN_BADGE : ''}${escapeHtml(post.title)}</h1>
  <div class="blog-entry">
    <h3>${escapeHtml(post.authorDisplay || post.author)} - ${escapeHtml(post.date)}</h3>
    ${marked(post.content || '')}
  </div>
  <div class="comments" id="comments">
    <h3>Comments (${comments.length})</h3>
    ${flashHtml(flashGet(req))}
    ${commentsHtml}
    ${commentFormHtml(req, post, commenter)}
  </div>
  <br>
  <a class="return" href="/blog">&lt; Back to blog</a>
</div>`, {
    og: { title: post.title, description },
    canonical: postUrl,
    jsonLd: postLd,
  }));
});

// ── Add comment ───────────────────────────────────────────────────────────────

router.post('/post/:slug/comment', (req, res) => {
  const { slug } = req.params;
  const back = commentsUrl(slug);

  const commenter = currentCommenter(req);
  if (!commenter) return flashRedirect(req, res, back, 'Error: You must be logged in to post a comment.');
  const post = findPublishedPost(slug);
  if (!post) return res.status(404).send(notFoundPage(req, 'Post not found.'));

  const content = field(req, 'content');
  if (!content || content.length > MAX_COMMENT) {
    return flashRedirect(req, res, back, `Error: Comment must be 1–${MAX_COMMENT} characters.`);
  }

  const all = readData('comments.json');
  (all[post.id] ||= []).push({
    id:       crypto.randomBytes(8).toString('hex'),
    userId:   commenter.id,
    nickname: commenter.nickname,
    content,
    date:     new Date().toISOString(),
  });
  writeData('comments.json', all);

  flashRedirect(req, res, back, 'Comment posted!');
});

// ── Delete comment ────────────────────────────────────────────────────────────

router.post('/post/:slug/comment/:commentId/delete', (req, res) => {
  const { slug, commentId } = req.params;
  const back = commentsUrl(slug);

  const commenter = currentCommenter(req);
  if (!commenter) return flashRedirect(req, res, back, 'Error: Not authorised.');

  const post = findPublishedPost(slug);
  if (!post) return res.redirect(back);

  const all     = readData('comments.json');
  const list    = all[post.id] || [];
  const comment = list.find(c => c.id === commentId);
  if (!comment) return res.redirect(back);

  if (!commenter.isAdmin && commenter.id !== comment.userId) {
    return flashRedirect(req, res, back, 'Error: Not authorised to delete this comment.');
  }

  all[post.id] = list.filter(c => c.id !== commentId);
  writeData('comments.json', all);
  flashRedirect(req, res, back, 'Comment deleted.');
});

module.exports = router;
