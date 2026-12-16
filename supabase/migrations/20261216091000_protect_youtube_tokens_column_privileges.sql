/*
# Stop the frontend from reading YouTube OAuth tokens (column privileges)

Audit 2026-12-16, P0-3 (token/RLS part only; OAuth scope and redirect URI
are Edge Function changes, out of scope here).

Before: `youtube_connections.access_token` / `refresh_token` were plain
text columns and the owner SELECT policy returned every column, so any
logged-in session (or XSS in the dashboard) could read the refresh token
through PostgREST and keep access to the channel.

Approach: column-level privileges, no schema move.
- The frontend only ever selects id / channel_id / channel_title /
  channel_thumbnail / connected_at (lib/youtube.ts getConnection,
  settings page) and DELETEs the row to disconnect. It never inserts or
  updates this table; connect/refresh happen in Edge Functions
  (youtube-oauth / youtube-sync / youtube-analytics / youtube-trending /
  youtube-publish) using the service-role key, which bypasses RLS and
  keeps full table privileges, so those flows are untouched.
- Therefore: revoke table-level SELECT/INSERT/UPDATE (etc.) from
  `authenticated`, grant back SELECT on the non-secret columns only, and
  keep DELETE for disconnect. `anon` and PUBLIC lose everything.
  `SELECT *` as authenticated now fails with permission denied instead of
  leaking tokens; the explicit column lists in the code keep working.
- RLS stays enabled with the existing owner policies (defense in depth:
  privileges decide which columns, RLS decides which rows).

api_integrations.credentials / webhooks.secret: same exposure pattern, but
NOT column-revoked here because the current frontend would break --
lib/automation.ts uses select('*') for both, writes credentials/secret
from the browser, falls back to existing.credentials on upsert, and the
webhooks page displays/copies webhook.secret. Revoking SELECT on those
columns today would break fetch/insert/update returning rows. What is
done now: anon/PUBLIC lose all access and RLS is re-asserted. To finish
the job later, first change lib/automation.ts to explicit column lists
(excluding credentials/secret) and stop reading existing.credentials,
then apply the same REVOKE + column GRANT pattern. Until then those two
values remain readable by their owner session only (RLS owner-scoped).

Encryption at rest for the tokens themselves is not done here (needs an
app/Edge Function change to encrypt on write and decrypt on read).
*/

-- ============================================================
-- youtube_connections: tokens become service-role only
-- ============================================================
ALTER TABLE public.youtube_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.youtube_connections FROM PUBLIC;
REVOKE ALL ON TABLE public.youtube_connections FROM anon;

-- Remove broad table privileges from the browser role. Column privileges
-- cannot be subtracted from a table-level grant, so the table grant goes
-- first and only safe columns are granted back below. DELETE is kept
-- (disconnectYouTube) and re-granted explicitly.
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.youtube_connections FROM authenticated;

GRANT SELECT (
  id,
  user_id,
  channel_id,
  channel_title,
  channel_thumbnail,
  token_expires_at,
  scope,
  connected_at,
  updated_at
) ON TABLE public.youtube_connections TO authenticated;

GRANT DELETE ON TABLE public.youtube_connections TO authenticated;

-- Edge Functions (service-role REST) keep full access.
GRANT ALL ON TABLE public.youtube_connections TO service_role;

COMMENT ON COLUMN public.youtube_connections.access_token IS
  'OAuth access token. Service-role only: no SELECT privilege for anon/authenticated (migration 20261216091000).';
COMMENT ON COLUMN public.youtube_connections.refresh_token IS
  'OAuth refresh token. Service-role only: no SELECT privilege for anon/authenticated (migration 20261216091000).';

-- ============================================================
-- api_integrations / webhooks: close anon, keep owner access
-- (see header for why credentials/secret are not column-revoked yet)
-- ============================================================
ALTER TABLE public.api_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.api_integrations FROM PUBLIC;
REVOKE ALL ON TABLE public.api_integrations FROM anon;
REVOKE ALL ON TABLE public.webhooks FROM PUBLIC;
REVOKE ALL ON TABLE public.webhooks FROM anon;

-- Explicit owner CRUD for the browser role (RLS still scopes rows),
-- in case default privileges on the live project differ.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.api_integrations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.webhooks TO authenticated;

GRANT ALL ON TABLE public.api_integrations TO service_role;
GRANT ALL ON TABLE public.webhooks TO service_role;

COMMENT ON COLUMN public.api_integrations.credentials IS
  'Integration credentials written by the frontend. Owner-readable via RLS today; column-revoke pending frontend explicit-column change (migration 20261216091000).';
COMMENT ON COLUMN public.webhooks.secret IS
  'Webhook signing secret generated/displayed by the frontend. Owner-readable via RLS today; column-revoke pending frontend explicit-column change (migration 20261216091000).';
