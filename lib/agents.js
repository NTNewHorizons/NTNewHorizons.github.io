'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// Agent-discovery middleware:
//   linkHeaders         RFC 8288 Link header pointing at /.well-known/* docs
//   markdownForAgents   `Accept: text/markdown` → rendered pages as Markdown
// ──────────────────────────────────────────────────────────────────────────────

const TurndownService = require('turndown');

const LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/agent-card.json>; rel="http://a2a-protocol.org/rel/agent-card"',
  '</.well-known/agent-skills/index.json>; rel="http://agentskills.io/rel/skills-index"',
  '</.well-known/mcp/server-card.json>; rel="http://modelcontextprotocol.io/rel/server-card"',
  '</auth.md>; rel="http://workos.com/auth-md"',
  '</sitemap.xml>; rel="sitemap"',
  '</.well-known/oauth-protected-resource>; rel="http://oauth.net/rel/protected-resource"',
].join(', ');

function linkHeaders(req, res, next) {
  res.set('Link', LINK_HEADER);
  next();
}

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });

// Wraps res.render for clients that prefer Markdown over HTML. Only EJS pages
// are converted; the blog sends raw HTML and is unaffected.
function markdownForAgents(req, res, next) {
  if (req.accepts(['text/html', 'text/markdown']) !== 'text/markdown') return next();

  const render = res.render.bind(res);
  res.render = (view, options, done) => {
    if (typeof options === 'function') { done = options; options = {}; }
    return render(view, options, done || ((err, html) => {
      if (err) return next(err);
      res.type('text/markdown').set('X-Markdown-Tokens', 'turndown').send(turndown.turndown(html));
    }));
  };
  next();
}

module.exports = { linkHeaders, markdownForAgents };
