/*
# Integration connection record tables (from restored main 486c0d3)

The restored Integrations Center (ConnectionsPanel + lib/integrations.ts)
reads/writes google_connections, ai_provider_keys, social_connections,
automation_connections and notification_channels, but no migration ever
created them, so a fresh database breaks those tabs. These are manual
connection records owned by the user, not OAuth connections.

ai_provider_keys.api_key is write-only for the browser (column privileges,
same pattern as 20261216091000/20261216100000): lib/integrations.ts selects
explicit columns that exclude api_key. Encryption at rest is still not done.

Idempotent: CREATE TABLE IF NOT EXISTS, DROP POLICY IF EXISTS, REVOKE/GRANT.
*/
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.google_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'google',
  account_email text,
  status text NOT NULL DEFAULT 'manual',
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.ai_provider_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  name text NOT NULL DEFAULT '',
  api_key text,
  status text NOT NULL DEFAULT 'configured',
  is_active boolean NOT NULL DEFAULT true,
  quota_used bigint,
  quota_limit bigint,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.social_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL,
  account_name text,
  account_id text,
  status text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.automation_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  provider text NOT NULL,
  status text NOT NULL DEFAULT 'manual',
  health_status text,
  last_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.notification_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL,
  target text,
  events text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['google_connections','social_connections','automation_connections','notification_channels'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_owner_all', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())', t || '_owner_all', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (user_id, created_at DESC)', t || '_user_created_idx', t);
  END LOOP;
END $$;

ALTER TABLE public.ai_provider_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_provider_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_provider_keys FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.ai_provider_keys FROM authenticated;
GRANT SELECT (id, user_id, provider, name, status, is_active, quota_used,
  quota_limit, last_used_at, created_at, updated_at)
  ON TABLE public.ai_provider_keys TO authenticated;
GRANT INSERT (id, user_id, provider, name, api_key, status, is_active,
  quota_used, quota_limit, last_used_at, created_at, updated_at)
  ON TABLE public.ai_provider_keys TO authenticated;
GRANT UPDATE (provider, name, api_key, status, is_active, quota_used,
  quota_limit, last_used_at, updated_at)
  ON TABLE public.ai_provider_keys TO authenticated;
GRANT DELETE ON TABLE public.ai_provider_keys TO authenticated;
GRANT ALL ON TABLE public.ai_provider_keys TO service_role;
DROP POLICY IF EXISTS ai_provider_keys_owner_all ON public.ai_provider_keys;
CREATE POLICY ai_provider_keys_owner_all ON public.ai_provider_keys
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX IF NOT EXISTS ai_provider_keys_user_created_idx
  ON public.ai_provider_keys (user_id, created_at DESC);
COMMENT ON COLUMN public.ai_provider_keys.api_key IS
  'Write-only for browser sessions (column privileges); readable by service_role only.';
