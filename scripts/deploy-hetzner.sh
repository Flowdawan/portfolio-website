#!/usr/bin/env bash
# Uploads the static build in dist/ to Hetzner webhosting.
#
#   DEPLOY_HOST=wwwNNN.your-server.de DEPLOY_USER=... LFTP_PASSWORD=... scripts/deploy-hetzner.sh
#
# Optional: DEPLOY_PROTOCOL (ftps | sftp, default ftps), DEPLOY_PATH (default public_html).
#
# Other projects live in the same public_html/, so this happens in three steps:
#
#   1. Upload the new hashed assets, read them back and compare.
#   2. Do the same with the pages that refer to them.
#   3. Remove what older builds left behind, file by file and by full path.
#
# If a single byte is wrong after a step, the script stops there.
#
# Never use "mirror --delete" or "rm -r" in here. If the server refuses a change of
# directory just once, lftp carries on in the login directory and deletes everything
# it finds there, including public_html/ with all other projects.
set -euo pipefail

: "${DEPLOY_HOST:?DEPLOY_HOST is required}"
: "${DEPLOY_USER:?DEPLOY_USER is required}"
: "${LFTP_PASSWORD:?LFTP_PASSWORD is required}"
protocol="${DEPLOY_PROTOCOL:-ftps}"
remote="${DEPLOY_PATH:-public_html}"
source="${DEPLOY_SOURCE:-dist}"
parallel="${DEPLOY_PARALLEL:-4}"

if [ ! -f "$source/index.html" ] || [ ! -f "$source/.htaccess" ] || [ ! -d "$source/_app" ]; then
  echo "No complete build in $source/ (index.html, .htaccess and _app/ expected). Run npm run build first." >&2
  exit 1
fi

case "$protocol" in
  ftps)
    url="ftp://$DEPLOY_HOST"
    settings="set ftp:ssl-force true; set ftp:ssl-protect-data true; set ssl:verify-certificate yes"
    ;;
  sftp)
    url="sftp://$DEPLOY_HOST"
    settings="set sftp:auto-confirm yes"
    ;;
  ftp)
    # Only for local testing: the password travels unencrypted.
    url="ftp://$DEPLOY_HOST"
    settings="set ftp:ssl-allow false"
    ;;
  *)
    echo "DEPLOY_PROTOCOL must be ftps or sftp (got: $protocol)" >&2
    exit 1
    ;;
esac

connection="set net:max-retries 3
set net:reconnect-interval-base 5
set net:timeout 30
# Files arrive under a temporary name and are renamed when complete. Otherwise lftp
# deletes the live file first, and a lost connection leaves the site without it.
set xfer:use-temp-file yes
$settings
open --env-password -u \"$DEPLOY_USER\" \"$url\""

run() { printf '%s\n' "$connection" "$@" bye | lftp; }

copy="$(mktemp -d)"
trap 'rm -rf "$copy"' EXIT
mkdir "$copy/_app"

compare() {
  local file downloads=()
  for file in "$@"; do
    downloads+=("get \"$remote/$file\" -o \"$copy/$file\"")
  done
  run "${downloads[@]}" || true
  for file in "$@"; do
    if ! cmp "$source/$file" "$copy/$file"; then
      echo "The server does not hold the new $file. Stopping here, no old files were removed." >&2
      exit 1
    fi
  done
}

mapfile -t assets < <(cd "$source" && find _app -type f)
mapfile -t pages < <(cd "$source" && find . -type f -not -path "./_app/*" -printf '%P\n')

# 1. Assets
run "set cmd:fail-exit yes" \
  "mirror --reverse --parallel=$parallel --verbose=1 \"$source/_app\" \"$remote/_app\""
compare "${assets[@]}"

# 2. Pages
run "set cmd:fail-exit yes" \
  "mirror --reverse --parallel=$parallel --verbose=1 --exclude-glob _app/ \"$source\" \"$remote\""
compare "${pages[@]}"

# 3. Tidy up: assets of older builds and the folders of the former Next.js version.
# Listed from the bottom up, so that every folder is empty when its turn comes.
stale=()
while read -r path; do
  file="${path#"$remote"/}"
  if [[ ! "$file" =~ ^(_app|_next|_not-found|404)/[A-Za-z0-9._/-]*$ || -e "$source/$file" ]]; then
    continue
  elif [[ "$path" == */ ]]; then
    stale+=("rmdir \"${path%/}\"")
  else
    stale+=("rm -f \"$path\"")
  fi
done < <(for folder in _app _next _not-found 404; do run "find \"$remote/$folder\"" 2>/dev/null || true; done | tac)
for file in index.txt __next.__PAGE__.txt __next._{full,head,index,tree}.txt; do
  stale+=("rm -f \"$remote/$file\"")
done
# Leftovers are harmless, so they never fail a deployment that has already succeeded.
run "${stale[@]}" || true

echo "Deployed $source/ to $protocol://$DEPLOY_HOST/$remote"
