import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import GoogleSignInButton from '../components/GoogleSignInButton.jsx';
import HexAvatar from '../components/HexAvatar.jsx';
import { HiveLogoMark } from '../components/Icons.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import './auth.css';

const SUCCESS_DISPLAY_MS = 1400;
const SUCCESS_DELAY_MS = 650;

function delay(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function createSuccessTone() {
  if (typeof window === 'undefined' || !window.AudioContext) return null;

  try {
    const context = new window.AudioContext();
    const play = () => {
      const start = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.25);
      oscillator.addEventListener('ended', () => context.close(), { once: true });
    };
    play.close = () => context.close();
    return play;
  } catch {
    return null;
  }
}

function FieldIcon({ type }) {
  if (type === 'user') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
      </svg>
    );
  }

  if (type === 'email') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m4 7 8 6 8-6" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3" />
    </svg>
  );
}

function SuccessMark() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true">
      <path d="m6 14.5 5.2 5.2L22 8.8" />
    </svg>
  );
}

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

function AuthField({
  autoComplete,
  error,
  hint,
  icon,
  label,
  maxLength,
  minLength,
  name,
  onChange,
  placeholder,
  type = 'text',
  value,
}) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const fieldId = `auth-${name}`;
  const errorId = `${fieldId}-error`;

  return (
    <div className="auth-field-wrap">
      <label className="auth-label" htmlFor={fieldId}>
        <span className="sr-only">{label}</span>
      </label>
      <div className={`auth-input-shell${error ? ' auth-input-shell-error' : ''}`}>
        <span className="auth-field-icon">
          <FieldIcon type={icon} />
        </span>
        <input
          autoComplete={autoComplete}
          className="auth-input"
          id={fieldId}
          maxLength={maxLength}
          minLength={minLength}
          name={name}
          onChange={onChange}
          placeholder={placeholder}
          required
          type={type === 'password' && isPasswordVisible ? 'text' : type}
          value={value}
          aria-label={label}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
        />
        {type === 'password' && (
          <button
            aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
            aria-pressed={isPasswordVisible}
            className="auth-password-toggle"
            onClick={() => setIsPasswordVisible((visible) => !visible)}
            type="button"
          >
            <PasswordEye isOpen={isPasswordVisible} />
          </button>
        )}
      </div>
      {error && (
        <p className="auth-field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
      {!error && hint && <p className="auth-field-hint">{hint}</p>}
    </div>
  );
}

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  const { login, googleLogin, completeGoogleSignup, register, verifyRegister } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    username: '',
    identifier: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [signupVerify, setSignupVerify] = useState(null); // { email, maskedEmail }
  const [signupCode, setSignupCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [googlePending, setGooglePending] = useState(null);
  const [googleUsername, setGoogleUsername] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [status, setStatus] = useState('idle');
  const successTone = useRef(null);
  const pageRef = useRef(null);
  const cardRef = useRef(null);

  useEffect(() => {
    setSignupVerify(null);
    setSignupCode('');
    setResendCooldown(0);
    setGooglePending(null);
    setGoogleUsername('');
    setFieldErrors({});
    setErrorMessage('');
  }, [isSignup]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useLayoutEffect(() => {
    const page = pageRef.current;
    const card = cardRef.current;
    if (!page || !card) return undefined;

    const fitCard = () => {
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const pageStyle = window.getComputedStyle(page);
      const horizontalPadding =
        parseFloat(pageStyle.paddingLeft) + parseFloat(pageStyle.paddingRight);
      const verticalPadding =
        parseFloat(pageStyle.paddingTop) + parseFloat(pageStyle.paddingBottom);

      card.style.zoom = '1';
      card.style.maxHeight = 'none';
      card.style.overflowY = 'visible';
      const availableWidth = Math.max(1, width - horizontalPadding);
      const availableHeight = Math.max(1, height - verticalPadding);
      const scale = Math.min(
        1,
        availableWidth / card.offsetWidth,
        availableHeight / card.scrollHeight
      );
      card.style.zoom = String(scale);
    };

    fitCard();
    window.addEventListener('resize', fitCard);
    window.visualViewport?.addEventListener('resize', fitCard);

    return () => {
      window.removeEventListener('resize', fitCard);
      window.visualViewport?.removeEventListener('resize', fitCard);
    };
  }, [errorMessage, fieldErrors, googlePending, isSignup, signupVerify, values.password]);

  function updateField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: '' }));
    setErrorMessage('');
  }

  function getErrorFields(error) {
    const details = error?.details || [];
    return Object.fromEntries(
      details
        .filter((detail) => ['username', 'email', 'password'].includes(detail.field))
        .map((detail) => [detail.field, detail.message])
    );
  }

  function validateForm() {
    const errors = {};

    if (isSignup) {
      if (!values.username.trim()) {
        errors.username = 'Enter a username.';
      } else if (!/^[a-zA-Z0-9_]{3,30}$/.test(values.username.trim())) {
        errors.username = 'Use 3–30 letters, numbers, or underscores.';
      }

      const email = values.email.trim();
      if (!email) {
        errors.email = 'Enter an email address.';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.email = 'Enter a valid email.';
      }
    } else if (!values.identifier.trim()) {
      errors.identifier = 'Enter your email or username.';
    }

    const passwordLength = Array.from(values.password).length;
    if (!values.password) {
      errors.password = 'Enter a password.';
    } else if (isSignup && passwordLength < 12) {
      errors.password = `Enter ${12 - passwordLength} more characters.`;
    } else if (isSignup && passwordLength > 128) {
      errors.password = 'Use no more than 128 characters.';
    }

    if (isSignup && values.password !== values.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    return errors;
  }

  async function finishSuccess() {
    await delay(SUCCESS_DELAY_MS);
    setStatus('success');
    try {
      successTone.current?.();
    } catch {
      // Audio is decorative; never fail auth over audio context issues.
    }
    await delay(SUCCESS_DISPLAY_MS);
    navigate('/', { replace: true });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (status === 'loading' || status === 'success') return;

    setErrorMessage('');
    const validationErrors = validateForm();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setStatus('loading');
    successTone.current = createSuccessTone();

    try {
      const result = isSignup
        ? await register({
            username: values.username,
            email: values.email,
            password: values.password,
          })
        : await login({
            identifier: values.identifier,
            password: values.password,
          });

      if (isSignup && result?.verificationRequired) {
        try {
          successTone.current?.close?.();
        } catch {
          // Ignore audio cleanup errors
        }
        setSignupVerify({
          email: result.email || values.email.trim().toLowerCase(),
          maskedEmail: result.maskedEmail || values.email.trim(),
        });
        setSignupCode('');
        setResendCooldown(30);
        setStatus('idle');
        return;
      }

      await finishSuccess();
    } catch (error) {
      try {
        successTone.current?.close?.();
      } catch {
        // Ignore audio cleanup errors
      }
      const serverFieldErrors = getErrorFields(error);
      setFieldErrors(serverFieldErrors);
      setErrorMessage(
        Object.keys(serverFieldErrors).length === 0
          ? error?.message ||
              `Unable to ${isSignup ? 'create your account' : 'sign in'} right now. Please try again.`
          : ''
      );
      setStatus('idle');
    }
  }

  async function handleVerifySignupCode(event) {
    event.preventDefault();
    if (status === 'loading' || status === 'success' || !signupVerify) return;

    const digits = signupCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setErrorMessage('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setErrorMessage('');
    setStatus('loading');
    successTone.current = createSuccessTone();

    try {
      await verifyRegister({ email: signupVerify.email, code: digits });
      await finishSuccess();
    } catch (error) {
      try {
        successTone.current?.close?.();
      } catch {
        // Ignore audio cleanup errors
      }
      setErrorMessage(error?.message || 'Invalid or expired verification code.');
      setStatus('idle');
    }
  }

  async function handleResendSignupCode() {
    if (status === 'loading' || resendCooldown > 0) return;
    setErrorMessage('');
    setStatus('loading');
    try {
      await register({
        username: values.username,
        email: values.email,
        password: values.password,
      });
      setResendCooldown(30);
    } catch (error) {
      setErrorMessage(error?.message || 'Could not resend verification code.');
    } finally {
      setStatus('idle');
    }
  }

  async function handleGoogleCredential(credential) {
    if (status === 'loading' || status === 'success') return;
    setErrorMessage('');
    setFieldErrors({});
    setStatus('loading');
    successTone.current = createSuccessTone();

    try {
      const result = await googleLogin(credential);
      if (result?.needsUsername) {
        try {
          successTone.current?.close?.();
        } catch {
          // Ignore audio cleanup errors
        }
        setGooglePending(result);
        setGoogleUsername(result.suggestedUsername || '');
        setStatus('idle');
        return;
      }

      await finishSuccess();
    } catch (error) {
      try {
        successTone.current?.close?.();
      } catch {
        // Ignore audio cleanup errors
      }
      setErrorMessage(error?.message || 'Unable to sign in with Google right now.');
      setStatus('idle');
    }
  }

  async function handleCompleteGoogleSignup(event) {
    event.preventDefault();
    if (status === 'loading' || status === 'success' || !googlePending) return;

    const trimmedUsername = googleUsername.trim();
    if (!trimmedUsername) {
      setFieldErrors({ username: 'Enter a username.' });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(trimmedUsername)) {
      setFieldErrors({ username: 'Use 3–30 letters, numbers, or underscores.' });
      return;
    }

    setFieldErrors({});
    setErrorMessage('');
    setStatus('loading');
    successTone.current = createSuccessTone();

    try {
      await completeGoogleSignup({
        pendingToken: googlePending.pendingToken,
        username: trimmedUsername,
      });
      await finishSuccess();
    } catch (error) {
      try {
        successTone.current?.close?.();
      } catch {
        // Ignore audio cleanup errors
      }
      const serverFieldErrors = getErrorFields(error);
      setFieldErrors(serverFieldErrors);
      setErrorMessage(
        Object.keys(serverFieldErrors).length === 0
          ? error?.message || 'Unable to finish Google sign-up. Please try again.'
          : ''
      );
      setStatus('idle');
    }
  }

  return (
    <main className="auth-page honeycomb-subtle" ref={pageRef}>
      <section className="auth-card" ref={cardRef} aria-labelledby="auth-title">
        <Link aria-label="HivePost home" className="auth-brand" to="/">
          <HiveLogoMark className="auth-brand-logo" />
          <span>
            Hive<span className="auth-brand-accent">Post</span>
          </span>
        </Link>

        <div className="auth-heading">
          <h1 id="auth-title">
            {googlePending
              ? 'Choose your handle'
              : signupVerify
                ? 'Verify your email'
                : isSignup
                  ? 'Join HivePost'
                  : 'Sign in to HivePost'}
          </h1>
          <p>
            {googlePending
              ? 'Pick a unique HivePost username to finish setting up your account.'
              : signupVerify
                ? `Enter the 6-digit code we sent to ${signupVerify.maskedEmail}.`
                : isSignup
                  ? 'Claim your handle, join your favorite hives, and share ideas.'
                  : 'Your hives, saved threads, and conversations are waiting.'}
          </p>
        </div>

        {googlePending ? (
          <form className="auth-form" onSubmit={handleCompleteGoogleSignup} noValidate>
            <div className="auth-google-account">
              <HexAvatar
                name={googlePending.displayName || googlePending.email}
                src={googlePending.avatarUrl}
                size="sm"
              />
              <div className="auth-google-account-meta">
                {googlePending.displayName && (
                  <p className="auth-google-account-name">{googlePending.displayName}</p>
                )}
                <p className="auth-google-account-email">{googlePending.email}</p>
              </div>
            </div>

            <AuthField
              autoComplete="username"
              error={fieldErrors.username}
              hint="3–30 letters, numbers, or underscores. Shown as u/your_handle."
              icon="user"
              label="Username"
              maxLength={30}
              minLength={3}
              name="username"
              onChange={(event) => {
                setGoogleUsername(event.target.value);
                setFieldErrors((current) => ({ ...current, username: '' }));
                setErrorMessage('');
              }}
              placeholder="Choose a username"
              value={googleUsername}
            />

            {errorMessage && (
              <p className="auth-error-banner" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              className={`auth-submit${status === 'success' ? ' auth-submit-success' : ''}`}
              disabled={status === 'loading' || status === 'success'}
              type="submit"
              aria-live="polite"
              aria-busy={status === 'loading'}
            >
              {status === 'loading' ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Creating account</span>
                </>
              ) : status === 'success' ? (
                <>
                  <span className="auth-checkmark">
                    <SuccessMark />
                  </span>
                  <span>Welcome to the hive</span>
                </>
              ) : (
                'Continue to HivePost'
              )}
            </button>

            <div className="auth-form-options" style={{ justifyContent: 'center' }}>
              <button
                type="button"
                className="auth-text-button"
                onClick={() => {
                  setGooglePending(null);
                  setGoogleUsername('');
                  setFieldErrors({});
                  setErrorMessage('');
                }}
              >
                Use a different account
              </button>
            </div>
          </form>
        ) : signupVerify ? (
          <form className="auth-form" onSubmit={handleVerifySignupCode} noValidate>
            <div className="auth-field-wrap">
              <label className="auth-label" htmlFor="auth-signup-code">
                <span className="sr-only">6-digit verification code</span>
              </label>
              <div className="auth-input-shell">
                <input
                  id="auth-signup-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  placeholder="000000"
                  value={signupCode}
                  onChange={(e) => {
                    setSignupCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setErrorMessage('');
                  }}
                  className="auth-input text-center font-mono text-xl font-bold tracking-[0.45em]"
                />
              </div>
            </div>

            {errorMessage && (
              <p className="auth-error-banner" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              className={`auth-submit${status === 'success' ? ' auth-submit-success' : ''}`}
              disabled={status === 'loading' || status === 'success' || signupCode.length !== 6}
              type="submit"
              aria-live="polite"
              aria-busy={status === 'loading'}
            >
              {status === 'loading' ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Verifying code</span>
                </>
              ) : status === 'success' ? (
                <>
                  <span className="auth-checkmark">
                    <SuccessMark />
                  </span>
                  <span>Welcome to the hive</span>
                </>
              ) : (
                'Verify & Create Account'
              )}
            </button>

            <div className="auth-form-options" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="auth-text-button"
                onClick={() => {
                  setSignupVerify(null);
                  setSignupCode('');
                  setErrorMessage('');
                }}
              >
                Edit details
              </button>
              <button
                type="button"
                className="auth-text-button"
                disabled={status === 'loading' || resendCooldown > 0}
                onClick={handleResendSignupCode}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
            </div>
          </form>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {isSignup ? (
            <>
              <AuthField
                autoComplete="username"
                error={fieldErrors.username}
                icon="user"
                label="Username"
                maxLength={30}
                minLength={3}
                name="username"
                onChange={updateField}
                placeholder="Username"
                value={values.username}
              />
              <AuthField
                autoComplete="email"
                error={fieldErrors.email}
                icon="email"
                label="Email"
                maxLength={254}
                name="email"
                onChange={updateField}
                placeholder="Email"
                type="email"
                value={values.email}
              />
            </>
          ) : (
            <AuthField
              autoComplete="username"
              error={fieldErrors.identifier}
              icon="email"
              label="Email or username"
              name="identifier"
              onChange={updateField}
              placeholder="Email or username"
              value={values.identifier}
            />
          )}

          <AuthField
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            error={fieldErrors.password}
            hint={
              isSignup &&
              values.password.length > 0 &&
              Array.from(values.password).length < 12 &&
              `Enter ${12 - Array.from(values.password).length} more characters.`
            }
            icon="password"
            label="Password"
            maxLength={isSignup ? 128 : 1024}
            minLength={isSignup ? 12 : undefined}
            name="password"
            onChange={updateField}
            placeholder="Password"
            type="password"
            value={values.password}
          />

          {isSignup && (
            <AuthField
              autoComplete="new-password"
              error={fieldErrors.confirmPassword}
              icon="password"
              label="Confirm password"
              name="confirmPassword"
              onChange={updateField}
              placeholder="Confirm password"
              type="password"
              value={values.confirmPassword}
            />
          )}

          {!isSignup && (
            <div className="auth-form-options">
              <Link className="auth-text-button" to="/forgot-password">
                Forgot password?
              </Link>
            </div>
          )}

          {errorMessage && (
            <p className="auth-error-banner" role="alert">
              {errorMessage}
            </p>
          )}

          <button
            className={`auth-submit${status === 'success' ? ' auth-submit-success' : ''}`}
            disabled={status === 'loading' || status === 'success'}
            type="submit"
            aria-live="polite"
            aria-busy={status === 'loading'}
          >
            {status === 'loading' ? (
              <>
                <span className="auth-spinner" aria-hidden="true" />
                <span>{isSignup ? 'Creating account' : 'Signing in'}</span>
              </>
            ) : status === 'success' ? (
              <>
                <span className="auth-checkmark">
                  <SuccessMark />
                </span>
                <span>{isSignup ? 'Welcome to the hive' : 'Signed in'}</span>
              </>
            ) : isSignup ? (
              'Create Account'
            ) : (
              'Sign In'
            )}
          </button>
        </form>
        )}

        {!googlePending && (
          <p className="auth-switch">
            {isSignup ? 'Already in the hive?' : 'New to HivePost?'}{' '}
            <Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign In' : 'Join Now'}</Link>
          </p>
        )}

        {!signupVerify && !googlePending && (
          <GoogleSignInButton
            mode={isSignup ? 'signup' : 'login'}
            disabled={status === 'loading' || status === 'success'}
            withDivider
            onCredential={handleGoogleCredential}
            onError={(msg) => setErrorMessage(msg)}
          />
        )}

        <p className="auth-legal">
          By continuing, you agree to keep HivePost welcoming, constructive, and respectful.
        </p>
      </section>
    </main>
  );
}
