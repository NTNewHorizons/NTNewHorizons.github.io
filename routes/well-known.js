'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// /.well-known/* — agent / API discovery metadata. All placeholder: the site
// has no real OAuth; accounts are the blog's email + password logins.
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');
const { SITE_URL, GITHUB_ORG } = require('../lib/site');

const router = express.Router();

const json = (type, body) => (req, res) => res.type(type).json(body);

// RFC 9727 API catalog
router.get('/api-catalog', json('application/linkset+json', {
  linkset: [
    {
      anchor: `${SITE_URL}/`,
      'service-desc': [{ href: GITHUB_ORG, type: 'text/html' }],
      'service-doc': [
        { href: `${SITE_URL}/guide`, type: 'text/html' },
        { href: `${SITE_URL}/about`, type: 'text/html' },
      ],
      status: [{ href: `${GITHUB_ORG}/NTNH/commits`, type: 'text/html' }],
    },
    {
      anchor: `${SITE_URL}/blog`,
      'service-doc': [{ href: `${SITE_URL}/blog`, type: 'text/html' }],
    },
  ],
}));

// Agent Skills discovery index (sha256 is the hash of an empty body).
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
router.get('/agent-skills/index.json', json('application/json', {
  $schema: 'https://agentskills.io/schemas/skills-index.json',
  skills: [
    { name: 'ntnewhorizons-navigate', type: 'action', description: 'Navigate pages on the NTNewHorizons website',
      url: `${SITE_URL}/`, sha256: EMPTY_SHA256 },
    { name: 'ntnewhorizons-blog', type: 'action', description: 'Read blog posts on NTNewHorizons',
      url: `${SITE_URL}/blog`, sha256: EMPTY_SHA256 },
  ],
}));

// MCP server card (SEP-1649)
router.get('/mcp/server-card.json', json('application/json', {
  serverInfo: { name: 'NTNewHorizons', version: '1.0.0' },
  transport:  { type: 'http', endpoint: SITE_URL },
  capabilities: { resources: {}, prompts: {}, tools: {} },
}));

// A2A agent card
const skill = (id, name, description, tags, examples, outputModes = ['text/plain']) =>
  ({ id, name, description, tags, examples, inputModes: ['text/plain'], outputModes });

router.get('/agent-card.json', json('application/a2a+json', {
  name: 'NTNewHorizons',
  description: 'The public website for the Nuclear Tech: New Horizons Minecraft modpack. Provides modpack downloads, getting-started guide, blog, story, and community server discovery.',
  supportedInterfaces: [{
    url: `${SITE_URL}/.well-known/agent-skills/index.json`,
    protocolBinding: 'HTTP+JSON',
    protocolVersion: '1.0',
  }],
  provider: { organization: 'NTNewHorizons Community', url: GITHUB_ORG },
  version: '1.0.0',
  documentationUrl: `${SITE_URL}/guide`,
  capabilities: { streaming: false, pushNotifications: false },
  securitySchemes: {},
  security: [],
  defaultInputModes: ['text/plain'],
  defaultOutputModes: ['text/plain', 'application/json'],
  skills: [
    skill('modpack-guide', 'Modpack Guidance',
      'Provides installation instructions, getting-started guide, and answers about the NT:NH modpack progression.',
      ['minecraft', 'modpack', 'guide', 'ntnh'], ['How do I install NTNH?', 'What are the tech tiers?']),
    skill('modpack-download', 'Download Information',
      'Provides download links and availability for the NT:NH modpack client and server files.',
      ['download', 'release', 'client', 'server'], ['Where can I download the latest release?']),
    skill('blog', 'Blog Reading',
      'Reads and summarizes blog posts about NT:NH development progress.',
      ['blog', 'news', 'development'], ['What are the latest blog posts?']),
    skill('community-servers', 'Community Servers',
      'Lists official community multiplayer servers for NT:NH.',
      ['servers', 'multiplayer', 'community'], ['What multiplayer servers are available?'],
      ['text/plain', 'application/json']),
  ],
}));

// OIDC discovery + OAuth authorization server (RFC 8414): placeholders that
// point agents at the blog login.
const authServerBase = {
  issuer: SITE_URL,
  authorization_endpoint: `${SITE_URL}/blog/login`,
  token_endpoint: '',
  jwks_uri: '',
  scopes_supported: [],
  response_types_supported: [],
  grant_types_supported: [],
};

router.get('/openid-configuration', json('application/json', {
  ...authServerBase,
  subject_types_supported: [],
  id_token_signing_alg_values_supported: [],
  claims_supported: [],
}));

router.get('/oauth-authorization-server', json('application/json', {
  ...authServerBase,
  code_challenge_methods_supported: [],
  token_endpoint_auth_methods_supported: [],
  agent_auth: {
    skill: 'auth-md',
    register_uri: `${SITE_URL}/blog/register`,
    identity_types_supported: ['identity_assertion'],
    identity_assertion: {
      assertion_types_supported: ['verified_email', 'urn:ietf:params:oauth:token-type:id-jag'],
      credential_types_supported: ['password'],
      claim_uri: `${SITE_URL}/blog/login`,
      revocation_uri: `${SITE_URL}/blog/user/logout`,
    },
    events_supported: ['revocation'],
  },
}));

// OAuth protected resource (RFC 9728)
router.get('/oauth-protected-resource', json('application/json', {
  resource: SITE_URL,
  authorization_servers: [SITE_URL],
  scopes_supported: [],
  bearer_methods_supported: ['header'],
}));

module.exports = router;
