-- Facebook Page connection (Meta Graph API). Token hanya service_role:
-- kolom token tidak pernah bisa dibaca browser (column privileges,
-- pola sama youtube_connections). Profil pribadi tidak bisa dipublish
-- lewat Graph API; tabel ini khusus Page yang dikelola user.
CREATE TABLE IF NOT EXISTS public.facebook_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  fb_user_id text,
  fb_user_name text,
  pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  selected_page_id text,
  selected_page_name text,
  scopes text,
  status text NOT NULL DEFAULT 'connected',
  user_access_token text,
  page_access_tokens jsonb NOT NULL DEFAULT '{}'::jsonb,
  token_expires_at timestamptz,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.facebook_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.facebook_connections FROM PUBLIC;
REVOKE ALL ON TABLE public.facebook_connections FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.facebook_connections FROM authenticated;
GRANT SELECT (id, user_id, fb_user_id, fb_user_name, pages, selected_page_id,
  selected_page_name, scopes, status, token_expires_at, connected_at, updated_at)
  ON TABLE public.facebook_connections TO authenticated;
GRANT DELETE ON TABLE public.facebook_connections TO authenticated;
GRANT ALL ON TABLE public.facebook_connections TO service_role;
DROP POLICY IF EXISTS facebook_connections_owner ON public.facebook_connections;
CREATE POLICY facebook_connections_owner ON public.facebook_connections
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
COMMENT ON TABLE public.facebook_connections IS
  'Facebook Page OAuth connection; tokens service_role only, never readable by browser.';
