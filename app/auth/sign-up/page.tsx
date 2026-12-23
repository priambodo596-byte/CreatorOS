'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useAuth, MIN_PASSWORD_LENGTH } from '@/lib/auth-context';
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

export default function SignUpPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { signUp, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user) router.push(safeNext());
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`);
      return;
    }
    setError(null);
    setLoading(true);
    const { error, needsEmailConfirmation } = await signUp(email, password);
    setLoading(false);
    if (error) {
      setError(translateAuthError(error));
    } else if (needsEmailConfirmation) {
      toast.success(
        'Akun dibuat. Periksa emailmu dan buka link konfirmasinya, lalu masuk.',
      );
      router.push('/auth/sign-in');
    } else {
      toast.success('Akun dibuat. Selamat datang di CreatorOS!');
      router.push(safeNext());
    }
  };

  return (
    <AuthShell
      title="Buat akun"
      description="Buat akun untuk masuk ke workspace CreatorOS dan membeli paket."
    >
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <FormError message={error} />
        <EmailField id="sign-up-email" value={email} onChange={setEmail} />
        <PasswordField
          id="sign-up-password"
          label="Kata sandi"
          value={password}
          onChange={setPassword}
          placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          hint={`Gunakan minimal ${MIN_PASSWORD_LENGTH} karakter yang sulit ditebak.`}
        />
        <Button type="submit" disabled={loading} className="min-h-11 w-full">
          <SubmitLabel loading={loading} loadingText="Membuat akun…">
            Buat akun
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </SubmitLabel>
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Sudah punya akun?{' '}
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
