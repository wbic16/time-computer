# reboot.phext.io — the Ultima computer lab

The computer lab, hosted: the Ultima workstation (Bux
machines in the browser — WASM core, orange OLED panes,
the Phext, Inc. ROM) served at https://reboot.phext.io/.

This directory is the site's home inside
wbic16/time-computer (the lab's own repo): the build, the
publish tree, and the deploy tooling. A dedicated
wbic16/site-reboot-phext-io repo can take it over later;
repo creation needs a GitHub permission the current
token doesn't hold, so the site lives here until then.

## Build

```
bash build.sh        # builds the lab at HEAD into publish/
```

`publish/` is the git-tracked site: index.html (the
workstation), ultima.js, bux.wasm, 404.html, and
version.json carrying the build's EE stamp and the
time-computer rev it was built from.

## Deploy (container leg, no sudo)

From this directory, on the hub:

```
bash deploy/deploy.sh
```

Bundles publish/ + tooling with a sha256 manifest,
ships to awsbox `~/reboot-deploy/`, and runs the
box-side step: a rootless podman nginx container
(quadlet, systemd --user) on 127.0.0.1:3006,
loopback-verified (ULTIMA marker, bux.wasm sha).

## Public install (one sudo run, Will)

DNS for reboot.phext.io already points at awsbox.
The one-time public leg is a single script on the box:

```
~/reboot-deploy/install-on-box.sh
```

(run with sudo — it says so itself). It installs the
host nginx vhost, issues the Let's Encrypt cert
(webroot, cert-name pinned), switches to the HTTPS
vhost proxying to the container, and self-verifies
https://reboot.phext.io/ before declaring PUBLIC_OK.

## Pins

- Lab: this repo at HEAD (version.json records the rev)
- Bux inside the lab: whatever this repo's build.sh pins
  (the S1977 release, tag s1977-1.0, as of the first
  hosting)
- Container: docker.io/library/nginx:alpine, rootless,
  loopback 127.0.0.1:3006

Copyright (c) 2026 Phext, Inc.
