#!/usr/bin/env bash
# reboot.phext.io — box-side deploy step. Runs ON the AWS box as wbic16.
#
# Verifies the staged site against its sha256 manifest, then (re)builds
# the rootless podman nginx container (quadlet + systemd --user) and
# curls the loopback endpoint until the lab answers. Never touches host
# nginx, any docroot, or any other tenant.
set -euo pipefail

STAGE="${HOME}/reboot-deploy"
SITE="${STAGE}/site"
PORT=3006
IMAGE="docker.io/library/nginx:alpine"

fail() { echo "DEPLOY-REMOTE: $*" >&2; exit 1; }

# --- verify staged bytes -----------------------------------------------------
[ -d "${SITE}" ] || fail "no staged site at ${SITE}"
[ -f "${STAGE}/manifest.sha256" ] || fail "no manifest at ${STAGE}/manifest.sha256"
( cd "${STAGE}" && sha256sum -c manifest.sha256 --quiet ) || fail "manifest verification FAILED"
echo "manifest: all staged files match their sha256"

# rootless container uid mapping: the nginx worker runs as a mapped uid that
# is neither owner nor group, so staged files must be world-readable.
chmod -R a+rX "${SITE}"

# --- preflight: podman ---------------------------------------------------------
command -v podman >/dev/null 2>&1 || fail "podman is not installed on this box"
echo "podman: $(podman --version)"
podman info --format 'rootless={{.Host.Security.Rootless}}' 2>/dev/null || true

# --- image ---------------------------------------------------------------------
podman pull "${IMAGE}" >/dev/null
echo "image: ${IMAGE} present"

# --- quadlet unit ---------------------------------------------------------------
mkdir -p "${HOME}/.config/containers/systemd"
install -m 0644 "${STAGE}/reboot-web.container" \
  "${HOME}/.config/containers/systemd/reboot-web.container"
systemctl --user daemon-reload
systemctl --user enable reboot-web.service >/dev/null 2>&1 || true
systemctl --user restart reboot-web.service

# --- verify on loopback -----------------------------------------------------------
ok=""
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/" -o /tmp/reboot-index.html 2>/dev/null; then ok=1; break; fi
  sleep 1
done
if [ -z "${ok}" ]; then
  systemctl --user --no-pager status reboot-web.service | head -20 >&2 || true
  fail "container did not answer on 127.0.0.1:${PORT}"
fi
grep -q "ULTIMA" /tmp/reboot-index.html || fail "ULTIMA marker missing from served /"
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/bux.wasm")
[ "${code}" = "200" ] || fail "bux.wasm returned ${code}"
served_wasm_sha=$(curl -fsS "http://127.0.0.1:${PORT}/bux.wasm" | sha256sum | awk '{print $1}')
staged_wasm_sha=$(sha256sum "${SITE}/bux.wasm" | awk '{print $1}')
[ "${served_wasm_sha}" = "${staged_wasm_sha}" ] || fail "served bux.wasm sha ${served_wasm_sha} != staged ${staged_wasm_sha}"
echo "lab: / serves the workstation, bux.wasm sha256=${served_wasm_sha}"
curl -fsS "http://127.0.0.1:${PORT}/version.json" || fail "version.json did not answer"
code404=$(curl -s -o /tmp/reboot-404.html -w '%{http_code}' "http://127.0.0.1:${PORT}/no-such-coordinate")
[ "${code404}" = "404" ] || fail "missing page returned ${code404}, expected 404"
served_sha=$(sha256sum /tmp/reboot-index.html | awk '{print $1}')
staged_sha=$(sha256sum "${SITE}/index.html" | awk '{print $1}')
[ "${served_sha}" = "${staged_sha}" ] || fail "served index sha ${served_sha} != staged ${staged_sha}"
echo "CONTAINER_OK port=${PORT} index_sha256=${served_sha}"

# --- cutover hint -------------------------------------------------------------------
if ! grep -q "127.0.0.1:${PORT}" /etc/nginx/sites-enabled/reboot.phext.io 2>/dev/null; then
  cat <<MSG

Container is live on loopback but reboot.phext.io is not public yet.
One-time install (Will, sudo, on awsbox):

  sudo bash ${STAGE}/install-on-box.sh

It installs the host vhost, issues the Let's Encrypt cert
(DNS already points here), and self-verifies https://reboot.phext.io/.
MSG
fi
