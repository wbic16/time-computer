#!/usr/bin/env bash
# reboot.phext.io — operator-side deploy. Run from the hub clone
# of wbic16/time-computer (aletheia-core), in
# deploy/reboot-phext-io/:
#
#   bash deploy.sh
#
# Bundles publish/ + the box tooling with a sha256 manifest, ships
# it to awsbox ~/reboot-deploy/, and runs the box-side
# deploy-remote.sh, which rebuilds the rootless podman container
# and verifies the loopback endpoint. Never touches host nginx,
# DNS, or any other tenant — the public install is Will's one
# sudo run of install-on-box.sh (see README.md).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SITE_DIR="$(dirname "${HERE}")"
PUBLISH="${SITE_DIR}/publish"
BOX="wbic16@100.78.221.38"  # awsbox on the tailnet

[ -f "${PUBLISH}/index.html" ] || { echo "no publish tree — run ../build.sh first" >&2; exit 1; }

STAGE="$(mktemp -d)"
mkdir -p "${STAGE}/site"
cp -r "${PUBLISH}/." "${STAGE}/site/"
cp "${HERE}/deploy-remote.sh" "${HERE}/reboot-web.container" \
   "${HERE}/default.conf" "${HERE}/install-on-box.sh" \
   "${HERE}/reboot.phext.io.vhost" "${HERE}/reboot.phext.io.bootstrap.vhost" \
   "${STAGE}/"
( cd "${STAGE}" && find site -type f | sort | xargs sha256sum > manifest.sha256 )
echo "staged $(find "${STAGE}/site" -type f | wc -l) web files + tooling"

BUNDLE="$(mktemp /tmp/reboot-stage-XXXX.tgz)"
tar czf "${BUNDLE}" -C "${STAGE}" .
scp -q -o BatchMode=yes "${BUNDLE}" "${BOX}:/tmp/reboot-stage.tgz"
ssh -o BatchMode=yes "${BOX}" 'set -e
mkdir -p ~/reboot-deploy
tar xzf /tmp/reboot-stage.tgz -C ~/reboot-deploy
chmod -R a+rX ~/reboot-deploy/site
ls ~/reboot-deploy'

ssh -o BatchMode=yes "${BOX}" 'bash ~/reboot-deploy/deploy-remote.sh'
rm -rf "${STAGE}" "${BUNDLE}"
