'use strict';

// Hosting partners shown on /partners. Edit this list and restart the site.
//
// No ratings, no ranking: the page shuffles the order on every visit so no
// partner is permanently on top. Each entry:
//   name    - shown as the card heading (required)
//   url     - partner link (required); rendered with rel="sponsored"
//   banner  - optional image under /resources/partners/, shown full card width
//             at its own aspect ratio (wide strips like 850x170 work best).
//             resources/ is gitignored, so add it with `git add -f`. If the
//             file is missing, a text banner with the partner's name is shown.
//   perk    - optional { code, text }: discount code and what it gives
//   review  - Bufka's review, one string per paragraph (plain text). Leave it
//             empty and the card says the review is still being written.

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const PARTNERS = [
  {
    name: 'Wabbanode',
    url: 'https://wabbanode.com/affiliate/ntnewhorizons',
    banner: '/resources/partners/wabbanode.png',
    perk: { code: 'NTNH', text: '25% off your first month' },
    review: [
      "🔥(fire) customer support, instant replies and wonderful administration! We've been partners for a while, and I love what they're doing. Fair prices, too.",
      "Players who've used it for their own servers say it's easy to use and gives you full control over your files. The panel makes it simple to install modpacks from CurseForge or a ZIP. The one catch is no root access, so you can't run a server install script on the host. You run it on your PC and upload the files. Fine for small groups, but I haven't heard yet how it handles big player counts.",
    ],
  },
  // Sample entry kept as a template; uncomment to preview the two-card layout.
  // {
  //   name: 'ExampleHost (sample)',
  //   url: 'https://example.com/',
  //   banner: '/resources/partners/example-a.svg',
  //   perk: { code: 'NTNH10', text: '10% off forever' },
  //   review: [
  //     'SAMPLE TEXT. I ran our test server here for three months. Setup took about five minutes: pick the modpack, upload the server pack, done. Performance held up fine with eight players and a couple of big reactor builds.',
  //     'Support answered within an hour both times I asked something. The panel is a bit cluttered, and the cheapest plan is too small for NTNH late game - take at least 6 GB of RAM.',
  //   ],
  // },
];

// Drop banners whose file isn't on disk, so a missing image never shows as a
// broken <img>. Checked once at startup.
function bannerExists(src) {
  if (!src || !src.startsWith('/resources/')) return false;
  const file = path.join(ROOT, src);
  return file.startsWith(path.join(ROOT, 'resources') + path.sep) && fs.existsSync(file);
}

const partners = PARTNERS.map(p => ({
  ...p,
  banner: bannerExists(p.banner) ? p.banner : null,
  review: Array.isArray(p.review) ? p.review.filter(Boolean) : [],
}));

// A fresh random order (Fisher-Yates) for each request.
function shuffledPartners() {
  const list = partners.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

module.exports = { shuffledPartners };
