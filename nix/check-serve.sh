# Starts the site's nginx and asks it for every file.
set -euo pipefail
site="$1"
nginx="$2"
config="$3"
# garimpo's workers build without a sandbox, so take no port and nothing in /tmp
# that another build may hold.
sed -e "s|/tmp/|$PWD/|" -e '/listen \[::\]:8080;/d' \
  -e "s|listen 8080;|listen unix:$PWD/socket;|" "$config" >nginx.conf
"$nginx" -e stderr -c "$PWD/nginx.conf" >server.log 2>&1 &
server=$!
trap 'status=$?; [ "$status" = 0 ] || tail -n 40 server.log; kill "$server"' EXIT
for _ in $(seq 50); do
  if [ -S socket ]; then break; fi
  sleep 0.2
done

fail() {
  echo "$*" >&2
  exit 1
}
# <path> <expected status>: the answer's headers go to `head`, its body to `body`.
get() {
  local status
  status="$(curl --silent --unix-socket socket --dump-header head --output body --write-out '%{http_code}' "http://site$1")"
  [ "$status" = "$2" ] || fail "$1 answered $status, not $2"
}

count=0
while IFS= read -r file; do
  get "/$file" 200
  cmp --silent body "$site/$file" || fail "/$file is not the file that was built"
  count=$((count + 1))
done < <(cd "$site" && find . -type f -printf '%P\n')

get / 200
grep -qi '^content-type: text/html' head || fail "/ is not served as HTML"
# See server.nix: an ETag made from the timestamp would hide changes.
hash="$(basename "$site" | cut -d- -f1)"
grep -qi "^etag: .*$hash" head || fail "the ETag of / does not name the build: $(grep -i '^etag' head)"

get /no-such-page 404
echo "$count files served"
