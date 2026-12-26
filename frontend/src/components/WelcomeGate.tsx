import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  FolderHeart,
  HeartHandshake,
  KeyRound,
  Lock,
  Sparkles,
} from 'lucide-react';
import type { UserIdentity } from '../types';
import {
  initGoogleAuth,
  initGoogleIdSignIn,
  isClientIdConfigured,
  renderGoogleSignInButton,
  resolveClientId,
  setRuntimeClientId,
} from '../services/googleAuth';
import { GoogleAuthorizeButton } from './GoogleAuthorizeButton';

interface WelcomeGateProps {
  user: UserIdentity | null;
  hasDriveAccess: boolean;
  inviteHubId: string | null;
  authError: string | null;
  busy: boolean;
  onUserSignedIn: (user: UserIdentity) => void;
  onAuthorizeDrive: () => void;
}

export const WelcomeGate: React.FC<WelcomeGateProps> = ({
  user,
  hasDriveAccess,
  inviteHubId,
  authError,
  busy,
  onUserSignedIn,
  onAuthorizeDrive,
}) => {
  const gsiBtnRef = useRef<HTMLDivElement | null>(null);
  const [clientIdInput, setClientIdInput] = useState(
    isClientIdConfigured() ? resolveClientId() : ''
  );
  const [configured, setConfigured] = useState(isClientIdConfigured());
  const [gsiReady, setGsiReady] = useState(false);

  useEffect(() => {
    if (!configured) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      const ok = initGoogleIdSignIn((signedInUser) => {
        onUserSignedIn(signedInUser);
      });
      if (ok) {
        initGoogleAuth();
        setGsiReady(true);
        if (gsiBtnRef.current) {
          renderGoogleSignInButton(gsiBtnRef.current);
        }
        window.clearInterval(timer);
      } else if (attempts > 40) {
        window.clearInterval(timer);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [configured, user, onUserSignedIn]);

  const handleSaveClientId = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = clientIdInput.trim();
    if (!cleaned.endsWith('.apps.googleusercontent.com')) return;
    setRuntimeClientId(cleaned);
    setConfigured(true);
  };

  return (
    <div className="min-h-dvh bg-linen px-4 py-8 sm:px-6 lg:py-14">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="BabyBaton logo"
              className="h-11 w-11 rounded-2xl shadow-card"
            />
            <div>
              <span className="font-display text-2xl font-semibold tracking-tight text-ink">
                BabyBaton
              </span>
              <p className="text-xs font-medium text-ink-muted">
                Pre-Delivery &amp; Newborn Care Hub
              </p>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-sand bg-white px-3.5 py-1.5 text-xs font-medium text-ink-muted sm:flex">
            <Lock className="h-3.5 w-3.5 text-sage" />
            <span>Private to your Google Drive</span>
          </div>
        </header>

        <main className="mt-10 grid items-start gap-8 lg:grid-cols-12 lg:gap-10">
          <section className="space-y-6 lg:col-span-7">
            {inviteHubId && (
              <div className="flex items-start gap-3 rounded-2xl border border-sage/30 bg-sage-soft p-4 text-sm text-sage-dark">
                <FolderHeart className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold">You were invited to a Family Hub</p>
                  <p className="mt-0.5 text-xs opacity-90">
                    Sign in with the Gmail address that received the invite to load your family&apos;s
                    shared checklists and care board automatically.
                  </p>
                </div>
              </div>
            )}

            <h1 className="font-display text-4xl font-semibold leading-[1.12] tracking-tight text-ink sm:text-5xl">
              Pass the baton calmly, from hospital bag to 3&nbsp;AM feeds.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
              Plan your final weeks before delivery, stay ahead of local and cross-border newborn
              paperwork, and coordinate every feed, diaper, and nap with partners and grandparents—all
              stored privately in your family&apos;s own Google Drive folder.
            </p>

            <div className="grid gap-3.5 sm:grid-cols-3">
              <div className="rounded-2xl border border-sand/80 bg-white p-4 shadow-card">
                <CalendarCheck className="h-5 w-5 text-terracotta" />
                <h2 className="mt-2.5 text-sm font-semibold text-ink">4-Stage Smart Plan</h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Tailored to your hospital, country, citizenship/visa needs, and caregivers.
                </p>
              </div>
              <div className="rounded-2xl border border-sand/80 bg-white p-4 shadow-card">
                <HeartHandshake className="h-5 w-5 text-sage" />
                <h2 className="mt-2.5 text-sm font-semibold text-ink">Visual Baton Board</h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  1-tap image cards show who last fed or changed baby so nobody guesses.
                </p>
              </div>
              <div className="rounded-2xl border border-sand/80 bg-white p-4 shadow-card">
                <Sparkles className="h-5 w-5 text-honey" />
                <h2 className="mt-2.5 text-sm font-semibold text-ink">Ask BabyBaton</h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Contextual checklists &amp; document guidance grounded in your family profile.
                </p>
              </div>
            </div>
          </section>

          <aside className="rounded-3xl border border-sand bg-white p-6 shadow-lifted sm:p-8 lg:col-span-5">
            <h2 className="font-display text-2xl font-semibold text-ink">
              {user ? `Welcome, ${user.name.split(' ')[0]}` : 'Open your Family Hub'}
            </h2>
            <p className="mt-1.5 text-sm text-ink-muted">
              BabyBaton only requests access to files it creates in your{' '}
              <span className="font-mono text-xs font-medium text-ink">BabyBaton_Family_Hub</span>{' '}
              folder. Your personal Drive files remain completely private.
            </p>

            {authError && (
              <div
                role="alert"
                className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-800"
              >
                {authError}
              </div>
            )}

            {!configured ? (
              <form onSubmit={handleSaveClientId} className="mt-5 space-y-4">
                <div className="rounded-2xl border border-honey/30 bg-honey-soft p-4 text-xs leading-relaxed text-ink">
                  <div className="flex items-center gap-2 font-semibold text-honey">
                    <KeyRound className="h-4 w-4" />
                    <span>Connect your Google OAuth Web Client ID</span>
                  </div>
                  <p className="mt-1.5 text-ink-muted">
                    Add your OAuth 2.0 Web Client ID (ending in{' '}
                    <code className="font-mono text-[11px]">.apps.googleusercontent.com</code>) in{' '}
                    <code className="font-mono text-[11px]">.env</code> or paste it below to sign in
                    immediately on this origin (<code className="font-mono text-[11px]">{window.location.origin}</code>).
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="oauth-client-id-input"
                    className="block text-xs font-semibold uppercase tracking-wide text-ink-muted"
                  >
                    Google OAuth Web Client ID
                  </label>
                  <input
                    id="oauth-client-id-input"
                    type="text"
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder="1234567890-abc.apps.googleusercontent.com"
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 font-mono text-xs text-ink outline-none transition focus:border-terracotta focus:bg-white"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[48px] w-full rounded-full bg-terracotta px-5 py-3 text-sm font-semibold text-white transition hover:bg-terracotta-dark"
                >
                  Continue with Client ID
                </button>
              </form>
            ) : (
              <div className="mt-6 space-y-5">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                        user ? 'bg-sage text-white' : 'bg-terracotta text-white'
                      }`}
                    >
                      {user ? <CheckCircle2 className="h-3.5 w-3.5" /> : '1'}
                    </span>
                    <span>Sign in with Google</span>
                  </div>
                  {user ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-sage/30 bg-sage-soft/70 p-3">
                      {user.picture ? (
                        <img
                          src={user.picture}
                          alt={user.name}
                          className="h-9 w-9 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sage text-sm font-bold text-white">
                          {user.name[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                        <p className="truncate text-xs text-ink-muted">{user.email}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-start gap-2">
                      <div ref={gsiBtnRef} className="min-h-[44px] w-full" />
                      {!gsiReady && (
                        <p className="text-xs text-ink-muted">Loading Google Sign-In…</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 border-t border-sand/70 pt-5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                        hasDriveAccess
                          ? 'bg-sage text-white'
                          : user
                          ? 'bg-terracotta text-white'
                          : 'bg-sand text-ink-muted'
                      }`}
                    >
                      2
                    </span>
                    <span>Connect Family Hub Drive Folder</span>
                  </div>

                  <GoogleAuthorizeButton
                    onClick={onAuthorizeDrive}
                    disabled={!user || busy}
                    fullWidth
                    label={
                      busy
                        ? 'Connecting to Google Drive…'
                        : inviteHubId
                        ? 'Open Shared Family Hub'
                        : 'Authorize Google Drive'
                    }
                  />

                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    Uses minimal <span className="font-mono">drive.file</span> scope. Tokens stay in
                    memory only and clear automatically on sign-out.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </main>
      </div>
    </div>
  );
};
