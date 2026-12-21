import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../context/PreferencesContext.jsx';

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();

let gsiLoadPromise = null;

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google);
  }
  if (gsiLoadPromise) {
    return gsiLoadPromise;
  }

  gsiLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve(window.google);
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          if (window.google?.accounts?.id) {
            resolve(window.google);
          } else {
            gsiLoadPromise = null;
            existing.remove();
            reject(new Error('Google Sign-In did not initialize'));
          }
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          gsiLoadPromise = null;
          existing.remove();
          reject(new Error('Failed to load Google Sign-In'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google);
      } else {
        gsiLoadPromise = null;
        script.remove();
        reject(new Error('Google Sign-In did not initialize'));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      script.remove();
      reject(new Error('Failed to load Google Sign-In'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export default function GoogleSignInButton({
  mode = 'login',
  disabled = false,
  withDivider = false,
  onCredential,
  onError,
}) {
  const { prefs } = usePreferences();
  const isDark = prefs.theme === 'dark';
  const wrapperRef = useRef(null);
  const buttonHostRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;

    let cancelled = false;
    setReady(false);
    setFailed(false);

    loadGoogleIdentityScript()
      .then((google) => {
        if (cancelled || !buttonHostRef.current) return;

        google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response?.credential) {
              onCredentialRef.current?.(response.credential);
            } else {
              onErrorRef.current?.('Google Sign-In did not return a credential. Please try again.');
            }
          },
          ux_mode: 'popup',
          context: mode === 'signup' ? 'signup' : 'signin',
        });

        const host = buttonHostRef.current;
        host.innerHTML = '';
        const measuredWidth = wrapperRef.current?.clientWidth || 320;
        const width = Math.min(Math.max(Math.floor(measuredWidth), 220), 400);

        google.accounts.id.renderButton(host, {
          type: 'standard',
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width,
        });

        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          onErrorRef.current?.('Unable to load Google Sign-In right now.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isDark, mode]);

  if (!GOOGLE_CLIENT_ID) return null;

  return (
    <>
      {withDivider && (
        <div className="auth-divider" role="separator">
          <span>or</span>
        </div>
      )}
      <div
        ref={wrapperRef}
        className={`auth-google-wrap${disabled ? ' auth-google-disabled' : ''}`}
        aria-busy={!ready && !failed}
      >
        {!ready && !failed && (
          <div className="auth-google-skeleton" aria-hidden="true">
            Loading Google Sign-In…
          </div>
        )}
        <div
          ref={buttonHostRef}
          className="auth-google-host"
          style={{ display: ready ? 'flex' : 'none' }}
        />
      </div>
    </>
  );
}
