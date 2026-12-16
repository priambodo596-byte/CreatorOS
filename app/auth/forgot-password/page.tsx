'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import {
  AuthShell,
  EmailField,
  FormError,
  SubmitLabel,
} from '../_components/auth-shell';
import { translateAuthError } from '../_components/auth-errors';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { resetPassword } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await resetPassword(email);
    setLoading(false);
    if (error) {
      setError(translateAuthError(error));
    } else {
      setSent(true);
    }
  };

  return (
    <AuthShell
      title="Lupa kata sandi"
      description="Masukkan email akunmu, kami kirimkan link untuk membuat kata sandi baru."
    >
      {sent ? (
        <div className="mt-6 space-y-4">
          <p
            role="status"
            className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm leading-relaxed text-muted-foreground"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span className="min-w-0">
              Jika ada akun dengan email{' '}
              <span className="break-all font-medium text-foreground">
                {email}
              </span>
              , link reset kata sandi sedang dikirim. Periksa kotak masuk
              (dan folder spam), lalu buka link tersebut untuk membuat kata
              sandi baru.
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full"
            onClick={() => setSent(false)}
          >
            Gunakan email lain
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <FormError message={error} />
          <EmailField id="forgot-email" value={email} onChange={setEmail} />
          <Button type="submit" disabled={loading} className="min-h-11 w-full">
            <SubmitLabel loading={loading} loadingText="Mengirim link…">
              Kirim link reset
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </SubmitLabel>
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        <Link
          href="/auth/sign-in"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Kembali ke halaman masuk
        </Link>
      </p>
    </AuthShell>
  );
}
