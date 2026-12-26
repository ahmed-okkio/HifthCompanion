'use client';
import { useState } from 'react';
import { useClientValue } from '@/hooks/useClientValue';
import { createClient } from '@/lib/supabase/client';
import Link from 'next/link';
import AuthBrand from '@/components/AuthBrand';
import PasswordInput from '@/components/PasswordInput';
import { useI18n } from '@/components/I18nProvider';
import { safeNext } from '@/lib/nextParam';

export default function LoginPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Resolved after mount to keep the ?next= carry-over out of SSR (hydration).
  const search = useClientValue(() => location.search, '');

  async function handleLogin() {
    if (!email || !password) { setError(t('auth.fillIn')); return; }
    setLoading(true);
    setError('');
    // A leftover dev mock-mode cookie swaps in the mock client, which can't sign in. A real login always means real mode.
    document.cookie = 'x-e2e-test=; Max-Age=0; path=/';
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    if (error) { setError(error.message); setLoading(false); }
    else window.location.assign(safeNext(new URLSearchParams(location.search).get('next')));
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 overflow-x-hidden bg-surface-app bg-radial-[120%_80%_at_50%_-10%] from-accent-muted to-transparent to-60%">
      <div className="w-full max-w-sm animate-fade-in-scale">
        <AuthBrand subtitle={t('auth.signInSubtitle')} />

        {/* Card */}
        <div className="card p-6 sm:p-8">
          <div className="flex flex-col gap-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold mb-1.5 text-secondary">
                {t('auth.email')}
              </label>
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleLogin()}
                placeholder="you@example.com"
                className="input"
                autoFocus
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold mb-1.5 text-secondary">
                {t('auth.password')}
              </label>
              <PasswordInput id="password" autoComplete="current-password" value={password} onChange={setPassword} onEnter={handleLogin} />
            </div>

            <Link href="/forgot-password" className="-mt-2 self-end inline-flex items-center min-h-11 text-xs font-semibold hover:underline text-green-600">
              {t('auth.forgotLink')}
            </Link>

            {error && (
              <div className="text-xs font-medium px-3 py-2 rounded-md animate-fade-in bg-danger-muted text-danger border border-danger-muted">
                {error}
              </div>
            )}

            <button
              onClick={handleLogin}
              disabled={loading} data-busy={loading || undefined}
              className="btn btn-primary w-full min-h-11 text-body mt-1"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  {t('auth.signingIn')}
                </span>
              ) : t('auth.signInAction')}
            </button>
          </div>
        </div>

        {/* Footer link */}
        <p className="text-center mt-5 text-sm text-muted">
          {t('auth.noAccount')}{' '}
          <Link href={`/signup${search}`}
                className="inline-flex items-center min-h-11 font-semibold hover:underline text-green-600">
            {t('auth.signUpLink')}
          </Link>
        </p>
      </div>
    </div>
  );
}
