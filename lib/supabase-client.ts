import { createClient } from '@supabase/supabase-js';

// Fall back to harmless placeholders when env vars are missing so that
// `next build` prerendering does not crash on a fresh clone. Real values
// come from .env.local (see .env.example); without them, Supabase calls
// will fail at runtime with a clear network/auth error instead.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

export const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

export const supabaseUrl = url;
export const supabaseAnonKey = anonKey;
