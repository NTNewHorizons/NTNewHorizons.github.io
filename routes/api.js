'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// /api/* — server-side proxies, so API keys stay hidden and browsers don't hit
// third-party rate limits.
//   /api/moddex/reviews            ModDex reviews (needs MODDEX_API_KEY)
//   /api/github/releases           NTNH releases         (5 min cache)
//   /api/github/server-releases    NTNH-Server releases  (5 min cache)
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');

const router = express.Router();

const USER_AGENT = 'NTNewHorizons-website/1.0';

async function fetchJson(url, headers) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${new URL(url).host} ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

// ── ModDex reviews: every page, then only well-rated reviews with text ───────

const MODDEX_REVIEWS = 'https://moddex.gg/api/v1/modpacks/ntnewhorizons/reviews';
const MIN_RATING = 3.5;

router.get('/moddex/reviews', async (req, res) => {
  const token = process.env.MODDEX_API_KEY;
  if (!token) return res.status(500).json({ error: 'MODDEX_API_KEY not configured' });

  try {
    const reviews = [];
    for (let page = 1, lastPage = 1; page <= lastPage; page++) {
      const url = new URL(MODDEX_REVIEWS);
      url.searchParams.set('page', page);
      url.searchParams.set('per_page', 50);
      const data = await fetchJson(url.toString(), {
        'Authorization':   `Bearer ${token}`,
        'User-Agent':      `${USER_AGENT} (review-proxy)`,
        'Accept-Language': 'en-US,en;q=0.9',
      });
      if (data.data) reviews.push(...data.data);
      if (data.meta) lastPage = data.meta.last_page;
    }
    res.json({ data: reviews.filter(r => r.rating >= MIN_RATING && r.content) });
  } catch (err) {
    console.error('ModDex proxy error:', err.message);
    res.status(502).json({ error: 'Failed to fetch reviews' });
  }
});

// ── GitHub releases (cached; stale cache is served if GitHub fails) ──────────

const CACHE_TTL_MS = 5 * 60 * 1000;

function releasesClient(repo) {
  let cache = { data: null, fetchedAt: 0 };

  async function load() {
    if (cache.data && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.data;

    const headers = { 'User-Agent': `${USER_AGENT} (release-proxy)` };
    const token = process.env.GITHUB_API_KEY || process.env.GITHUB_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;

    try {
      const data = await fetchJson(`https://api.github.com/repos/${repo}/releases?per_page=100`, headers);
      cache = { data, fetchedAt: Date.now() };
      return data;
    } catch (err) {
      if (cache.data) {
        console.error(`GitHub releases refresh failed (${repo}), using cache:`, err.message);
        return cache.data;
      }
      throw err;
    }
  }

  async function handler(req, res) {
    try {
      res.json(await load());
    } catch (err) {
      console.error(`GitHub releases proxy error (${repo}):`, err.message);
      res.status(502).json({ error: 'Failed to fetch releases' });
    }
  }

  return { load, handler };
}

const packReleases = releasesClient('NTNewHorizons/NTNH');
const serverReleases = releasesClient('NTNewHorizons/NTNH-Server');

router.get('/github/releases',        packReleases.handler);
router.get('/github/server-releases', serverReleases.handler);

module.exports = router;
module.exports.loadReleases = packReleases.load;
