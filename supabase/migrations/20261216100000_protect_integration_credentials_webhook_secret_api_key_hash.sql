/*
# Make api_integrations.credentials / webhooks.secret / api_keys.key_hash
# write-only for the browser (column privileges)

Audit 2026-12-16, P0-3 remainder + P1: these three values were readable by
their owner session through PostgREST because lib/automation.ts used
select('*') and the owner SELECT policy returns every column. Any logged-in
session (or XSS in the dashboard) could read stored integration credentials
and webhook signing secrets back out.

Prerequisite (done in the same change): lib/automation.ts now uses explicit
column lists that exclude credentials/secret/key_hash, never reads
existing.credentials on upsert, treats an empty webhook secret on update as
"keep the stored one", and only echoes the just-supplied webhook secret from
insertWebhook so the UI can show it once without selecting it back.
app/dashboard/settings/page.tsx likewise selects explicit api_keys columns.

Approach: same column-privilege pattern as
20261216091000_protect_youtube_tokens_column_privileges.sql.
- Revoke table-level SELECT/INSERT/UPDATE/DELETE from `authenticated`
  (column privileges cannot be subtracted from a table-level grant).
- Grant back SELECT on the non-secret columns only.
- Grant INSERT/UPDATE on all columns including the secret one: the browser
  still writes/rotates these values, it just can never read them back.
  (UPDATE ... WHERE id = ... needs SELECT on id, which is granted; the RLS
  policies reference user_id, also granted.)
- Keep DELETE for the existing delete flows.
- `anon` and PUBLIC lose everything. `service_role` keeps full access.
- RLS stays enabled with the existing owner policies (privileges decide
  which columns, RLS decides which rows).

Idempotent: REVOKE/GRANT/COMMENT can be re-run safely.

Encryption at rest for credentials/secret is still not done (needs an
app/Edge Function change to encrypt on write and decrypt on read).
*/

-- ============================================================
-- webhooks: secret becomes write-only
-- ============================================================
ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.webhooks FROM PUBLIC;
REVOKE ALL ON TABLE public.webhooks FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.webhooks FROM authenticated;

GRANT SELECT (
  id, user_id, name, url, event_types, is_active, last_triggered_at,
  last_status, last_response_code, delivery_count, failure_count,
  created_at, updated_at
) ON TABLE public.webhooks TO authenticated;

GRANT INSERT (
  id, user_id, name, url, event_types, secret, is_active,
  last_triggered_at, last_status, last_response_code, delivery_count,
  failure_count, created_at, updated_at
) ON TABLE public.webhooks TO authenticated;

GRANT UPDATE (
  name, url, event_types, secret, is_active, last_triggered_at,
  last_status, last_response_code, delivery_count, failure_count, updated_at
) ON TABLE public.webhooks TO authenticated;

GRANT DELETE ON TABLE public.webhooks TO authenticated;
GRANT ALL ON TABLE public.webhooks TO service_role;

COMMENT ON COLUMN public.webhooks.secret IS
  'Webhook signing secret. Write-only for anon/authenticated: no SELECT privilege (migration 20261216100000); service-role can read it for delivery signing.';

-- ============================================================
-- api_integrations: credentials become write-only
-- ============================================================
ALTER TABLE public.api_integrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.api_integrations FROM PUBLIC;
REVOKE ALL ON TABLE public.api_integrations FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.api_integrations FROM authenticated;

GRANT SELECT (
  id, user_id, provider, name, status, quota_used, quota_limit,
  rate_limit_remaining, last_sync_at, health_status, metadata,
  created_at, updated_at
) ON TABLE public.api_integrations TO authenticated;

GRANT INSERT (
  id, user_id, provider, name, status, credentials, quota_used, quota_limit,
  rate_limit_remaining, last_sync_at, health_status, metadata,
  created_at, updated_at
) ON TABLE public.api_integrations TO authenticated;

GRANT UPDATE (
  provider, name, status, credentials, quota_used, quota_limit,
  rate_limit_remaining, last_sync_at, health_status, metadata, updated_at
) ON TABLE public.api_integrations TO authenticated;

GRANT DELETE ON TABLE public.api_integrations TO authenticated;
GRANT ALL ON TABLE public.api_integrations TO service_role;

COMMENT ON COLUMN public.api_integrations.credentials IS
  'Integration credentials. Write-only for anon/authenticated: no SELECT privilege (migration 20261216100000); service-role only read.';

-- ============================================================
-- api_keys: key_hash becomes write-only
-- ============================================================
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.api_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.api_keys FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.api_keys FROM authenticated;

GRANT SELECT (
  id, user_id, name, key_prefix, last_used_at, created_at
) ON TABLE public.api_keys TO authenticated;

GRANT INSERT (
  id, user_id, name, key_prefix, key_hash, last_used_at, created_at
) ON TABLE public.api_keys TO authenticated;

GRANT UPDATE (
  name, last_used_at
) ON TABLE public.api_keys TO authenticated;

GRANT DELETE ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_keys TO service_role;

COMMENT ON COLUMN public.api_keys.key_hash IS
  'SHA-256 hash of the API key. Write-only for anon/authenticated: no SELECT privilege (migration 20261216100000).';
