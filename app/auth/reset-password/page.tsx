'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, AlertCircle, Loader2 } from 'lucide-react';
import { useAuth, MIN_PASSWORD_LENGTH } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase-client';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  AuthShell,
  FormError,
  PasswordField,
  SubmitLabel,
} from '../_components/auth-shell';
import { translateAuthError } from '../_components/auth-errors';

// Halaman tujuan link reset password dari email Supabase Auth.
// Link membawa token recovery di URL; supabase-js menukarnya jadi session
// sementara (event PASSWORD_RECOVERY). Tanpa session itu, password tidak
// bisa diganti dari halaman ini — user harus minta link baru.
export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      setError(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Kata sandi baru dan konfirmasinya tidak sama. Ketik ulang keduanya.');
      return;
    }
    setError(null);
    setLoading(true);
    const { error } = await updatePassword(password);
    setLoading(false);
    if (error) {
      setError(translateAuthError(error));
    } else {
      toast.success('Kata sandi diperbarui. Silakan masuk dengan kata sandi barumu.');
      await supabase.auth.signOut();
      router.push('/auth/sign-in');
    }
  };

  return (
    <AuthShell
      title="Buat kata sandi baru"
      description={`Pilih kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`}
    >
      {checkingSession ? (
        <p
          role="status"
          className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Memeriksa link reset…
        </p>
      ) : !hasRecoverySession ? (
        <div className="mt-6 space-y-4">
          <p className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm leading-relaxed text-foreground">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <span className="min-w-0">
              Link reset ini tidak valid atau sudah kedaluwarsa, atau kamu
              membuka halaman ini tanpa link reset. Minta link baru, lalu
              buka link tersebut dari emailmu.
            </span>
          </p>
          <Button asChild className="min-h-11 w-full">
            <Link href="/auth/forgot-password">Minta link reset baru</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <FormError message={error} />
          <PasswordField
            id="reset-password"
            label="Kata sandi baru"
            value={password}
            onChange={setPassword}
            placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
          />
          <PasswordField
            id="reset-password-confirm"
            label="Ulangi kata sandi baru"
            value={confirmPassword}
            onChange={setConfirmPassword}
            placeholder="Ketik ulang kata sandi baru"
            autoComplete="new-password"
          />
          <Button type="submit" disabled={loading} className="min-h-11 w-full">
            <SubmitLabel loading={loading} loadingText="Menyimpan…">
              Simpan kata sandi baru
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </SubmitLabel>
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Ingat kata sandimu?{' '}
        <Link
          href="/auth/sign-in"
          className="font-medium text-primary hover:underline"
        >
          Masuk
        </Link>
      </p>
    </AuthShell>
  );
}
