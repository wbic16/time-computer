#!/usr/bin/env bash
# reboot.phext.io — one-time public install. Run ON awsbox:
#
#   sudo bash ~/reboot-deploy/install-on-box.sh
#
# Installs the host nginx vhost and the Let's Encrypt cert, and
# proxies the domain to the rootless container on 127.0.0.1:3006
# (deployed and loopback-verified by deploy-remote.sh). Safe to
# re-run: an existing cert is kept until it nears expiry.
set -euo pipefail

DOMAIN="reboot.phext.io"
STAGE="/home/wbic16/reboot-deploy"
DOCROOT="/sites/web/${DOMAIN}"
PORT=3006

fail() { echo "INSTALL: $*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || fail "run with sudo: sudo bash ${STAGE}/install-on-box.sh"
[ -f "${STAGE}/reboot.phext.io.vhost" ] || fail "staged vhost missing at ${STAGE}"
[ -f "${STAGE}/reboot.phext.io.bootstrap.vhost" ] || fail "staged bootstrap vhost missing at ${STAGE}"

# The container must already answer on loopback.
curl -fsS "http://127.0.0.1:${PORT}/" -o /dev/null \
  || fail "container not answering on 127.0.0.1:${PORT} — run the container deploy first"
echo "container: answering on 127.0.0.1:${PORT}"

# DNS must point at this box before certbot can issue.
RESOLVED="$(getent hosts "${DOMAIN}" | awk '{print $1}' | head -1 || true)"
PUBLIC_IP="$(curl -fsS https://api.ipify.org 2>/dev/null || true)"
if [ -n "${PUBLIC_IP}" ] && [ "${RESOLVED}" != "${PUBLIC_IP}" ]; then
  fail "DNS for ${DOMAIN} resolves to '${RESOLVED}', this box is '${PUBLIC_IP}' — point DNS here first"
fi
echo "dns: ${DOMAIN} -> ${RESOLVED}"

# ACME docroot.
mkdir -p "${DOCROOT}/.well-known/acme-challenge"
chown -R wbic16:wbic16 "${DOCROOT}"

# Bootstrap vhost (HTTP, ACME only), then issue.
install -m 0644 "${STAGE}/reboot.phext.io.bootstrap.vhost" "/etc/nginx/sites-available/${DOMAIN}"
ln -sf "/etc/nginx/sites-available/${DOMAIN}" "/etc/nginx/sites-enabled/${DOMAIN}"
nginx -t
systemctl reload nginx
echo "bootstrap vhost: live"

certbot certonly --webroot -w "${DOCROOT}" -d "${DOMAIN}" \
  --cert-name "${DOMAIN}" --keep-until-expiring \
  --non-interactive --agree-tos
echo "cert: issued for ${DOMAIN}"

# Live vhost (HTTPS, proxy to the container).
install -m 0644 "${STAGE}/reboot.phext.io.vhost" "/etc/nginx/sites-available/${DOMAIN}"
nginx -t
systemctl reload nginx
echo "live vhost: installed"

# Self-verify over public HTTPS.
sleep 1
curl -fsS "https://${DOMAIN}/" -o /tmp/reboot-public.html \
  || fail "https://${DOMAIN}/ did not answer after install"
grep -q "ULTIMA" /tmp/reboot-public.html || fail "ULTIMA marker missing from public /"
curl -fsS "https://${DOMAIN}/version.json" || fail "version.json missing in public"
EE=$(( ( $(date +%s) - 1795327200 ) / 420 + 1 ))
echo "PUBLIC_OK https://${DOMAIN}/ serves the lab (verified at EE ${EE})"
