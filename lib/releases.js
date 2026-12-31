'use strict';

// Server-side renderer for the /download release history. Mirrors the markup in
// scripts/download-script.js so crawlers get the changelog without JS.

const { marked } = require('../blog/markdown');

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function formatBytes(bytes, decimals = 1) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(decimals)) + ' ' + sizes[i];
}

function formatDate(isoStr) {
  return new Date(isoStr).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });
}

function newestFirst(releases) {
  return releases
    .filter(r => !r.draft)
    .sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
}

function buildReleaseHtml(release, isLatest) {
  const tags = [
    isLatest ? '<span class="dl-pill">Latest</span>' : '',
    release.prerelease ? '<span class="dl-pill dl-pill-muted">Pre-release</span>' : '',
  ].join('');

  const bodyHtml = release.body
    ? marked.parse(release.body)
    : '<p class="dl-muted">No release notes provided.</p>';

  const assetsHtml = release.assets?.length
    ? release.assets.map(a => `
        <a href="${escapeHtml(a.browser_download_url)}" target="_blank" rel="noopener noreferrer" class="asset-item">
          <i class="fas fa-file-arrow-down"></i>
          <span class="asset-name" title="${escapeHtml(a.name)}">${escapeHtml(a.name)}</span>
          <span class="asset-size">${formatBytes(a.size)}</span>
        </a>`).join('')
    : '<p class="dl-muted">No assets attached.</p>';

  return `
<details class="dl-release" data-prerelease="${release.prerelease ? '1' : '0'}"${isLatest ? ' open' : ''}>
  <summary>
    <i class="fas fa-chevron-right dl-release-chevron" aria-hidden="true"></i>
    <span class="dl-release-name">${escapeHtml(release.name || release.tag_name)}</span>
    <span class="dl-release-tags">${tags}</span>
    <span class="dl-release-date">${formatDate(release.published_at)}</span>
  </summary>
  <div class="dl-release-content">
    <div class="assets-grid">${assetsHtml}</div>
    <div class="release-body markdown-body">${bodyHtml}</div>
    <a href="${escapeHtml(release.html_url)}" target="_blank" rel="noopener noreferrer" class="release-btn release-btn-ghost">
      <i class="fab fa-github"></i> View on GitHub
    </a>
  </div>
</details>`;
}

function renderReleasesHtml(releases) {
  const sorted = newestFirst(releases);
  const latest = sorted.find(r => !r.prerelease);
  return sorted.map(r => buildReleaseHtml(r, r === latest)).join('');
}

module.exports = { escapeHtml, formatBytes, formatDate, newestFirst, renderReleasesHtml };
