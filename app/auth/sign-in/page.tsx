'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  AuthShell,
  EmailField,
  FormError,
  PasswordField,
  SubmitLabel,
} from '../_components/auth-shell';
import { translateAuthError } from '../_components/auth-errors';


function safeNext(): string {
  if (typeof window === 'undefined') return '/dashboard';
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { signIn, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user) router.push(safeNext());
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);
    if (error) {
      setError(translateAuthError(error));
    } else {
      toast.success('Selamat datang kembali!');
      router.push(safeNext());
    }
  };

  return (
    <AuthShell
      title="Masuk"
      description="Masuk ke workspace CreatorOS-mu untuk melanjutkan pekerjaan channel."
    >
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <FormError message={error} />
        <EmailField id="sign-in-email" value={email} onChange={setEmail} />
        <PasswordField
          id="sign-in-password"
          label="Kata sandi"
          value={password}
          onChange={setPassword}
          placeholder="Kata sandimu"
          autoComplete="current-password"
        />
        <div className="text-right">
          <Link
            href="/auth/forgot-password"
            className="inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
          >
            Lupa kata sandi?
          </Link>
        </div>
        <Button type="submit" disabled={loading} className="min-h-11 w-full">
          <SubmitLabel loading={loading} loadingText="Memproses…">
            Masuk
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </SubmitLabel>
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Belum punya akun?{' '}
        <Link
          href="/auth/sign-up"
          className="font-medium text-primary hover:underline"
        >
          Buat akun
        </Link>
      </p>
    </AuthShell>
  );
}
