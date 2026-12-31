'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// USER PROFILE ROUTES — profile page, nickname change, password change.
// Every route requires a reader account (requireUser sets req.user).
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');

const { readData, writeData } = require('../data');
const {
  escapeHtml, csrfField, field, checkPassword, hashPassword, flashGet, flashRedirect, requireUser,
  NICKNAME_RULE, MIN_PASSWORD, isValidNickname, isReservedNick, isNicknameTaken,
  NICK_COOLDOWN_DAYS, nickCooldownLeft, commentCountsByUser,
} = require('../helpers');
const { page, topNav, flashHtml } = require('../render');

const router = express.Router();
router.use('/profile', requireUser);

const PROFILE = '/blog/profile';

// Apply `change` to the stored record of req.user and save.
function updateUser(req, change) {
  const users  = readData('users.json');
  const stored = users.find(u => u.id === req.user.id);
  if (!stored) return false;
  change(stored);
  writeData('users.json', users);
  return true;
}

// The account vanished mid-request (deleted by an admin): log out.
function dropSession(req, res) {
  req.session.destroy(() => res.redirect('/blog/login'));
}

// ── Profile page ──────────────────────────────────────────────────────────────

function nicknameSection(req, user) {
  const left = nickCooldownLeft(user.nicknameChangedAt);
  if (left) {
    return `<div class="nick-cooldown">
         &#9203; You can change your nickname again in <b>${left}</b>.
         (Cooldown: once every ${NICK_COOLDOWN_DAYS} days)
       </div>`;
  }
  return `<form method="POST" action="${PROFILE}/nickname" class="mt-10">${csrfField(req)}
         <div class="field-group">
           <label class="field-label" for="p-nick">New nickname</label>
           <input class="auth-input" id="p-nick" type="text" name="nickname" maxlength="30"
                  value="${escapeHtml(user.nickname)}" required />
           <span class="field-hint">Letters, numbers, spaces, _ and - only.</span>
         </div>
         <button class="auth-submit" type="submit">[ CHANGE NICKNAME ]</button>
       </form>`;
}

router.get('/profile', (req, res) => {
  const user = req.user;
  const memberSince = new Date(user.registeredAt)
    .toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' });

  res.send(page('Your Profile - NT:NH Blog', `
${topNav(req)}
<div class="profile-wrap">
  <h2>Your Profile</h2>
  <hr>
  ${flashHtml(flashGet(req))}

  <p><b>Nickname:</b> &nbsp;${escapeHtml(user.nickname)}</p>
  <p><b>Email:</b> &nbsp;${escapeHtml(user.email)}</p>
  <p><b>Member since:</b> &nbsp;${memberSince}</p>
  <p class="mt-10">
    <span class="profile-stat">Comments posted: ${commentCountsByUser().get(user.id) || 0}</span>
  </p>

  <div class="profile-section">
    <h3>Change Nickname</h3>
    <p class="muted small">Nicknames can be changed once every ${NICK_COOLDOWN_DAYS} days.</p>
    ${nicknameSection(req, user)}
  </div>

  <div class="profile-section">
    <h3>Change Password</h3>
    <form method="POST" action="${PROFILE}/password">${csrfField(req)}
      <div class="field-group">
        <label class="field-label" for="p-cur">Current password</label>
        <input class="auth-input" id="p-cur" type="password" name="currentPassword"
               autocomplete="current-password" required />
      </div>
      <div class="field-group">
        <label class="field-label" for="p-new">New password</label>
        <input class="auth-input" id="p-new" type="password" name="newPassword"
               autocomplete="new-password" minlength="${MIN_PASSWORD}" required
               placeholder="At least ${MIN_PASSWORD} characters" />
      </div>
      <div class="field-group">
        <label class="field-label" for="p-new2">Confirm new password</label>
        <input class="auth-input" id="p-new2" type="password" name="newPassword2"
               autocomplete="new-password" required />
      </div>
      <button class="auth-submit" type="submit">[ CHANGE PASSWORD ]</button>
    </form>
  </div>

  <br>
  <a href="/blog" class="return">&lt; Back to blog</a>
</div>`, { noindex: true }));
});

// ── Change nickname ───────────────────────────────────────────────────────────

router.post('/profile/nickname', (req, res) => {
  const newNick = field(req, 'nickname');
  const fail = msg => flashRedirect(req, res, PROFILE, `Error: ${msg}`);

  if (!isValidNickname(newNick)) return fail(NICKNAME_RULE);
  const left = nickCooldownLeft(req.user.nicknameChangedAt);
  if (left) return fail(`Nickname cooldown active - try again in ${left}.`);
  if (isReservedNick(newNick, readData('admins.json'))) return fail('That nickname is reserved.');
  if (isNicknameTaken(newNick, readData('users.json'), req.user.id)) return fail('That nickname is already taken.');

  const saved = updateUser(req, u => {
    u.nickname          = newNick;
    u.nicknameChangedAt = new Date().toISOString();
  });
  if (!saved) return dropSession(req, res);
  flashRedirect(req, res, PROFILE,
    `Nickname changed to "${newNick}". Next change available in ${NICK_COOLDOWN_DAYS} days.`);
});

// ── Change password ───────────────────────────────────────────────────────────

router.post('/profile/password', async (req, res) => {
  const current = field(req, 'currentPassword', { trim: false });
  const next    = field(req, 'newPassword',     { trim: false });
  const next2   = field(req, 'newPassword2',    { trim: false });
  const fail = msg => flashRedirect(req, res, PROFILE, `Error: ${msg}`);

  if (!current)                   return fail('Current password is required.');
  if (next.length < MIN_PASSWORD) return fail(`New password must be at least ${MIN_PASSWORD} characters.`);
  if (next !== next2)             return fail('New passwords do not match.');
  if (!(await checkPassword(current, req.user.passwordHash))) return fail('Current password is incorrect.');

  const passwordHash = await hashPassword(next);
  if (!updateUser(req, u => { u.passwordHash = passwordHash; })) return dropSession(req, res);
  flashRedirect(req, res, PROFILE, 'Password changed successfully.');
});

module.exports = router;
