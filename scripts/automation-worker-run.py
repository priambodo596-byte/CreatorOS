#!/usr/bin/env python3
"""Run automation-worker.mjs with the service-role surrogate.

The Node worker needs SUPABASE_SERVICE_ROLE_KEY in its environment, but the
real key lives in Muse's Secure Vault (custom.supabase-creatoros) and must
never be printed or stored. This wrapper fetches the hsurr: surrogate (not
the real key) and passes it as the env value; Sentinel swaps it for the real
credential on the approved outbound request to the Supabase host, the same
mechanism the Python workers use via add_surrogate_to_request.

Usage: python3 scripts/automation-worker-run.py [list|run] [args...]
"""
import os, subprocess, sys
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

entry = dynamic_credential_entry("custom.supabase-creatoros", "access_token")
env = dict(os.environ)
env["SUPABASE_SERVICE_ROLE_KEY"] = str(entry["surrogate"]).strip()
worker = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                      "automation-worker.mjs")
raise SystemExit(subprocess.run(
    ["node", worker] + sys.argv[1:], env=env).returncode)
