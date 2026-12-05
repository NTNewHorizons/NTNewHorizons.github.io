'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// USER AUTH ROUTES — registration, login, logout, and email verification.
// Admins can also log in here (by email); see routes/admin.js for their panel.
// ──────────────────────────────────────────────────────────────────────────────

const express = require('express');
const crypto  = require('crypto');
const bcrypt  = require('bcryptjs');

const { readData, writeData } = require('../data');
const {
  csrfField, field, flashGet, flashSet, flashRedirect, isUser, isAdmin,
  NICKNAME_RULE, MIN_PASSWORD, isValidEmail, hasEmailDomain, isValidNickname,
  isReservedNick, isNicknameTaken,
  emailConfigured, verificationExpiry, sendVerificationEmail,
} = require('../helpers');
const { authPage, flashHtml, msgHtml } = require('../render');

const router = express.Router();

const BCRYPT_COST = 12;
// Compared against when the email is unknown, so a miss costs as much time
// as a wrong password and doesn't reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COST);

const newToken = () => crypto.randomBytes(32).toString('hex');

// Logged-in visitors don't need the login/register pages.
function redirectIfLoggedIn(req, res, next) {
  if (isUser(req) || isAdmin(req)) return res.redirect('/blog');
  next();
}

// ── Register ──────────────────────────────────────────────────────────────────

router.get('/register', redirectIfLoggedIn, (req, res) => {
  res.send(authPage(req, 'Create Account', `
  ${flashHtml(flashGet(req))}
  <form method="POST" action="/blog/register" autocomplete="on">${csrfField(req)}
    <div class="field-group">
      <label class="field-label" for="r-email">Email address</label>
      <input class="auth-input" id="r-email" type="email" name="email"
             maxlength="200" autocomplete="email" required placeholder="you@example.com" />
      <span class="field-hint">Used to log in. Never shown publicly.</span>
    </div>
    <div class="field-group">
      <label class="field-label" for="r-nick">Nickname</label>
      <input class="auth-input" id="r-nick" type="text" name="nickname"
             maxlength="30" autocomplete="username" required placeholder="CoolPlayer123" />
      <span class="field-hint">Your public display name (1&ndash;30 chars, letters / numbers / spaces / _ -).</span>
    </div>
    <div class="field-group">
      <label class="field-label" for="r-pw">Password</label>
      <input class="auth-input" id="r-pw" type="password" name="password" minlength="${MIN_PASSWORD}"
             autocomplete="new-password" required placeholder="At least ${MIN_PASSWORD} characters" />
    </div>
    <div class="field-group">
      <label class="field-label" for="r-pw2">Confirm password</label>
      <input class="auth-input" id="r-pw2" type="password" name="password2"
             autocomplete="new-password" required placeholder="Repeat your password" />
    </div>
    <button class="auth-submit full" type="submit">[ CREATE ACCOUNT ]</button>
  </form>
  <div class="auth-switch">
    Already have an account? <a href="/blog/login">[Login]</a><br><br>
    <a href="/blog">&lt; Back to blog</a>
  </div>`));
});

// Returns an error message, or null if the registration form is valid.
async function registrationError({ email, nickname, password, password2 }) {
  if (!isValidEmail(email))              return 'Please enter a valid email address.';
  if (!(await hasEmailDomain(email)))    return 'Email domain does not exist or does not accept mail.';
  if (!isValidNickname(nickname))        return NICKNAME_RULE;
  if (password.length < MIN_PASSWORD)    return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (password !== password2)            return 'Passwords do not match.';

  const users = readData('users.json');
  if (users.some(u => u.email === email))                return 'An account with that email already exists.';
  if (isReservedNick(nickname, readData('admins.json'))) return 'That nickname is reserved.';
  if (isNicknameTaken(nickname, users))                  return 'That nickname is already taken. Please choose another.';
  return null;
}

router.post('/register', redirectIfLoggedIn, async (req, res) => {
  const form = {
    email:     field(req, 'email').toLowerCase(),
    nickname:  field(req, 'nickname'),
    password:  field(req, 'password',  { trim: false }),
    password2: field(req, 'password2', { trim: false }),
  };

  const error = await registrationError(form);
  if (error) return flashRedirect(req, res, '/blog/register', `Error: ${error}`);

  // Accounts always start unverified; without Resend an admin activates them.
  const verificationToken = newToken();
  const users = readData('users.json');
  users.push({
    id:                         crypto.randomBytes(12).toString('hex'),
    email:                      form.email,
    nickname:                   form.nickname,
    passwordHash:               await bcrypt.hash(form.password, BCRYPT_COST),
    verified:                   false,
    verificationToken,
    verificationTokenExpiresAt: verificationExpiry(),
    registeredAt:               new Date().toISOString(),
    nicknameChangedAt:          null,
  });
  writeData('users.json', users);

  let msg;
  if (!emailConfigured()) {
    msg = 'Account created, but email verification is not configured. Contact an admin to activate your account.';
  } else if (await sendVerificationEmail(form.email, verificationToken)) {
    msg = 'Account created! Check your email for a verification link.';
  } else {
    msg = 'Account created, but we could not send the verification email. Use "Resend verification email" to try again.';
  }
  flashRedirect(req, res, '/blog/verify-sent', msg);
});

// ── Login / logout ────────────────────────────────────────────────────────────

router.get('/login', redirectIfLoggedIn, (req, res) => {
  res.send(authPage(req, 'Login', `
  ${flashHtml(flashGet(req))}
  <form method="POST" action="/blog/login" autocomplete="on">${csrfField(req)}
    <div class="field-group">
      <label class="field-label" for="l-email">Email address</label>
      <input class="auth-input" id="l-email" type="email" name="email"
             autocomplete="email" required placeholder="you@example.com" />
    </div>
    <div class="field-group">
      <label class="field-label" for="l-pw">Password</label>
      <input class="auth-input" id="l-pw" type="password" name="password"
             autocomplete="current-password" required placeholder="Your password" />
    </div>
    <button class="auth-submit full" type="submit">[ LOGIN ]</button>
  </form>
  <div class="auth-switch">
    No account yet? <a href="/blog/register">[Create one - it&apos;s free]</a><br>
    <a href="/blog/resend-verification">[Resend verification email]</a><br><br>
    <a href="/blog">&lt; Back to blog</a>
  </div>`));
});

router.post('/login', redirectIfLoggedIn, async (req, res) => {
  const email    = field(req, 'email').toLowerCase();
  const password = field(req, 'password', { trim: false });
  const FAIL     = 'Error: Invalid email or password.';

  const user  = readData('users.json').find(u => u.email === email);
  const admin = user ? null : readData('admins.json').find(a => a.email === email);
  const account = user || admin;

  const valid = await bcrypt.compare(password, account ? account.passwordHash : DUMMY_HASH);
  if (!account || !valid) return flashRedirect(req, res, '/blog/login', FAIL);

  if (admin) {
    req.session.adminUser = { email: admin.email, displayName: admin.displayName };
    return flashRedirect(req, res, '/blog/admin', `Welcome, ${admin.displayName}!`);
  }
  if (user.verified !== true) {
    return flashRedirect(req, res, '/blog/login',
      'Error: Please verify your email before logging in. Need a new link? Use "Resend verification email" below.');
  }
  req.session.user = { id: user.id };
  flashRedirect(req, res, '/blog', `Welcome back, ${user.nickname}!`);
});

router.post('/user/logout', (req, res) => {
  delete req.session.user;
  flashRedirect(req, res, '/blog', 'You have been logged out.');
});

// ── Email verification ────────────────────────────────────────────────────────

router.get('/verify-sent', (req, res) => {
  res.send(authPage(req, 'Check your email', `
  ${flashHtml(flashGet(req))}
  <p>We sent a verification link to the email address you registered with.</p>
  <p>Click the link in the email to activate your account.</p>
  <p class="mt-20">
    <a href="/blog/resend-verification" class="auth-submit link-button">[ Resend verification email ]</a>
  </p>
  <div class="auth-switch">
    <a href="/blog/login">[Back to Login]</a>
  </div>`));
});

router.get('/verify/:token', (req, res) => {
  const users = readData('users.json');
  const user  = users.find(u => u.verificationToken && u.verificationToken === req.params.token);

  const result = (title, kind, text, links) => res.send(authPage(req, title,
    `${msgHtml(kind, text)}\n  <div class="auth-switch">${links}</div>`));

  if (!user) {
    return result('Verification failed', 'error', 'Invalid or expired verification link.',
      '<a href="/blog/register">[Create a new account]</a><br><a href="/blog">[Back to blog]</a>');
  }
  if (user.verified) {
    return result('Already verified', 'success', 'Your email is already verified. You can log in.',
      '<a href="/blog/login">[Go to Login]</a>');
  }
  if (Date.now() > new Date(user.verificationTokenExpiresAt).getTime()) {
    return result('Link expired', 'error', 'This verification link has expired.',
      '<a href="/blog/resend-verification">[Resend verification email]</a><br><a href="/blog">[Back to blog]</a>');
  }

  user.verified                   = true;
  user.verificationToken          = null;
  user.verificationTokenExpiresAt = null;
  writeData('users.json', users);

  result('Email verified!', 'success', 'Your email has been verified. You can now log in.',
    '<a href="/blog/login">[Go to Login]</a>');
});

// ── Resend verification email ─────────────────────────────────────────────────

router.get('/resend-verification', (req, res) => {
  res.send(authPage(req, 'Resend verification email', `
  ${flashHtml(flashGet(req))}
  <form method="POST" action="/blog/resend-verification">${csrfField(req)}
    <div class="field-group">
      <label class="field-label" for="rv-email">Your email address</label>
      <input class="auth-input" id="rv-email" type="email" name="email" required placeholder="you@example.com" />
    </div>
    <button class="auth-submit full" type="submit">[ RESEND ]</button>
  </form>
  <div class="auth-switch">
    <a href="/blog/login">[Back to Login]</a>
  </div>`));
});

// POST only: sending mail must go through CSRF + the auth rate limiter.
router.post('/resend-verification', async (req, res) => {
  const email = field(req, 'email').toLowerCase();
  if (!email) return res.redirect('/blog/resend-verification');

  const users = readData('users.json');
  const user  = users.find(u => u.email === email);

  // Generic response either way - never reveal whether the account exists.
  if (!user || user.verified) {
    return flashRedirect(req, res, '/blog/verify-sent',
      'If an account exists for that email, a verification link has been sent. Already-verified accounts can simply log in.');
  }

  user.verificationToken          = newToken();
  user.verificationTokenExpiresAt = verificationExpiry();
  writeData('users.json', users);

  const sent = await sendVerificationEmail(email, user.verificationToken);
  flashSet(req, sent
    ? 'Verification email sent! Check your inbox.'
    : 'Error: Could not send verification email. Please try again later.');
  res.redirect('/blog/verify-sent');
});

module.exports = router;
