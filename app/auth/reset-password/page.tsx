'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Youtube, Lock, ArrowRight, AlertCircle, Loader2 } from 'lucide-react';
import { useAuth, MIN_PASSWORD_LENGTH } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';

// Halaman tujuan link reset password dari email Supabase Auth.
// Link membawa token recovery di URL; supabase-js menukarnya jadi session
// sementara (event PASSWORD_RECOVERY). Tanpa session itu, password tidak
// bisa diganti dari halaman ini — user harus minta link baru.
export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const { updatePassword } = useAuth();
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session) setHasRecoverySession(true);
      setCheckingSession(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session) {
        setHasRecoverySession(true);
        setCheckingSession(false);
      }
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setLoading(true);
    const { error } = await updatePassword(password);
    setLoading(false);
    if (error) {
      toast.error(error);
    } else {
      toast.success('Password updated. Please sign in with your new password.');
      await supabase.auth.signOut();
      router.push('/auth/sign-in');
    }
  };

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-x-clip bg-background p-4">
      <div className="absolute left-1/2 top-0 -z-10 h-[400px] w-[min(600px,100vw)] -translate-x-1/2 rounded-full bg-primary/20 blur-[120px]" />
      <div className="absolute right-0 top-40 -z-10 h-[300px] w-[min(300px,80vw)] rounded-full bg-accent/15 blur-[100px]" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="mb-8 text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent neon-glow">
              <Youtube className="h-6 w-6 text-white" />
            </div>
            <span className="font-display text-xl font-bold">
              CreatorOS<span className="text-primary"> AI</span>
            </span>
          </Link>
        </div>

        <Card className="glass-strong p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold">Set New Password</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose a new password of at least {MIN_PASSWORD_LENGTH} characters.
          </p>

          {checkingSession ? (
            <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Verifying your reset link...
            </div>
          ) : !hasRecoverySession ? (
            <div className="mt-6 space-y-4">
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                This reset link is invalid or has expired, or you opened this
                page without a reset link. Request a new link and open it
                from your email.
              </p>
              <Button asChild className="min-h-11 w-full bg-gradient-to-r from-primary to-accent text-white">
                <Link href="/auth/forgot-password">Request a new reset link</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">New Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                    className="h-11 pl-10"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Confirm New Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat your new password"
                    className="h-11 pl-10"
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                disabled={loading}
                className="min-h-11 w-full bg-gradient-to-r from-primary to-accent text-white"
              >
                {loading ? 'Updating password...' : 'Update Password'}
                {!loading && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Remember your password?{' '}
            <Link href="/auth/sign-in" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </Card>
      </motion.div>
    </div>
  );
}
