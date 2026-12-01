#!/usr/bin/env bash
# Imports the local SMTP credential and the three workflows into the running
# n8n container, then activates them. Safe to re-run: imports overwrite by id.
#
# The credential file holds no secret (Mailpit needs no password). For a real
# SMTP server, create the credential in the n8n UI instead; it is stored
# encrypted inside n8n and never touches the repo.
set -euo pipefail
cd "$(dirname "$0")/.."

n8n() { docker compose exec -T n8n n8n "$@"; }

n8n import:credentials --input=/lendloop/credentials/mailpit-smtp.json
n8n import:workflow --separate --input=/lendloop/workflows
for id in LLerrorHandler01 LLloanEventNotif LLoverdueRemind1; do
  n8n publish:workflow --id="$id"
done
# Activation only takes effect after a restart when done from the CLI.
docker compose restart n8n
echo "n8n ready at http://localhost:5678 (emails land in http://localhost:8025)"
