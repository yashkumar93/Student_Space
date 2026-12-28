import { SoundToggle } from '@/components/ui/sound';
import React, { useRef, useState } from 'react';
import {
  CircleAlert,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { loginStudent } from '../lib/supabase';

import { ProgressiveBlur } from './ui/skiper-ui/skiper41';

import SkipperCanvas from './SkipperCanvas';
import { GlassActionButton } from './liquid-glass/glass-action-button';

const SIGN_IN_WAVE = ['#0b3fb8', '#0a6cff', '#5aa9ff', '#d6e9ff'];

export default function LoginPage({ onLoginSuccess, theme, onToggleTheme }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const signedInSession = useRef(null);

  const themeLabel = theme === 'dark' ? 'Use light theme' : 'Use dark theme';
  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  const handleSignIn = async () => {
    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      throw new Error('Please enter both your username and password.');
    }

    setError('');
    setIsSubmitting(true);

    const { data, error: authError } = await loginStudent(cleanUsername, password);

    if (authError || !data) {
      throw authError || new Error('Invalid username or password.');
    }

    signedInSession.current = data;
  };

  const handleSignInError = (authError) => {
    setIsSubmitting(false);
    setError(authError.message || 'Unable to sign in right now. Please try again.');
  };

  return (
    <main className="portal-login-shell" tabIndex={-1}>
      <div className="portal-login-showcase">
        <div className="login-scene" aria-hidden="true">
          <SkipperCanvas className="login-crowd-canvas" />
          <ProgressiveBlur position="bottom" height="3rem" backgroundColor="transparent" blurAmount="3px" className="login-scene-blur" />
        </div>
        <header className="portal-header">
          <div className="wrap portal-header-inner">
            <div className="portal-brand">
              <span>Student Space</span>
            </div>
            <div className="portal-nav-actions">
              <SoundToggle />
              {onToggleTheme && (
                <button
                  type="button"
                  className="portal-nav-button portal-theme-button"
                  data-slot="switch"
                  aria-pressed={theme === 'dark'}
                  onClick={onToggleTheme}
                  aria-label={themeLabel}
                  title={themeLabel}
                >
                  <ThemeIcon size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </header>

        <h1>Student <br />workspace</h1>
      </div>

      <section className="portal-login-form-pane" aria-labelledby="login-form-heading">
        <div className="portal-login-form-header">
          <h2 id="login-form-heading">Student sign in</h2>
          <p>Enter the credentials assigned to you.</p>
        </div>

        <form className="portal-login-form" onSubmit={(event) => event.preventDefault()} noValidate>
          <div className="portal-login-field">
            <label htmlFor="login-username">Username</label>
            <div className="portal-login-input-wrap">
              <User className="portal-login-input-icon" size={17} aria-hidden="true" />
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                required
                disabled={isSubmitting}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter your username"
              />
            </div>
          </div>

          <div className="portal-login-field">
            <label htmlFor="login-password">Password</label>
            <div className="portal-login-input-wrap">
              <Lock className="portal-login-input-icon" size={17} aria-hidden="true" />
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={isSubmitting}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter your password"
                style={{ paddingInlineEnd: '2.75rem' }}
              />
              <button
                type="button"
                className="portal-login-eye-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
                disabled={isSubmitting}
              >
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="portal-login-error" role="alert">
              <CircleAlert size={17} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <GlassActionButton
            type="submit"
            id="btn-student-login"
            size="lg"
            material="tinted"
            className="portal-login-glass-action bg-[#0a6cff] text-white"
            pendingLabel="Signing in"
            successLabel="Signed in"
            onAction={handleSignIn}
            onActionError={handleSignInError}
            sweep={{
              from: 'center',
              colors: SIGN_IN_WAVE,
              change: () => onLoginSuccess(signedInSession.current),
            }}
          >
            Sign in
          </GlassActionButton>
        </form>

        <p className="portal-login-footnote">
          Need help signing in? Contact your faculty coordinator.
        </p>
      </section>
    </main>
  );
}
