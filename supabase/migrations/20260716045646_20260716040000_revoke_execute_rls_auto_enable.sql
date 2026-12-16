-- Fix: rls_auto_enable() is a SECURITY DEFINER function that was executable
-- by anon and authenticated roles via /rest/v1/rpc/rls_auto_enable.
-- This is a maintenance helper that should only be run by the database owner.
-- Revoke EXECUTE from public, anon, and authenticated; keep it for service_role.
--
-- Replay fix (2026-12-16): no migration creates public.rls_auto_enable(), so
-- the bare REVOKEs failed on a fresh database and stopped `migration up` at
-- the second file. Guard each REVOKE with an existence check so fresh replay
-- is a no-op while databases that do have the function (e.g. created by the
-- platform/dashboard) still get the revokes. Editing this already-applied
-- file does not re-run it on the live database; it only affects fresh replay.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'rls_auto_enable'
      AND p.pronargs = 0
  ) THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC';
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM anon';
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM authenticated';
  END IF;
END $$;
