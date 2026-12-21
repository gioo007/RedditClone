import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/index.js';
import { HiveLogoMark } from '../components/Icons.jsx';
import './auth.css';

const RESEND_COOLDOWN_SEC = 30;

function PasswordEye({ isOpen }) {
  return (
    <svg
      className={`auth-eye-icon${isOpen ? ' auth-eye-open' : ' auth-eye-closed'}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        className="auth-eye-outline"
        d="M2.5 12s3.4-7 9.5-7 9.5 7 9.5 7-3.4 7-9.5 7-9.5-7-9.5-7Z"
      />
      <circle className="auth-eye-pupil" cx="12" cy="12" r="3" />
      <path className="auth-eye-lid" d="M4 14.5c2.2 1.8 4.9 2.7 8 2.7s5.8-.9 8-2.7" />
      <g className="auth-eye-lashes auth-eye-open-lashes">
        <path d="m5.5 8-1.4-1.4M9 5.8 8.5 4M15 5.8l.5-1.8M18.5 8l1.4-1.4" />
      </g>
      <g className="auth-eye-lashes auth-eye-closed-lashes">
        <path d="m5.2 15.5-1.4 1.2M9 16.8l-.4 1.8M15 16.8l.4 1.8M18.8 15.5l1.4 1.2" />
      </g>
    </svg>
  );
}

function EmailIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3" />
    </svg>
  );
}

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState('email'); // 'email' | 'code' | 'password' | 'done'
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const redirectTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function handleSendCode(event) {
    event?.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Enter a valid email address.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const res = await api.auth.forgotPassword(cleaned);
      setEmail(cleaned);
      setInfo(
        res?.data?.message ||
          'If an account matches that email, a 6-digit verification code has been sent.'
      );
      setStep('code');
      setCooldown(RESEND_COOLDOWN_SEC);
    } catch (err) {
      setError(err?.message || 'Could not send a verification code right now.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyCode(event) {
    event.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter the 6-digit code from your email.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const res = await api.auth.verifyForgotCode(email, digits);
      setResetToken(res.data.resetToken);
      setInfo('');
      setStep('password');
    } catch (err) {
      setError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    const length = Array.from(password).length;
    if (length < 12) {
      setError(`Enter ${12 - length} more characters for your new password.`);
      return;
    }
    if (length > 128) {
      setError('Use no more than 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await api.auth.resetForgotPassword(resetToken, password);
      setStep('done');
      redirectTimerRef.current = window.setTimeout(
        () => navigate('/login', { replace: true }),
        1600
      );
    } catch (err) {
      setError(err?.message || 'Could not reset password. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const passwordLen = Array.from(password).length;

  return (
    <main className="auth-page honeycomb-subtle">
      <section className="auth-card" aria-labelledby="forgot-title">
        <Link aria-label="HivePost home" className="auth-brand" to="/">
          <HiveLogoMark className="auth-brand-logo" />
          <span>
            Hive<span className="auth-brand-accent">Post</span>
          </span>
        </Link>

        <div className="auth-heading">
          <h1 id="forgot-title">
            {step === 'email' && 'Reset your password'}
            {step === 'code' && 'Enter verification code'}
            {step === 'password' && 'Choose a new password'}
            {step === 'done' && 'Password updated'}
          </h1>
          <p>
            {step === 'email' &&
              'Enter your account email and we will send a 6-digit verification code.'}
            {step === 'code' && `Enter the 6-digit code sent to ${email}.`}
            {step === 'password' &&
              'Pick a strong password (at least 12 characters) and confirm it below.'}
            {step === 'done' && 'Your password has been reset. Redirecting you to sign in…'}
          </p>
        </div>

        {step === 'email' && (
          <form className="auth-form" onSubmit={handleSendCode} noValidate>
            <div className="auth-field-wrap">
              <label className="auth-label" htmlFor="forgot-email">
                <span className="sr-only">Email address</span>
              </label>
              <div className="auth-input-shell">
                <span className="auth-field-icon">
                  <EmailIcon />
                </span>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  className="auth-input"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError('');
                  }}
                  required
                />
              </div>
            </div>

            {error && (
              <p className="auth-error-banner" role="alert">
                {error}
              </p>
            )}

            <button className="auth-submit" disabled={busy} type="submit">
              {busy ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Sending code</span>
                </>
              ) : (
                'Send 6-Digit Code'
              )}
            </button>
          </form>
        )}

        {step === 'code' && (
          <form className="auth-form" onSubmit={handleVerifyCode} noValidate>
            {info && (
              <p className="rounded-xl border border-hive-border bg-hive-nectarSoft px-3.5 py-2.5 text-xs font-medium text-hive-secondary">
                {info}
              </p>
            )}

            <div className="auth-field-wrap">
              <label className="auth-label" htmlFor="forgot-code">
                <span className="sr-only">6-digit verification code</span>
              </label>
              <div className="auth-input-shell">
                <input
                  id="forgot-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setError('');
                  }}
                  className="auth-input text-center font-mono text-xl font-bold tracking-[0.45em]"
                />
              </div>
            </div>

            {error && (
              <p className="auth-error-banner" role="alert">
                {error}
              </p>
            )}

            <button className="auth-submit" disabled={busy || code.length !== 6} type="submit">
              {busy ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Verifying code</span>
                </>
              ) : (
                'Verify Code'
              )}
            </button>

            <div className="auth-form-options" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="auth-text-button"
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setError('');
                }}
              >
                Use different email
              </button>
              <button
                type="button"
                className="auth-text-button"
                disabled={busy || cooldown > 0}
                onClick={handleSendCode}
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
          </form>
        )}

        {step === 'password' && (
          <form className="auth-form" onSubmit={handleResetPassword} noValidate>
            <div className="auth-field-wrap">
              <label className="auth-label" htmlFor="forgot-new-password">
                <span className="sr-only">New password</span>
              </label>
              <div className="auth-input-shell">
                <span className="auth-field-icon">
                  <LockIcon />
                </span>
                <input
                  id="forgot-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoFocus
                  maxLength={128}
                  placeholder="New password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  className="auth-input"
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <PasswordEye isOpen={showPassword} />
                </button>
              </div>
              {passwordLen > 0 && passwordLen < 12 && (
                <p className="auth-field-hint">Enter {12 - passwordLen} more characters.</p>
              )}
            </div>

            <div className="auth-field-wrap">
              <label className="auth-label" htmlFor="forgot-confirm-password">
                <span className="sr-only">Confirm new password</span>
              </label>
              <div className="auth-input-shell">
                <span className="auth-field-icon">
                  <LockIcon />
                </span>
                <input
                  id="forgot-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  maxLength={128}
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError('');
                  }}
                  className="auth-input"
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-label={showConfirm ? 'Hide password' : 'Show password'}
                  onClick={() => setShowConfirm((v) => !v)}
                >
                  <PasswordEye isOpen={showConfirm} />
                </button>
              </div>
            </div>

            {error && (
              <p className="auth-error-banner" role="alert">
                {error}
              </p>
            )}

            <button className="auth-submit" disabled={busy} type="submit">
              {busy ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Updating password</span>
                </>
              ) : (
                'Update Password'
              )}
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="auth-submit auth-submit-success" role="status">
            <span>Password reset complete</span>
          </div>
        )}

        <p className="auth-switch">
          Remembered your password? <Link to="/login">Back to Sign In</Link>
        </p>
      </section>
    </main>
  );
}
