#!/usr/bin/env python3
"""Run install-email-templates.mjs with the service-role surrogate.

Same mechanism as automation-worker-run.py: the real service-role key
lives in Muse's Secure Vault (custom.supabase-creatoros) and must never
be printed or stored; this wrapper passes only the hsurr: surrogate.
"""
import os, subprocess, sys
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

entry = dynamic_credential_entry("custom.supabase-creatoros", "access_token")
env = dict(os.environ)
env["SUPABASE_SERVICE_ROLE_KEY"] = str(entry["surrogate"]).strip()
script = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                      "install-email-templates.mjs")
raise SystemExit(subprocess.run(["node", script] + sys.argv[1:], env=env).returncode)
