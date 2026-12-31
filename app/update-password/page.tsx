'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormBanner } from '@/components/ui/form-banner';

/**
 * Landing point for the password-reset email. Two link shapes are accepted:
 * - `?token_hash=` (our email template, see docs/SUPABASE_SETUP.md): the
 *   one-time token is spent only on submit, so a mail scanner opening the link
 *   cannot burn it, and it works in any browser.
 * - `?code=` (Supabase's default template): exchanged by the client on load.
 * Anything else, including Supabase's `?error=` redirect, is a dead link.
 */
export default function UpdatePasswordPage() {
  const router = useRouter();
  const [status, setStatus] = useState<'verifying' | 'ready' | 'invalid'>('verifying');
  const tokenHash = useRef<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    tokenHash.current = params.get('token_hash');

    if (tokenHash.current) {
      setStatus('ready');
    } else if (params.has('code')) {
      // The client exchanges the code on init and strips it from the URL. If it
      // is still there the exchange failed, or never ran because the link was
      // opened in a different browser from the one that asked for it.
      createClient()
        .auth.initialize()
        .then(({ error: linkError }) => {
          const unspent = new URLSearchParams(window.location.search).has('code');
          setStatus(linkError || unspent ? 'invalid' : 'ready');
        });
    } else {
      setStatus('invalid');
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setLoading(true);
    const supabase = createClient();

    if (tokenHash.current) {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        type: 'recovery',
        token_hash: tokenHash.current,
      });
      if (verifyError) {
        if (verifyError.code === 'otp_expired') setStatus('invalid');
        else setError('We could not verify your reset link right now. Please try again.');
        setLoading(false);
        return;
      }
      // Spent: a retry after a failed update must not verify it again.
      tokenHash.current = null;
    }

    const { error: updateError } = await supabase.auth.updateUser({ password });

    if (updateError) {
      setError('We could not update your password right now. Please try again.');
      setLoading(false);
      return;
    }

    // Whoever else was signed in, perhaps the reason for the new password, is out.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
    router.push('/dashboard');
  }

  if (status === 'verifying') {
    return (
      <main className="min-h-screen flex items-center justify-center px-6">
        <p className="font-mono text-stone-400 text-sm inline-flex items-center gap-2">
          <Spinner />
          Verifying reset link...
        </p>
      </main>
    );
  }

  if (status === 'invalid') {
    return (
      <main className="min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm text-center space-y-4">
          <FormBanner message="This reset link is invalid or has expired." />
          <a
            href="/reset-password"
            className="inline-block font-mono text-sm text-amber-500 hover:text-amber-400 transition-colors"
          >
            Request a new one
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-2">
          <h1 className="font-serif text-3xl text-stone-100">Set new password</h1>
          <p className="text-stone-500 text-sm font-mono">Choose a new password for your account.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="new-password"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input
              id="confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••••••"
              autoComplete="new-password"
              required
            />
          </div>

          {error && <FormBanner message={error} variant="error" />}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <Spinner />
                Updating...
              </span>
            ) : (
              'Update password'
            )}
          </Button>
        </form>
      </div>
    </main>
  );
}
