#!/bin/zsh
cd "${0:A:h}/app" || exit 1
url=http://127.0.0.1:8787
storefront_ready() {
  curl --silent --fail --max-time 2 "$url/" | grep -Fq 'Explore adventures · Bucketlistt demo'
}
if storefront_ready; then
  open "$url/#home"
  exit $?
fi
python3 server.py 8787 &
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
print -u2 "Could not open the customer storefront on port 8787."
exit 1
