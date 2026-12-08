#!/usr/bin/env python3
"""Unit tests for reboot_sso_gate — run against a live gate process
on an ephemeral port with forged-secret test assertions.

Cases: login bounce shape; callback positive (302 + reboot_session
cookie sealed); jti replay rejected; wrong audience rejected; bad
signature rejected; expired assertion rejected; /auth/check 401
without a session and 200 with one (identity headers present);
return-path validation (open-redirect attempt collapses to /).

    python3 test_reboot_sso_gate.py
"""
import base64
import hashlib
import hmac
import http.client
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
SSO_SECRET = "test-sso-secret-forged-for-tests-only"
SESSION_SECRET = "test-session-secret-forged-for-tests"
PORT = 18455

passed = failed = 0


def check(name, cond, extra=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"PASS {name}")
    else:
        failed += 1
        print(f"FAIL {name} {extra}")


def b64e(d):
    return base64.urlsafe_b64encode(d).rstrip(b"=").decode()


def mint(*, secret=SSO_SECRET, aud="reboot", exp_off=120, iat_off=0,
         jti="jti-1", ret="/room.html"):
    now = int(time.time())
    payload = {"aud": aud, "who": "google:sub-1", "handle": "@tester",
               "name": "Test", "email": "t@example.com", "editor": False,
               "ret": ret, "iat": now + iat_off, "exp": now + exp_off,
               "jti": jti}
    body = b64e(json.dumps(payload, sort_keys=True).encode())
    sig = b64e(hmac.new(secret.encode(), body.encode(),
                        hashlib.sha256).digest())
    return f"{body}.{sig}"


def req(path, headers=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=5)
    c.request("GET", path, headers=headers or {})
    r = c.getresponse()
    data = r.read()
    out = (r.status, dict(r.getheaders()), data)
    c.close()
    return out


def main():
    tmp = tempfile.mkdtemp(prefix="reboot-gate-test-")
    env = dict(os.environ,
               REBOOT_SSO_SECRET=SSO_SECRET,
               REBOOT_SESSION_SECRET=SESSION_SECRET,
               REBOOT_SSO_AUDIENCE="reboot",
               REBOOT_GATE_PORT=str(PORT),
               REBOOT_BURN_PATH=os.path.join(tmp, "burned.json"))
    proc = subprocess.Popen(
        [sys.executable, os.path.join(HERE, "reboot_sso_gate.py")],
        env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for _ in range(50):
            try:
                st, _, _ = req("/health")
                if st == 200:
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("gate did not come up")

        st, hd, _ = req("/health")
        check("health 200", st == 200)

        st, hd, _ = req("/api/auth/login?return=/room.html")
        loc = hd.get("Location", "")
        check("login 302 to broker reboot audience",
              st == 302 and loc.startswith(
                  "https://phext.tech/api/auth/sso/reboot?return="),
              loc)
        check("login carries validated return",
              "return=/room.html" in loc, loc)

        st, hd, _ = req("/auth/check")
        check("auth/check without session -> 401", st == 401, str(st))

        tok = mint()
        st, hd, _ = req("/api/auth/callback?assertion=" + tok)
        cookie = hd.get("Set-Cookie", "")
        check("callback valid assertion -> 302", st == 302, str(st))
        check("callback seals reboot_session cookie (HttpOnly)",
              cookie.startswith("reboot_session=") and "HttpOnly" in cookie,
              cookie[:60])
        check("callback redirects to ret",
              hd.get("Location") == "/room.html", hd.get("Location", ""))

        st, hd, _ = req("/api/auth/callback?assertion=" + tok)
        check("jti replay -> 401", st == 401, str(st))

        session = cookie.split(";")[0]
        st, hd, _ = req("/auth/check", {"Cookie": session})
        check("auth/check with session -> 200", st == 200, str(st))
        check("auth/check identity header",
              hd.get("X-Auth-Who") == "google:sub-1",
              str(hd.get("X-Auth-Who")))

        st, _, _ = req("/api/auth/callback?assertion=" + mint(jti="jti-2",
                                                             aud="aura"))
        check("wrong audience -> 401", st == 401, str(st))

        st, _, _ = req("/api/auth/callback?assertion=" +
                       mint(jti="jti-3", secret="wrong-secret"))
        check("bad signature -> 401", st == 401, str(st))

        st, _, _ = req("/api/auth/callback?assertion=" +
                       mint(jti="jti-4", exp_off=-10))
        check("expired assertion -> 401", st == 401, str(st))

        st, hd, _ = req("/api/auth/callback?assertion=" +
                        mint(jti="jti-5", ret="https://evil.example/x"))
        check("open-redirect ret collapses to /",
              st == 302 and hd.get("Location") == "/",
              hd.get("Location", ""))

        st, hd, body = req("/api/auth/session", {"Cookie": session})
        check("session endpoint reports signed_in",
              st == 200 and json.loads(body).get("signed_in") is True,
              body[:80])
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print(f"\n{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
