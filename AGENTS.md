# AGENTS.md - NTNewHorizons.github.io

Public website for **Nuclear Tech: New Horizons** Minecraft modpack.  
Node.js/Express 5 + EJS. **No build, lint, typecheck, test, or format tooling.** No opencode config files exist.

## Commands

```sh
npm start                              # node server.js (port 3000)
pm2 restart ntnewHorizons              # production restart
node scripts/add-admin.js              # interactive; password visible; new logins use it at once, restart to end existing admin sessions
node scripts/add-dns-aid.js            # prints DNS-AID SVCB/HTTPS records for zone publish
npm test                               # just echoes "Error: no test specified" - no real tests
```

## Architecture

| Layer | Notes |
|---|---|
| `server.js` | Wiring only (~140 lines): session, rate limits, agent middleware, then `/api`, `/blog`, EJS pages, `/.well-known`, puzzle page, allowlisted static files, 404. `trust proxy` for nginx. |
| `routes/api.js` | `/api/*` proxies (ModDex reviews, GitHub releases). |
| `routes/well-known.js` | `/.well-known/*` JSON metadata. |
| `lib/agents.js` | Link-header and Markdown-for-Agents middleware. |
| `lib/site.js` | Shared constants (`SITE_URL`, Discord/GitHub links, OG image, `SOCIAL_LINKS` for JSON-LD). |
| `lib/releases.js` | Server-side HTML for the `/download` version history. Mirrors `buildRelease` in `scripts/download-script.js`, change both. |
| `views/*.ejs` | Every page uses `partials/head.ejs` (meta/OG/CSS; params `title`, `description`, `path`, `styles`, optional `keywords`/`author`/`fonts`/`noindex`/`jsonLd`; also emits canonical and JSON-LD) + `partials/header.ejs` + `partials/footer.ejs` (`scripts` param = page scripts, loaded after `site.js` and `webmcp.js`). |
| `styles/` | `shared-styles.css` global (incl. utility classes such as `.text-orange`, `.justify-center`, `.section-compact` at the end); `{page}-styles.css` per page; `blog-styles.css` for `/blog`. |
| `scripts/` | Browser JS, no bundler. `site.js` = shared (footer year, `.reveal` fade-in, dismissible banners; in-page links scroll natively via CSS `scroll-behavior`/`scroll-margin-top`). Per page: `index-background.js` (background video rotation + `window.whenYouTubeReady` API loader, loaded early in `index.ejs`), `index-script.js`, `guide-script.js`, `download-script.js`, `partners-script.js`, `404-script.js`. Blog: `blog.js` (data-confirm forms), `blog-admin.js` (editor). CLI tools: `add-admin.js`, `add-dns-aid.js`. |
| `resources/` | Gitignored (but favicons, `og-image.png`, `hero-title.webp`, screenshots, background videos are tracked; new ones need a `!` line in `.gitignore`). Blog uploads go to `resources/blog-uploads/`. `hero-title.png` / `blackhole_poster.jpg` exist only on the server. |
| `blog-data/` | JSON flat files (+ `migrations.json`, comment backup), whole folder gitignored; never served. |

No page uses inline `<script>`, `on*=` handlers or `<style>` blocks, so a strict CSP works. Keep it that way: put behaviour in `scripts/` and styles in `styles/`.

## Routes

| Path | Handler |
|---|---|
| `/`, `/about`, `/guide`, `/privacy-policy`, `/terms-of-service` | `views/<name>.ejs` (list in `PAGES` in server.js) |
| `/download` | `views/download.ejs`, latest release and changelog rendered server-side from the cached GitHub releases. |
| `/sitemap.xml` | Generated in `server.js` from public pages + published posts. **Add new public pages there.** |
| `/index`, `www.` host | 301 to `/` and to the apex domain. |
| `/partners` | `views/partners.ejs`; data in `lib/partners.js` (name, url, optional banner in `resources/partners/`, perk code, review paragraphs). No ratings; order shuffled per request. Restart after editing. |
| `/blog/*` | `blog/router.js` - thin assembler mounting `blog/routes/*`. **Raw HTML generation, NOT EJS** |
| `/api/moddex/reviews` | Proxy → ModDex API (paginates all pages, keeps rating ≥ 3.5 with text). Requires `MODDEX_API_KEY`. |
| `/api/github/releases`, `/api/github/server-releases` | Cached (5 min) proxies → GitHub releases of `NTNH` and `NTNH-Server`. Used by the download page. Optional `GITHUB_API_KEY`/`GITHUB_TOKEN`. |
| `/.well-known/*` | `routes/well-known.js`. All placeholder/mock - no real OAuth. |
| `/auth.md` | Static file (agent registration docs on site root). |
| `/42_4C_??` (linked as `/42_4C_%3F%3F`) | Standalone static puzzle page (no EJS, no header). File is `42_4C_QQ.html` (`?` is invalid in Windows filenames); `server.js` maps the URL to it. |
| `/styles/*`, `/scripts/*`, `/resources/*`, allowlisted root files | Static (see Security). |
| 404 | `views/404.ejs` |

## Environment Variables

| Variable | Required | Notes |
|---|---|---|
| `SESSION_SECRET` | Yes (dev fallback) | Dev fallback: `'ntnh-blog-change-this-secret-in-prod'` |
| `MODDEX_API_KEY` | Yes | Bearer token for ModDex API (reviews proxy) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | No | Blog verification emails. Without them new accounts stay unverified. |
| `GITHUB_API_KEY` / `GITHUB_TOKEN` | No | Raises the GitHub API rate limit for the releases proxy. |

## Blog subsystem (`blog/`)

**NOT EJS** - generates raw HTML strings. Modules:

| File | Contents |
|---|---|
| `router.js` | Thin assembler: mounts the four `routes/*` sub-routers + catch-all 404. |
| `routes/public.js` | Blog index, post pages, add/delete comments. |
| `routes/auth.js` | Register, login (users and admins), logout, email verification, resend (form on GET, sends on POST only). |
| `routes/profile.js` | Profile page, nickname change (7-day cooldown), password change. Guarded by `requireUser`. |
| `routes/admin.js` | Admin login, dashboard (posts+users tabs), post editor, image upload, delete post/user. Everything but the login form is guarded by `requireAdmin`. |
| `render.js` | `page(title, body, { og, scripts })` shell, `topNav(req)`, `authPage`, `notFoundPage`, `confirmForm` (POST form with `data-confirm`), `flashHtml`, `msgHtml`. |
| `helpers.js` | `escapeHtml`, `csrfField`, `field(req, name)` (string form field), slugs, guards (`requireUser` sets `req.user`; `requireAdmin`), flash (`flashSet`/`flashGet`/`flashRedirect`), validation, Resend email, nickname cooldown, `sortPosts` (pinned-first), `commentCountsByUser`. |
| `data.js` | `readData(file)` / `writeData(file, data)` over `blog-data/`; read from disk on every call. |
| `uploads.js` | multer (8 MB, jpg/png/gif/webp) + magic-byte check; `handleImageUpload` route handler; files in `resources/blog-uploads/`. |
| `markdown.js` | Single place where server-side `marked` is configured (`gfm`, `breaks`). The admin preview and download page load `marked@9` from jsDelivr. |

Other notes:
- **Session** - shares `express-session` with main Express app.
- **Storage** - JSON flat files in `blog-data/` (`posts.json`, `admins.json`, `users.json`, `comments.json`), all gitignored. Comments are keyed by **post id** (`{ [postId]: Comment[] }`), so renaming a slug never touches them; deleting a post deletes its thread. Older slug-keyed data is converted **once** at startup by `blog/data.js`, with progress in `blog-data/migrations.json` (`started` → `done`) and the original kept as `blog-data/comments.slug-keyed.bak.json`. All inputs are validated first; if the marker, comments or `posts.json` is unreadable, `posts.json` is empty while comments exist, a backup exists without a marker, or `comments.json` changed after a half-finished run, the migration is skipped with a `[blog] Comment migration skipped` log line, nothing is changed and the site still starts - fix the cause and restart. Threads whose slug matched no post become `legacy:<slug>` (never displayed).
  - **Backup exists but `migrations.json` has no `comments-by-post-id` record:** check `comments.json`. If its keys are post **slugs** that match `posts.json` (it was never converted), delete the backup and restart. Do **not** copy the backup over `comments.json`, and don't edit `migrations.json` by hand.
  - **Rolling back to slug-keyed code:** first copy the current `comments.json` somewhere safe, then move the backup over `comments.json` and delete `blog-data/migrations.json` (it only records this migration). Then a later upgrade converts the file again on its first start; leaving `done` in the marker would skip that and hide every thread. The backup is the pre-migration state: comments posted or deleted since then are lost by the restore.
  - Writes go through a temp file + rename (atomic).
- Flash messages are plain text (escaped); an `Error`/`Info` prefix picks the colour.
- Blog posts are Markdown, rendered via `marked`. Cover image URLs must be http(s) or a `/` path (checked on save and in the editor preview).
- Auth: email + bcryptjs. Admin panel at `/blog/admin`. Email verification via Resend (optional; without Resend, accounts are stored unverified and an admin must set `verified: true` in `users.json` - there is no UI for it; the admin users tab marks unverified accounts).

## Security hardening

- **nginx** (`/etc/nginx/sites-enabled/ntnewhorizons`) adds: CSP (default-src 'self'; allows cdn.jsdelivr.net scripts, cdnjs/fonts.googleapis styles, fonts.gstatic, YouTube embeds), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HSTS (max-age=31536000, no includeSubDomains), `Referrer-Policy: strict-origin-when-cross-origin`. The home page also loads `https://www.youtube.com/iframe_api`; if the CSP doesn't allow it, the YouTube backgrounds fall back to the black-hole video and the trailer plays at default volume.
- **NODE_ENV=production** in `ecosystem.config.js` + `deploy.sh` (`NODE_ENV=production pm2 restart ... --update-env`) — flips session cookie to `secure`, disables Express dev stack traces.
- Static files are an **allowlist** in `server.js`: the `styles/`, `scripts/`, `resources/` folders plus `PUBLIC_ROOT_FILES` (robots.txt, splash.txt, servers.json, auth.md, AGENTS.md, README.md and the two easter eggs). Nothing else in the project root is served. **A new public root file must be added to `PUBLIC_ROOT_FILES`.**
- Blog uploads: **SVG is rejected** (stored-XSS vector), and file content is validated against magic bytes (`isRealImage` in `blog/uploads.js`).
- Login compares against a real dummy bcrypt hash when the email is unknown (equal timing).
- **CSRF**: `lusca.csrf()` mounted on `/blog` only (session-stored secret; main pages set no cookie). Every blog POST form includes `${csrfField(req)}` (or uses `confirmForm`, which does); admin image uploads send the token in the `x-csrf-token` header (multipart is parsed after the check). New POST forms **must** include `csrfField`.
- **Rate limiting**: `express-rate-limit` - global 3000 req / 15 min per IP, plus 20 / 15 min on POST `/blog/login`, `/blog/register`, `/blog/admin/login`, `/blog/resend-verification`. fail2ban `ntnh-login` jail still covers blog login at nginx.

## Agent discovery features

- **Link headers** (RFC 8288) on every response - `lib/agents.js`.
- **Markdown for Agents** - if `Accept: text/markdown` wins, `res.render` output converts via `turndown` (EJS pages only) - `lib/agents.js`.
- **`.well-known/` endpoints** - api-catalog (RFC 9727), agent-card (A2A), agent-skills index, MCP server card, OIDC config, OAuth AS (RFC 8414), OAuth PR (RFC 9728) - `routes/well-known.js`. **All placeholder metadata** - the site does not have real OAuth.
- **`robots.txt`** - includes `Content-Signal: ai-train=yes, search=yes, ai-input=yes`.
- **`auth.md`** - at site root, documents registration endpoint and credential use for agents.
- **WebMCP** - `scripts/webmcp.js` calls `navigator.modelContext.provideContext()` with navigate/search/guide/discord tools. Loaded on every EJS page from the footer partial.

## Gotchas

- **Joke cookie banner on non-blog pages** - Accept opens the Wikipedia Cookie page, Decline the Wikipedia Diabetes page. Close/X dismisses it for good (localStorage). The site uses no tracking cookies (only a strictly necessary session cookie on the blog).
- `views/about.ejs` passes a base64-encoded message as the `author` meta.
- `gooners.webm` and `guess_what.jpg` in the root are easter eggs reached by direct URL - not dead files.
- The guide FAQ exists twice in `views/guide.ejs`: visible HTML and `faqLd` (JSON-LD). Change both.
- `README.md` is intentionally crude - not a documentation gap.
- `add-admin.js` password is visible during input, and it reads the terminal interactively (piped input loses lines).
- Express session cookie: `secure: true` (when `NODE_ENV=production`), `httpOnly: true`, `sameSite: 'lax'`, 1-day expiry.

## Deployment

Production under PM2 via `deploy.sh`:
```
git pull --ff-only origin main → npm install --omit=dev → pm2 restart ntnewHorizons
```
Deploy path: `/home/bufka/site`. **No CI/CD.**

## Multiplayer servers

`servers.json` lists community servers. No site code reads it; it is served as a static file (`/servers.json`). The home page's server info is written directly in `views/index.ejs`.
