# reboot.phext.io SSO gate (step 3, server side)

`reboot_sso_gate.py` is the phext.tech SSO consumer gate for the
/box/<node>/ reverse proxies. It follows the estate house pattern
file-for-file (the ravel gate in wbic16/awsbox `deploy/ravel/`, itself
a port of the Ask The Will consumer `atw/sso.py`; the aura backend in
wbic16/aura is the second reference):

- `GET /api/auth/login?return=<path>` → 302 to
  `https://phext.tech/api/auth/sso/reboot?return=<validated path>`
- `GET /api/auth/callback?assertion=<token>` → verifies the broker
  assertion (HMAC against the shared SSO secret, aud == "reboot",
  exp/iat window, jti burned server-side on first use), seals an
  HttpOnly `reboot_session` cookie under the gate's own session
  secret, 302 to the validated return path.
- `GET /auth/check` → the nginx `auth_request` target: 200 with
  X-Auth-Who / X-Auth-Email / X-Auth-Handle when the session cookie
  verifies, 401 without.
- `GET /api/auth/session`, `GET /api/auth/logout`, `GET /health`.

Env (from /etc/phext-edit/reboot.env at install time, mode 600):
REBOOT_SSO_SECRET (the broker's PHEXT_SSO_SECRET, extracted
server-side by the install script, never printed), REBOOT_SESSION_SECRET
(fresh `openssl rand -hex 32` at install), REBOOT_GATE_PORT=8455,
REBOOT_BURN_PATH=/home/wbic16/reboot-sso-deploy/data/burned-jti.json.

Tests: `python3 test_reboot_sso_gate.py` — forged-secret assertions,
positive and negative cases (15 checks).

Go-live is gated: phext-lattice PR #116 (the "reboot" audience arm)
must be merged and PHEXT_SSO_REBOOT_URL=https://reboot.phext.io added
to the broker's /etc/phext-edit/oauth.env by the operator before the
staged install script on awsbox (~/reboot-sso-deploy/) can run.
