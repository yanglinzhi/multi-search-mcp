#!/usr/bin/env bash
# Start SearchHub (multi-search-mcp) detached on liuyin, listening on 0.0.0.0:8899.
set -euo pipefail
cd "$(dirname "$0")"
if pgrep -f "searchhub serve -config ./searchhub.yaml" >/dev/null; then
  echo "already running: $(pgrep -af 'searchhub serve')"
  exit 0
fi
setsid nohup ./bin/searchhub serve -config ./searchhub.yaml > ./searchhub.log 2>&1 < /dev/null &
sleep 3
pgrep -af "searchhub serve"
ss -ltnp | grep 8899 || true
head -20 ./searchhub.log
