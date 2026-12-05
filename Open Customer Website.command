#!/bin/zsh
cd "${0:A:h}/app" || exit 1
if [[ -f .env.live ]]; then
  set -a
  source ./.env.live || exit 1
  set +a
  export AIDEX_MODE=firebase
fi
mode="${AIDEX_MODE:-demo}"
port=8787
python=python3
if [[ "$mode" == firebase ]]; then
  if [[ -n "$FIREBASE_AUTH_EMULATOR_HOST" ]]; then
    print -u2 "Remove FIREBASE_AUTH_EMULATOR_HOST before launching hosted accounts."
    exit 1
  fi
  : "${FIREBASE_PROJECT_ID:?Configure the hosted Firebase project in app/.env.live}"
  port=8797
  [[ -x .venv/bin/python ]] && python=.venv/bin/python
fi
url="http://127.0.0.1:$port"
storefront_ready() {
  curl --silent --fail --max-time 2 "$url/api/auth-config" |
    python3 -c 'import json,sys
try:
    c=json.load(sys.stdin)
except ValueError:
    sys.exit(1)
mode, project=sys.argv[1:]
sys.exit(0 if c.get("mode")==mode and (mode!="firebase" or (not c.get("emulator") and c.get("firebase",{}).get("projectId")==project)) else 1)' "$mode" "${FIREBASE_PROJECT_ID:-}"
}
if storefront_ready; then
  open "$url/#home"
  exit $?
fi
"$python" server.py "$port" &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null' EXIT
for attempt in {1..30}; do
  if storefront_ready; then
    open "$url/#home"
    wait "$server_pid"
    exit $?
  fi
  kill -0 "$server_pid" 2>/dev/null || exit 1
  sleep 0.2
done
print -u2 "Could not open the Encore storefront on port $port."
exit 1
