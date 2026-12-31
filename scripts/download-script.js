// Configure marked
marked.setOptions({ breaks: true, gfm: true });

const RELEASES_PAGE = 'https://github.com/NTNewHorizons/NTNH/releases';

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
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
    year: 'numeric', month: 'long', day: 'numeric'
  });
}

function newestFirst(releases) {
  return releases
    .filter(r => !r.draft)
    .sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
}

// Point a card link at a concrete asset and show version + size in its label.
function wireLink(link, asset, tag) {
  if (!asset) return;
  link.href = asset.browser_download_url;
  link.title = asset.name;
  const label = link.querySelector('[data-label]');
  if (!label) return;
  const java = link.dataset.java ? ` for Java ${link.dataset.java}` : '';
  const base = `${label.dataset.text || 'Latest'} (${tag})${java}`;
  label.innerHTML = `${escapeHtml(base)} <span class="dl-link-size">${formatBytes(asset.size)}</span>`;
}

// ── Latest release → card links ─────────────────────────────
function applyLatest(latest) {
  if (!latest) return;

  document.querySelectorAll('[data-asset]').forEach(link => {
    const key = link.dataset.asset.toLowerCase();
    const asset = latest.assets?.find(a => a.name.toLowerCase().includes(`-${key}.`));
    wireLink(link, asset, latest.tag_name);
  });

  document.getElementById('latestVersion').textContent = latest.name || latest.tag_name;
  document.getElementById('latestDate').textContent = formatDate(latest.published_at);
  document.getElementById('latestBadge').hidden = false;
}

async function loadServerRelease() {
  try {
    const res = await fetch('/api/github/server-releases');
    if (!res.ok) throw new Error(`Server releases API error ${res.status}`);
    const latest = newestFirst(await res.json()).find(r => !r.prerelease);
    if (!latest) return;
    const asset = latest.assets?.find(a => /\.zip$/i.test(a.name));
    document.querySelectorAll('[data-server-asset]').forEach(link => wireLink(link, asset, latest.tag_name));
  } catch (err) {
    // Fallback href already points at the server releases page
    console.error(err);
  }
}

// ── Version history ─────────────────────────────────────────
function buildRelease(release, isLatest) {
  const el = document.createElement('details');
  el.className = 'dl-release';
  el.dataset.prerelease = release.prerelease ? '1' : '0';
  if (isLatest) el.open = true;

  const tags = [
    isLatest ? '<span class="dl-pill">Latest</span>' : '',
    release.prerelease ? '<span class="dl-pill dl-pill-muted">Pre-release</span>' : ''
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

  el.innerHTML = `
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
    </div>`;

  return el;
}

function applyPrereleaseFilter() {
  const show = document.getElementById('showPrereleases').checked;
  document.querySelectorAll('.dl-release[data-prerelease="1"]').forEach(el => {
    el.hidden = !show;
  });
}

// Latest release, embedded when the server already rendered the history.
function embeddedReleases() {
  const el = document.getElementById('releasesData');
  if (!el) return null;
  try {
    const data = JSON.parse(el.textContent);
    return Array.isArray(data) && data.length ? data : null;
  } catch (err) {
    return null;
  }
}

async function loadReleases() {
  const container = document.getElementById('releasesContainer');
  const loading   = document.getElementById('loadingState');
  const error     = document.getElementById('errorState');

  try {
    const preloaded = embeddedReleases();
    let raw;
    if (preloaded) {
      raw = preloaded;
    } else {
      // Fetch via server-side proxy to avoid GitHub API rate limits
      const res = await fetch('/api/github/releases');
      if (!res.ok) throw new Error(`Releases API error ${res.status}`);
      raw = await res.json();
    }
    const releases = newestFirst(raw);
    const latest = releases.find(r => !r.prerelease);

    loading.hidden = true;
    applyLatest(latest);

    if (!preloaded) {
      if (!releases.length) {
        container.innerHTML = `<p class="state-center"><i class="fas fa-inbox"></i>No releases found. Check <a href="${RELEASES_PAGE}" target="_blank" rel="noopener noreferrer">GitHub</a>.</p>`;
        return;
      }

      container.innerHTML = '';
      releases.forEach(r => container.appendChild(buildRelease(r, r === latest)));
    }
    applyPrereleaseFilter();
  } catch (err) {
    console.error(err);
    loading.hidden = true;
    error.hidden = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('showPrereleases').addEventListener('change', applyPrereleaseFilter);
  loadReleases();
  loadServerRelease();
});
