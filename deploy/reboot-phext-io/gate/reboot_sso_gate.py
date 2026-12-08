#!/usr/bin/env python3
"""reboot_sso_gate — phext.tech SSO consumer gate for reboot.phext.io.

The bux box servers behind reboot.phext.io's /box/<node>/ reverse
proxies have no auth of their own. This sidecar is the consumer half
of the estate's phext.tech SSO handshake, reusing the established
phext-edit wire format exactly as the Ask The Will consumer does
(askthewill-deploy-v2/atw/sso.py, the consumer of record):

- The provider (phext-edit at https://phext.tech) mints a 120-second
  single-use signed assertion under the DEDICATED SSO secret (never
  the provider's session secret): base64url(payload-json) + "." +
  base64url(HMAC-SHA256). Payload: aud, who, handle, name, email,
  editor, ret, iat, exp, jti. Identity is "who"; there is no "sub".
- Entry: GET {provider}/api/auth/sso/<aud>?return=<path-on-consumer>;
  the provider 302s to {target}/api/auth/callback?assertion=<token>
  (that callback path is hardcoded for all audiences).
- The consumer verifies signature / audience / expiry / jti, and
  burns the jti server-side on first use (replay rejected even inside
  the window).
- On success the consumer seals its OWN session (host-only cookie:
  HttpOnly, Secure, SameSite=Lax, 14 days) under a SEPARATE consumer
  session secret.
- Return paths are validated on both ends: only local paths (single
  leading slash, no scheme/host) survive; anything else becomes "/".

nginx fronts this gate with auth_request: the /box/<node>/
locations call GET /auth/check here; 200 admits (identity in the
X-Auth-Who / X-Auth-Email response headers), 401 sends the browser
to /api/auth/login (via the @sso_login fallthrough). The static
pages (door, lab, room) are NOT gated — only box traffic is.

Configuration (environment, see reboot-gate.service /
/etc/phext-edit/reboot.env):
  REBOOT_SSO_SECRET      shared phext.tech SSO secret (provider's
                        PHEXT_SSO_SECRET). Unset/UNSET -> the gate
                        runs in closed mode: checks always 401 and
                        login answers 503, so the endpoint is honest
                        before the provider leg is configured.
  REBOOT_SESSION_SECRET  this consumer's own session-sealing secret.
  REBOOT_SSO_AUDIENCE    default "reboot".
  REBOOT_SSO_PROVIDER    default "https://phext.tech".
  REBOOT_PUBLIC_URL      default "https://reboot.phext.io".
  REBOOT_GATE_PORT       default 8455 (binds 127.0.0.1 only).
  REBOOT_BURN_PATH       jti burn store (JSON file).

Standard library only. No dependencies.
"""

import base64
import hashlib
import hmac
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

ASSERTION_TTL = 120  # provider-side; documented here, enforced by exp
SESSION_TTL = 14 * 24 * 3600
COOKIE_NAME = "reboot_session"

SSO_SECRET = os.environ.get("REBOOT_SSO_SECRET", "").strip()
SESSION_SECRET = os.environ.get("REBOOT_SESSION_SECRET", "").strip()
AUDIENCE = os.environ.get("REBOOT_SSO_AUDIENCE", "reboot").strip() or "reboot"
PROVIDER = (os.environ.get("REBOOT_SSO_PROVIDER", "https://phext.tech")
            .strip().rstrip("/"))
PUBLIC_URL = (os.environ.get("REBOOT_PUBLIC_URL", "https://reboot.phext.io")
              .strip().rstrip("/"))
PORT = int(os.environ.get("REBOOT_GATE_PORT", "8455"))
BURN_PATH = Path(os.environ.get(
    "REBOOT_BURN_PATH",
    str(Path.home() / "reboot-gate" / "data" / "burned-jti.json")))

SSO_CONFIGURED = bool(SSO_SECRET) and SSO_SECRET != "UNSET"
SESSION_CONFIGURED = bool(SESSION_SECRET) and SESSION_SECRET != "UNSET"


def _b64e(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _b64d(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def validate_return_path(path):
    if not path or not isinstance(path, str):
        return "/"
    if not path.startswith("/") or path.startswith("//"):
        return "/"
    if "://" in path or "\\" in path:
        return "/"
    return path


def _atomic_write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj), encoding="utf-8")
    os.replace(tmp, path)


class SsoError(Exception):
    pass


class SsoConsumer:
    """Faithful port of the atw SsoConsumer verification + sealing."""

    def __init__(self, *, sso_secret, session_secret, audience,
                 provider_url, burn_path, clock=None):
        self.sso_secret = sso_secret.encode()
        self.session_secret = session_secret.encode()
        self.audience = audience
        self.provider_url = provider_url.rstrip("/")
        self.clock = clock or time.time
        self._lock = threading.Lock()
        self._burn_path = Path(burn_path)
        self._burn_path.parent.mkdir(parents=True, exist_ok=True)
        self._burned = {}
        if self._burn_path.exists():
            try:
                self._burned = json.loads(
                    self._burn_path.read_text(encoding="utf-8"))
            except Exception:
                self._burned = {}

    def verify_assertion(self, token):
        """-> payload dict, or raises SsoError. Burns the jti."""
        try:
            body, _, sig = (token or "").partition(".")
            expected = _b64e(hmac.new(
                self.sso_secret, body.encode(), hashlib.sha256).digest())
            if not sig or not hmac.compare_digest(sig, expected):
                raise SsoError("bad signature")
            payload = json.loads(_b64d(body))
        except SsoError:
            raise
        except Exception:
            raise SsoError("malformed assertion")
        now = int(self.clock())
        if payload.get("aud") != self.audience:
            raise SsoError("wrong audience")
        if int(payload.get("exp", 0)) <= now:
            raise SsoError("assertion expired")
        if int(payload.get("iat", 0)) > now + 30:
            raise SsoError("assertion from the future")
        jti = payload.get("jti")
        if not jti:
            raise SsoError("missing jti")
        with self._lock:
            if jti in self._burned:
                raise SsoError("jti replayed")
            self._burned[jti] = int(payload["exp"])
            self._burned = {k: v for k, v in self._burned.items()
                            if v > now - 3600}
            _atomic_write_json(self._burn_path, self._burned)
        payload["ret"] = validate_return_path(payload.get("ret"))
        if not payload.get("sub"):
            payload["sub"] = payload.get("who", "")
        return payload

    def seal_session(self, *, who, email, handle, name, editor):
        now = int(self.clock())
        payload = {"who": who, "email": email, "handle": handle,
                   "name": name, "editor": bool(editor),
                   "iat": now, "exp": now + SESSION_TTL}
        body = _b64e(json.dumps(payload, sort_keys=True).encode())
        sig = _b64e(hmac.new(self.session_secret, body.encode(),
                             hashlib.sha256).digest())
        return f"{body}.{sig}"

    def unseal_session(self, value):
        try:
            body, _, sig = (value or "").partition(".")
            expected = _b64e(hmac.new(
                self.session_secret, body.encode(),
                hashlib.sha256).digest())
            if not sig or not hmac.compare_digest(sig, expected):
                return None
            payload = json.loads(_b64d(body))
        except Exception:
            return None
        if int(payload.get("exp", 0)) <= int(self.clock()):
            return None
        return payload

    def start_url(self, return_path="/"):
        ret = validate_return_path(return_path)
        return (f"{self.provider_url}/api/auth/sso/"
                f"{quote(self.audience, safe='')}"
                f"?return={quote(ret)}")


CONSUMER = None
if SSO_CONFIGURED and SESSION_CONFIGURED:
    CONSUMER = SsoConsumer(
        sso_secret=SSO_SECRET, session_secret=SESSION_SECRET,
        audience=AUDIENCE, provider_url=PROVIDER, burn_path=BURN_PATH)


def _session_cookie(handler):
    raw = handler.headers.get("Cookie", "") or ""
    for part in raw.split(";"):
        part = part.strip()
        if part.startswith(COOKIE_NAME + "="):
            return part[len(COOKIE_NAME) + 1:]
    return ""


def _cookie_header(value, max_age):
    return (f"{COOKIE_NAME}={value}; Path=/; Max-Age={max_age}; "
            f"HttpOnly; Secure; SameSite=Lax")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep journald quiet-ish
        pass

    def _send(self, status, body=b"", ctype="text/plain; charset=utf-8",
              headers=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _json(self, status, obj, headers=None):
        self._send(status, json.dumps(obj).encode(),
                   "application/json", headers)

    def _redirect(self, location, headers=None):
        h = {"Location": location}
        h.update(headers or {})
        self._send(302, b"", headers=h)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        path = u.path

        if path == "/health":
            return self._json(200, {
                "ok": True, "service": "reboot-sso-gate",
                "audience": AUDIENCE, "sso_configured": SSO_CONFIGURED,
                "session_configured": SESSION_CONFIGURED})

        if path == "/auth/check":
            # nginx auth_request target. 200 admits, 401 refuses.
            if CONSUMER is None:
                return self._send(401, b"sso not configured")
            sess = CONSUMER.unseal_session(_session_cookie(self))
            if not sess:
                return self._send(401, b"no session")
            return self._send(200, b"ok", headers={
                "X-Auth-Who": str(sess.get("who", "")),
                "X-Auth-Email": str(sess.get("email", "")),
                "X-Auth-Handle": str(sess.get("handle", ""))})

        if path == "/api/auth/login":
            if CONSUMER is None:
                return self._send(
                    503, b"phext.tech SSO is not configured for this "
                         b"audience yet")
            ret = validate_return_path(
                (q.get("return") or ["/"])[0])
            return self._redirect(CONSUMER.start_url(ret))

        if path == "/api/auth/callback":
            if CONSUMER is None:
                return self._send(503, b"sso not configured")
            token = (q.get("assertion") or [""])[0]
            try:
                payload = CONSUMER.verify_assertion(token)
            except SsoError as e:
                return self._send(401, f"sso assertion rejected: {e}"
                                  .encode())
            sealed = CONSUMER.seal_session(
                who=payload.get("who", ""), email=payload.get("email", ""),
                handle=payload.get("handle", ""),
                name=payload.get("name", ""),
                editor=payload.get("editor", False))
            return self._redirect(
                payload.get("ret") or "/",
                {"Set-Cookie": _cookie_header(sealed, SESSION_TTL)})

        if path == "/api/auth/session":
            if CONSUMER is None:
                return self._json(200, {"signed_in": False,
                                        "sso_configured": False})
            sess = CONSUMER.unseal_session(_session_cookie(self))
            if not sess:
                return self._json(200, {"signed_in": False,
                                        "sso_configured": True})
            return self._json(200, {
                "signed_in": True, "sso_configured": True,
                "who": sess.get("who", ""), "email": sess.get("email", ""),
                "handle": sess.get("handle", ""),
                "name": sess.get("name", ""),
                "editor": bool(sess.get("editor", False))})

        if path == "/api/auth/logout":
            return self._redirect("/", {
                "Set-Cookie": _cookie_header("", 0)})

        return self._send(404, b"not found")

    do_POST = do_GET


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"reboot-sso-gate on 127.0.0.1:{PORT} audience={AUDIENCE} "
          f"sso_configured={SSO_CONFIGURED} "
          f"session_configured={SESSION_CONFIGURED}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
