import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  authenticateWithGoogle,
  completeChangePassword,
  completeForgotPasswordReset,
  completeGoogleSignup,
  getRefreshCookieOptions,
  loginAccount,
  logoutSession,
  refreshSession,
  requestChangePasswordCode,
  requestForgotPasswordCode,
  requestRegistrationCode,
  verifyChangePasswordCode,
  verifyForgotPasswordCode,
  verifyRegistrationCode,
} from '../services/auth.service.js';

function getRefreshToken(req) {
  const cookieHeader = req.headers.cookie || '';
  const cookieName = env.refreshTokenCookieName;
  const cookie = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  return cookie ? cookie.slice(cookieName.length + 1) : null;
}

function sendAuthResponse(res, result, statusCode = 200) {
  const cookieOptions = getRefreshCookieOptions();
  if (result.refreshToken) {
    res.cookie(env.refreshTokenCookieName, result.refreshToken, {
      ...cookieOptions,
      maxAge: Math.max(0, result.refreshExpiresAt.getTime() - Date.now()),
    });
  }
  res.set('Cache-Control', 'no-store');
  return res.status(statusCode).json({ success: true, data: result.payload });
}

export const register = asyncHandler(async (req, res) => {
  const data = await requestRegistrationCode(req.body);
  res.set('Cache-Control', 'no-store');
  return res.status(202).json({ success: true, data });
});

export const verifyRegister = asyncHandler(async (req, res) => {
  const result = await verifyRegistrationCode(req.body.email, req.body.code);
  return sendAuthResponse(res, result, 201);
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginAccount(req.body.identifier, req.body.password);
  return sendAuthResponse(res, result);
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await refreshSession(getRefreshToken(req));
  return sendAuthResponse(res, result);
});

export const logout = asyncHandler(async (req, res) => {
  await logoutSession(getRefreshToken(req));
  res.clearCookie(env.refreshTokenCookieName, getRefreshCookieOptions());
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data: { loggedOut: true } });
});

export const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) throw ApiError.unauthorized();
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data: user.toJSON() });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const data = await requestForgotPasswordCode(req.body.email);
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});

export const verifyForgotCode = asyncHandler(async (req, res) => {
  const data = await verifyForgotPasswordCode(req.body.email, req.body.code);
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});

export const resetForgotPassword = asyncHandler(async (req, res) => {
  const data = await completeForgotPasswordReset(req.body.resetToken, req.body.password);
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});

export const requestChangePassword = asyncHandler(async (req, res) => {
  const data = await requestChangePasswordCode(req.user._id);
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});

export const verifyChangeCode = asyncHandler(async (req, res) => {
  const data = await verifyChangePasswordCode(req.user._id, req.body.code);
  res.set('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});

export const confirmChangePassword = asyncHandler(async (req, res) => {
  const result = await completeChangePassword(
    req.user._id,
    req.body.resetToken,
    req.body.password
  );
  return sendAuthResponse(res, result);
});

export const googleAuth = asyncHandler(async (req, res) => {
  const result = await authenticateWithGoogle(req.body.credential);
  if (result.needsUsername) {
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ success: true, data: result });
  }
  return sendAuthResponse(res, result, 200);
});

export const completeGoogleAuth = asyncHandler(async (req, res) => {
  const result = await completeGoogleSignup({
    pendingToken: req.body.pendingToken,
    username: req.body.username,
  });
  return sendAuthResponse(res, result, 201);
});
