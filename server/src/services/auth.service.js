import argon2 from 'argon2';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { PasswordResetCode } from '../models/PasswordResetCode.js';
import { PendingSignup } from '../models/PendingSignup.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import {
  isBreachedPassword,
  normalizePassword,
  validatePasswordLength,
  violatesPasswordContext,
} from '../utils/password.js';
import { sendPasswordCodeEmail } from './mail.service.js';

const REFRESH_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_REUSE_GRACE_MS = 10 * 1000;
const CODE_LIFETIME_MS = 15 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 3;
const AUTH_FAILURE = 'Invalid email/username or password';
const INVALID_CODE_MESSAGE = 'Invalid or expired verification code';
const INVALID_RESET_TOKEN_MESSAGE = 'Verification session expired. Request a new code.';

function hashRefreshToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function issueAccessToken(userId) {
  return jwt.sign({ sub: String(userId), typ: 'access' }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, {
    algorithms: ['HS256'],
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
  });
  if (
    typeof payload === 'string' ||
    typeof payload.sub !== 'string' ||
    !mongoose.isValidObjectId(payload.sub) ||
    (payload.typ !== undefined && payload.typ !== 'access') ||
    payload.purpose !== undefined ||
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp)
  ) {
    throw new Error('Invalid access token claims');
  }
  return payload;
}

function auditSuccess(event, userId) {
  console.info(
    JSON.stringify({
      event,
      userId: String(userId),
      timestamp: new Date().toISOString(),
    })
  );
}

function authPayload(user) {
  return {
    user: user.toJSON(),
    token: issueAccessToken(user._id),
  };
}

function passwordRejected() {
  return ApiError.badRequest('try a different password');
}

async function validateNewPassword(password, context) {
  if (!validatePasswordLength(password)) {
    throw passwordRejected();
  }

  const normalized = normalizePassword(password);
  if (!validatePasswordLength(normalized)) {
    throw passwordRejected();
  }
  const breached = await isBreachedPassword(normalized);
  if (breached || violatesPasswordContext(normalized, context)) {
    throw passwordRejected();
  }
  return normalized;
}

function duplicateAccountError(err) {
  if (err?.code !== 11000) return null;
  const fields = Object.keys(err.keyPattern || err.keyValue || {});
  const field = fields[0];
  if (field === 'username') {
    return ApiError.conflict('username taken', [{ field: 'username', message: 'username taken' }]);
  }
  if (field === 'email') {
    return ApiError.conflict('email already registered', [
      { field: 'email', message: 'email already registered' },
    ]);
  }
  return ApiError.conflict('Account already exists');
}

async function createRefreshToken(userId, familyId, expiresAt) {
  const token = randomBytes(32).toString('base64url');
  await RefreshToken.create({
    userId,
    tokenHash: hashRefreshToken(token),
    familyId,
    expiresAt,
  });
  return token;
}

export function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/api/auth',
  };
}

export async function requestRegistrationCode(input) {
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  if (await User.exists({ username })) {
    throw ApiError.conflict('username taken', [{ field: 'username', message: 'username taken' }]);
  }
  if (await User.exists({ email })) {
    throw ApiError.conflict('email already registered', [
      { field: 'email', message: 'email already registered' },
    ]);
  }

  const password = await validateNewPassword(input.password, { username, email });
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + CODE_LIFETIME_MS);

  await PendingSignup.findOneAndUpdate(
    { email },
    {
      $set: {
        username,
        email,
        displayName: input.displayName?.trim() || '',
        passwordHash,
        codeHash: hashVerificationCode(email, 'signup', code),
        attempts: 0,
        expiresAt,
      },
    },
    { upsert: true, new: true }
  );

  await sendPasswordCodeEmail({
    to: email,
    username,
    code,
    purpose: 'signup',
  });

  return {
    verificationRequired: true,
    email,
    maskedEmail: maskEmail(email),
  };
}

export async function verifyRegistrationCode(email, submittedCode) {
  const normalizedEmail = email.trim().toLowerCase();
  const now = new Date();
  const pending = await PendingSignup.findOneAndUpdate(
    {
      email: normalizedEmail,
      expiresAt: { $gt: now },
      attempts: { $lt: MAX_CODE_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { new: true }
  );

  if (!pending) {
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  const candidateHash = hashVerificationCode(normalizedEmail, 'signup', submittedCode.trim());
  if (!codesMatch(pending.codeHash, candidateHash)) {
    if (pending.attempts >= MAX_CODE_ATTEMPTS) {
      await PendingSignup.deleteOne({ _id: pending._id });
    }
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  const claimed = await PendingSignup.findOneAndDelete({
    _id: pending._id,
    expiresAt: { $gt: now },
  });
  if (!claimed) {
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  let user;
  try {
    user = await User.create({
      username: claimed.username,
      email: claimed.email,
      passwordHash: claimed.passwordHash,
      displayName: claimed.displayName || '',
    });
  } catch (err) {
    const conflict = duplicateAccountError(err);
    if (conflict) throw conflict;
    throw err;
  }

  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
  const familyId = randomUUID();
  const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
  auditSuccess('auth.register.success', user._id);
  return { payload: authPayload(user), refreshToken, refreshExpiresAt: expiresAt };
}

export async function registerAccount(input) {
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  if (await User.exists({ username })) {
    throw ApiError.conflict('username taken', [{ field: 'username', message: 'username taken' }]);
  }
  if (await User.exists({ email })) {
    throw ApiError.conflict('email already registered', [
      { field: 'email', message: 'email already registered' },
    ]);
  }

  const password = await validateNewPassword(input.password, { username, email });
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  let user;
  try {
    user = await User.create({
      username,
      email,
      passwordHash,
      displayName: input.displayName?.trim() || '',
    });
  } catch (err) {
    const conflict = duplicateAccountError(err);
    if (conflict) throw conflict;
    throw err;
  }

  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
  const familyId = randomUUID();
  const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
  auditSuccess('auth.register.success', user._id);
  return { payload: authPayload(user), refreshToken, refreshExpiresAt: expiresAt };
}

export async function loginAccount(identifier, submittedPassword) {
  const normalizedPassword = normalizePassword(submittedPassword);
  const normalizedIdentifier = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: normalizedIdentifier }, { username: normalizedIdentifier }],
  }).select('+passwordHash');

  const passwordMatches =
    user && typeof user.passwordHash === 'string' && user.passwordHash.length > 0
      ? await argon2.verify(user.passwordHash, normalizedPassword).catch(() => false)
      : false;
  if (!user || !passwordMatches) {
    throw ApiError.unauthorized(AUTH_FAILURE);
  }

  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
  const familyId = randomUUID();
  const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
  auditSuccess('auth.login.success', user._id);
  return { payload: authPayload(user), refreshToken, refreshExpiresAt: expiresAt };
}

export async function refreshSession(rawToken) {
  if (!rawToken || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) {
    throw ApiError.unauthorized();
  }

  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { new: true }
  );

  if (!claimed) {
    const previous = await RefreshToken.findOne({ tokenHash });
    if (!previous) throw ApiError.unauthorized();

    const user = await User.findById(previous.userId);
    if (!user) {
      await RefreshToken.deleteMany({ familyId: previous.familyId });
      throw ApiError.unauthorized();
    }

    if (
      previous.expiresAt > now &&
      previous.usedAt &&
      now.getTime() - previous.usedAt.getTime() <= REFRESH_REUSE_GRACE_MS
    ) {
      auditSuccess('auth.refresh.race', user._id);
      return { payload: authPayload(user), refreshToken: null, refreshExpiresAt: null };
    }

    await RefreshToken.deleteMany({ familyId: previous.familyId });
    throw ApiError.unauthorized();
  }

  const user = await User.findById(claimed.userId);
  if (!user) {
    await RefreshToken.deleteMany({ familyId: claimed.familyId });
    throw ApiError.unauthorized();
  }

  const successorToken = randomBytes(32).toString('base64url');
  try {
    await RefreshToken.create({
      userId: claimed.userId,
      tokenHash: hashRefreshToken(successorToken),
      familyId: claimed.familyId,
      expiresAt: claimed.expiresAt,
    });
  } catch (err) {
    await RefreshToken.updateOne({ _id: claimed._id, usedAt: now }, { $set: { usedAt: null } });
    throw err;
  }

  auditSuccess('auth.refresh.success', user._id);
  return {
    payload: authPayload(user),
    refreshToken: successorToken,
    refreshExpiresAt: claimed.expiresAt,
  };
}

export async function logoutSession(rawToken) {
  if (!rawToken || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return;
  const current = await RefreshToken.findOne({ tokenHash: hashRefreshToken(rawToken) });
  if (current) await RefreshToken.deleteMany({ familyId: current.familyId });
}

function hashVerificationCode(userId, purpose, code) {
  return createHmac('sha256', env.jwtSecret)
    .update(`${String(userId)}:${purpose}:${String(code)}`, 'utf8')
    .digest('hex');
}

function codesMatch(storedHash, candidateHash) {
  const a = Buffer.from(storedHash, 'hex');
  const b = Buffer.from(candidateHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function maskEmail(email) {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function issuePasswordResetToken(userId, codeId, purpose) {
  return jwt.sign(
    { sub: String(userId), cid: String(codeId), purpose, typ: 'password_reset' },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: '10m',
      issuer: env.jwtIssuer,
      audience: `${env.jwtAudience}:password_reset`,
    }
  );
}

function verifyPasswordResetToken(token, expectedPurpose) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: `${env.jwtAudience}:password_reset`,
    });
  } catch {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  if (
    typeof payload === 'string' ||
    payload.typ !== 'password_reset' ||
    payload.purpose !== expectedPurpose ||
    typeof payload.sub !== 'string' ||
    typeof payload.cid !== 'string'
  ) {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  return payload;
}

async function createAndSendVerificationCode(user, purpose) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + CODE_LIFETIME_MS);

  await PasswordResetCode.deleteMany({ userId: user._id, purpose, usedAt: null });
  await PasswordResetCode.create({
    userId: user._id,
    purpose,
    codeHash: hashVerificationCode(user._id, purpose, code),
    expiresAt,
  });

  await sendPasswordCodeEmail({
    to: user.email,
    username: user.username,
    code,
    purpose,
  });
}

async function verifyCodeForUser(userId, purpose, submittedCode) {
  const now = new Date();
  const record = await PasswordResetCode.findOneAndUpdate(
    {
      userId,
      purpose,
      usedAt: null,
      verifiedAt: null,
      expiresAt: { $gt: now },
      attempts: { $lt: MAX_CODE_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { new: true, sort: { createdAt: -1 } }
  );

  if (!record) {
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  const candidateHash = hashVerificationCode(userId, purpose, submittedCode);
  if (!codesMatch(record.codeHash, candidateHash)) {
    if (record.attempts >= MAX_CODE_ATTEMPTS) {
      await PasswordResetCode.updateOne({ _id: record._id }, { $set: { usedAt: now } });
    }
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  const claimed = await PasswordResetCode.updateOne(
    { _id: record._id, verifiedAt: null },
    { $set: { verifiedAt: now } }
  );
  if (claimed.modifiedCount !== 1) {
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }
  return issuePasswordResetToken(userId, record._id, purpose);
}

async function applyVerifiedPasswordUpdate({ user, codeId, purpose, newPassword }) {
  const now = new Date();
  const activeCode = await PasswordResetCode.findOne({
    _id: codeId,
    userId: user._id,
    purpose,
    verifiedAt: { $ne: null },
    usedAt: null,
    expiresAt: { $gt: now },
  });
  if (!activeCode) {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  const normalized = await validateNewPassword(newPassword, {
    username: user.username,
    email: user.email,
  });

  const claimed = await PasswordResetCode.findOneAndUpdate(
    {
      _id: codeId,
      userId: user._id,
      purpose,
      verifiedAt: { $ne: null },
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { new: true }
  );
  if (!claimed) {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  const passwordHash = await argon2.hash(normalized, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  await User.updateOne({ _id: user._id }, { $set: { passwordHash } });
  await RefreshToken.deleteMany({ userId: user._id });
}

export async function requestForgotPasswordCode(email) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('_id username email');
  if (user) {
    await createAndSendVerificationCode(user, 'forgot');
    auditSuccess('auth.password.forgot_requested', user._id);
  }
  return {
    message: 'If an account matches that email, a 6-digit verification code has been sent.',
  };
}

export async function verifyForgotPasswordCode(email, code) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('_id');
  if (!user) {
    throw ApiError.badRequest(INVALID_CODE_MESSAGE);
  }

  const resetToken = await verifyCodeForUser(user._id, 'forgot', code.trim());
  return { resetToken };
}

export async function completeForgotPasswordReset(resetToken, newPassword) {
  const payload = verifyPasswordResetToken(resetToken, 'forgot');
  const user = await User.findById(payload.sub).select('_id username email');
  if (!user) {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  await applyVerifiedPasswordUpdate({
    user,
    codeId: payload.cid,
    purpose: 'forgot',
    newPassword,
  });
  auditSuccess('auth.password.forgot_reset', user._id);
  return { reset: true };
}

export async function requestChangePasswordCode(userId) {
  const user = await User.findById(userId).select('_id username email');
  if (!user) throw ApiError.unauthorized();

  await createAndSendVerificationCode(user, 'change');
  auditSuccess('auth.password.change_requested', user._id);
  return {
    sent: true,
    maskedEmail: maskEmail(user.email),
  };
}

export async function verifyChangePasswordCode(userId, code) {
  const resetToken = await verifyCodeForUser(userId, 'change', code.trim());
  return { resetToken };
}

export async function completeChangePassword(userId, resetToken, newPassword) {
  const payload = verifyPasswordResetToken(resetToken, 'change');
  if (payload.sub !== String(userId)) {
    throw ApiError.badRequest(INVALID_RESET_TOKEN_MESSAGE);
  }

  const user = await User.findById(userId);
  if (!user) throw ApiError.unauthorized();

  await applyVerifiedPasswordUpdate({
    user,
    codeId: payload.cid,
    purpose: 'change',
    newPassword,
  });

  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
  const familyId = randomUUID();
  const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
  auditSuccess('auth.password.changed', user._id);
  return { payload: authPayload(user), refreshToken, refreshExpiresAt: expiresAt };
}

const INVALID_GOOGLE_SIGNUP_TOKEN_MESSAGE =
  'Google sign-up session expired. Please sign in with Google again.';

let customGoogleTokenVerifier = null;
let cachedGoogleClient = null;
let cachedGoogleClientId = '';

export function setGoogleTokenVerifier(fn) {
  customGoogleTokenVerifier = fn;
}

export function resetGoogleTokenVerifier() {
  customGoogleTokenVerifier = null;
}

async function verifyGoogleIdToken(credential) {
  if (customGoogleTokenVerifier) {
    return customGoogleTokenVerifier(credential);
  }

  const clientId = env.googleClientId;
  if (!clientId) {
    throw new ApiError(
      503,
      'GOOGLE_AUTH_UNAVAILABLE',
      'Google Sign-In is not configured on the server'
    );
  }

  if (!cachedGoogleClient || cachedGoogleClientId !== clientId) {
    cachedGoogleClient = new OAuth2Client(clientId);
    cachedGoogleClientId = clientId;
  }

  try {
    const ticket = await cachedGoogleClient.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    return ticket.getPayload();
  } catch {
    throw ApiError.unauthorized('Invalid or expired Google credential');
  }
}

function sanitizeGoogleDisplayName(name) {
  return String(name || '')
    .trim()
    .slice(0, 50);
}

function sanitizeGoogleAvatarUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

async function suggestUsername(email, displayName) {
  const localPart = String(email || '').split('@')[0] || '';
  const source = localPart || String(displayName || '');
  let base = source
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (base.length < 3) {
    base = base ? `bee_${base}` : 'hive_bee';
  }
  base = base.slice(0, 24).replace(/_+$/g, '');
  if (base.length < 3) {
    base = 'hive_bee';
  }

  if (!(await User.exists({ username: base }))) {
    return base;
  }

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const candidate = `${base.slice(0, 26)}_${attempt}`;
    if (!(await User.exists({ username: candidate }))) {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = randomInt(100, 9999);
    const candidate = `${base.slice(0, 24)}_${suffix}`;
    if (!(await User.exists({ username: candidate }))) {
      return candidate;
    }
  }

  return `${base.slice(0, 20)}_${randomInt(100000, 999999)}`;
}

function issueGoogleSignupToken({ sub, email, displayName, avatarUrl }) {
  return jwt.sign(
    {
      sub: String(sub),
      email,
      displayName,
      avatarUrl,
      typ: 'google_signup',
      purpose: 'google_signup',
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: '10m',
      issuer: env.jwtIssuer,
      audience: `${env.jwtAudience}:google_signup`,
    }
  );
}

function verifyGoogleSignupToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: `${env.jwtAudience}:google_signup`,
    });
  } catch {
    throw ApiError.badRequest(INVALID_GOOGLE_SIGNUP_TOKEN_MESSAGE);
  }

  if (
    typeof payload === 'string' ||
    payload.purpose !== 'google_signup' ||
    typeof payload.sub !== 'string' ||
    !payload.sub.trim() ||
    typeof payload.email !== 'string' ||
    !payload.email.trim()
  ) {
    throw ApiError.badRequest(INVALID_GOOGLE_SIGNUP_TOKEN_MESSAGE);
  }

  return payload;
}

export async function authenticateWithGoogle(credential) {
  const googleProfile = await verifyGoogleIdToken(credential);
  if (
    !googleProfile ||
    typeof googleProfile.sub !== 'string' ||
    !googleProfile.sub.trim() ||
    typeof googleProfile.email !== 'string' ||
    !googleProfile.email.trim()
  ) {
    throw ApiError.unauthorized('Invalid Google account payload');
  }

  if (googleProfile.email_verified !== true) {
    throw ApiError.unauthorized('Your Google email address must be verified to sign in');
  }

  const googleId = googleProfile.sub.trim();
  const email = googleProfile.email.trim().toLowerCase();
  const displayName = sanitizeGoogleDisplayName(googleProfile.name);
  const avatarUrl = sanitizeGoogleAvatarUrl(googleProfile.picture);

  let user = await User.findOne({ googleId });
  if (user) {
    const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
    const familyId = randomUUID();
    const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
    auditSuccess('auth.google.login', user._id);
    return {
      needsUsername: false,
      payload: authPayload(user),
      refreshToken,
      refreshExpiresAt: expiresAt,
    };
  }

  user = await User.findOne({ email }).select('+googleId');
  if (user) {
    if (user.googleId && user.googleId !== googleId) {
      throw ApiError.conflict('This email is already linked to a different Google account');
    }

    user.googleId = googleId;
    if (!user.displayName && displayName) {
      user.displayName = displayName;
    }
    if (!user.avatarUrl && avatarUrl) {
      user.avatarUrl = avatarUrl;
    }
    await user.save();

    const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
    const familyId = randomUUID();
    const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
    auditSuccess('auth.google.linked', user._id);
    return {
      needsUsername: false,
      payload: authPayload(user),
      refreshToken,
      refreshExpiresAt: expiresAt,
    };
  }

  const suggestedUsername = await suggestUsername(email, displayName);
  const pendingToken = issueGoogleSignupToken({
    sub: googleId,
    email,
    displayName,
    avatarUrl,
  });

  return {
    needsUsername: true,
    pendingToken,
    suggestedUsername,
    email,
    displayName,
    avatarUrl,
  };
}

export async function completeGoogleSignup({ pendingToken, username }) {
  const claims = verifyGoogleSignupToken(pendingToken);
  const normalizedUsername = username.trim().toLowerCase();
  const googleId = claims.sub.trim();
  const email = claims.email.trim().toLowerCase();

  if (await User.exists({ username: normalizedUsername })) {
    throw ApiError.conflict('username taken', [{ field: 'username', message: 'username taken' }]);
  }

  if (await User.exists({ $or: [{ googleId }, { email }] })) {
    throw ApiError.conflict(
      'An account with this Google email already exists. Please sign in with Google again.'
    );
  }

  let user;
  try {
    user = await User.create({
      username: normalizedUsername,
      email,
      passwordHash: null,
      googleId,
      displayName: sanitizeGoogleDisplayName(claims.displayName),
      avatarUrl: sanitizeGoogleAvatarUrl(claims.avatarUrl),
    });
  } catch (err) {
    const conflict = duplicateAccountError(err);
    if (conflict) throw conflict;
    throw err;
  }

  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_MS);
  const familyId = randomUUID();
  const refreshToken = await createRefreshToken(user._id, familyId, expiresAt);
  auditSuccess('auth.google.register', user._id);
  return { payload: authPayload(user), refreshToken, refreshExpiresAt: expiresAt };
}
