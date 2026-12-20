#!/usr/bin/env bash
# Copy a locally managed TLS certificate. Run as root with trusted source paths.
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 4 ]]
project=$1
hostname=$2
cert=$3
key=$4
[[ $project =~ ^[a-z][a-z0-9-]{0,47}$ && $hostname =~ ^[a-z0-9.-]+$ ]]
[[ $cert = /* && $key = /* && -f $cert && -f $key ]]
dest="/etc/neural-noteworks/$project"
[[ ! -L /etc/neural-noteworks && ! -L "$dest" ]]
install -d -o root -g root -m700 /etc/neural-noteworks
install -d -o root -g 101 -m750 "$dest"
tmp=$(mktemp -d /etc/neural-noteworks/.tls.XXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
install -m600 "$cert" "$tmp/fullchain.pem"
install -m600 "$key" "$tmp/privkey.pem"
openssl x509 -in "$tmp/fullchain.pem" -checkend 86400 -noout >/dev/null
openssl verify -purpose sslserver -verify_hostname "$hostname" -untrusted "$tmp/fullchain.pem" "$tmp/fullchain.pem" >/dev/null
cmp <(openssl x509 -in "$tmp/fullchain.pem" -pubkey -noout) <(openssl pkey -in "$tmp/privkey.pem" -pubout)
chown root:101 "$tmp/fullchain.pem" "$tmp/privkey.pem"
chmod 440 "$tmp/fullchain.pem" "$tmp/privkey.pem"
if [[ -e "$dest/fullchain.pem" || -e "$dest/privkey.pem" ]]; then
 [[ -f "$dest/fullchain.pem" && -f "$dest/privkey.pem" ]]
 if cmp -s "$dest/fullchain.pem" "$tmp/fullchain.pem" && cmp -s "$dest/privkey.pem" "$tmp/privkey.pem"; then
  echo 'Certificate unchanged'; exit 0
 fi
 cp -a "$dest/fullchain.pem" "$tmp/previous-cert"
 cp -a "$dest/privkey.pem" "$tmp/previous-key"
fi
mv -T "$tmp/fullchain.pem" "$dest/fullchain.pem"
mv -T "$tmp/privkey.pem" "$dest/privkey.pem"
# Validate and reload only the web container of this exact project.
mapfile -t web < <(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=web)
if ((${#web[@]} > 1)); then
 echo 'Multiple web containers; reload manually after checking certificates.' >&2
 exit 1
fi
if ((${#web[@]} == 1)); then
 if ! docker exec "${web[0]}" nginx -t || ! docker exec "${web[0]}" nginx -s reload; then
  if [[ -f "$tmp/previous-cert" ]]; then
   mv -T "$tmp/previous-cert" "$dest/fullchain.pem"
   mv -T "$tmp/previous-key" "$dest/privkey.pem"
   docker exec "${web[0]}" nginx -t && docker exec "${web[0]}" nginx -s reload || true
  fi
  echo 'Reload failed; check web container.' >&2; exit 1
 fi
fi
echo "PASS valid certificate and matching key installed for $hostname"
