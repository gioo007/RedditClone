import { Router } from 'express';
import { requireAuth } from '../schemas/middleware/auth.js';
import {
  authLoginRateLimiter,
  authRefreshRateLimiter,
  passwordCodeRequestRateLimiter,
  passwordCodeVerifyRateLimiter,
} from '../schemas/middleware/rateLimit.js';
import { validate, z } from '../schemas/middleware/validate.js';
import {
  completeGoogleAuth,
  confirmChangePassword,
  forgotPassword,
  googleAuth,
  login,
  logout,
  me,
  refresh,
  register,
  requestChangePassword,
  resetForgotPassword,
  verifyChangeCode,
  verifyForgotCode,
  verifyRegister,
} from '../controllers/auth.controller.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();

const passwordSchema = z.string().min(1).max(1024);
const registerSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .regex(/^[a-zA-Z0-9_]+$/),
    email: z.string().trim().email().max(254),
    password: passwordSchema,
    displayName: z.string().trim().max(50).optional(),
  })
  .strict();
const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(254),
    password: passwordSchema,
  })
  .strict();

const emailSchema = z.string().trim().email().max(254);
const sixDigitCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit verification code');
const resetTokenSchema = z.string().trim().min(10).max(2048);

const forgotPasswordSchema = z.object({ email: emailSchema }).strict();
const verifyForgotCodeSchema = z.object({ email: emailSchema, code: sixDigitCodeSchema }).strict();
const resetPasswordSchema = z
  .object({ resetToken: resetTokenSchema, password: passwordSchema })
  .strict();
const verifyChangeCodeSchema = z.object({ code: sixDigitCodeSchema }).strict();
const googleAuthSchema = z
  .object({
    credential: z.string().trim().min(10).max(4096),
  })
  .strict();
const googleCompleteSchema = z
  .object({
    pendingToken: resetTokenSchema,
    username: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .regex(/^[a-zA-Z0-9_]+$/),
  })
  .strict();

function requireTrustedOrigin(req, _res, next) {
  const origin = req.get('origin');
  if (!origin) return next();

  try {
    if (env.clientOrigins.includes(new URL(origin).origin)) return next();
  } catch {
    return next(ApiError.forbidden('Origin is not allowed'));
  }
  return next(ApiError.forbidden('Origin is not allowed'));
}

router.post(
  '/register',
  requireTrustedOrigin,
  passwordCodeRequestRateLimiter,
  validate({ body: registerSchema }),
  register
);
router.post(
  '/register/verify',
  requireTrustedOrigin,
  passwordCodeVerifyRateLimiter,
  validate({ body: verifyForgotCodeSchema }),
  verifyRegister
);
router.post(
  '/login',
  requireTrustedOrigin,
  authLoginRateLimiter,
  validate({ body: loginSchema }),
  login
);
router.post(
  '/google',
  requireTrustedOrigin,
  authLoginRateLimiter,
  validate({ body: googleAuthSchema }),
  googleAuth
);
router.post(
  '/google/complete',
  requireTrustedOrigin,
  authLoginRateLimiter,
  validate({ body: googleCompleteSchema }),
  completeGoogleAuth
);
router.post('/refresh', requireTrustedOrigin, authRefreshRateLimiter, refresh);
router.post('/logout', requireTrustedOrigin, logout);
router.get('/me', requireAuth, me);

router.post(
  '/forgot-password',
  requireTrustedOrigin,
  passwordCodeRequestRateLimiter,
  validate({ body: forgotPasswordSchema }),
  forgotPassword
);
router.post(
  '/forgot-password/verify',
  requireTrustedOrigin,
  passwordCodeVerifyRateLimiter,
  validate({ body: verifyForgotCodeSchema }),
  verifyForgotCode
);
router.post(
  '/forgot-password/reset',
  requireTrustedOrigin,
  passwordCodeVerifyRateLimiter,
  validate({ body: resetPasswordSchema }),
  resetForgotPassword
);

router.post(
  '/change-password/request',
  requireTrustedOrigin,
  requireAuth,
  passwordCodeRequestRateLimiter,
  requestChangePassword
);
router.post(
  '/change-password/verify',
  requireTrustedOrigin,
  requireAuth,
  passwordCodeVerifyRateLimiter,
  validate({ body: verifyChangeCodeSchema }),
  verifyChangeCode
);
router.post(
  '/change-password/confirm',
  requireTrustedOrigin,
  requireAuth,
  passwordCodeVerifyRateLimiter,
  validate({ body: resetPasswordSchema }),
  confirmChangePassword
);

export default router;
