#!/usr/bin/env python3
"""Verify a zedc run/replay output against the recorder's final state.

Usage: verify.py <zedc_output.txt> <recorder_out_dir>

The Zed program returns the reconstructed state (119,296 bytes)
with the old-value mismatch count appended as the last element.
Exit 0 iff: element count is right, mismatch count is 0, and the
SHA-256 of the reconstructed bytes equals the recorder's
final_sha256 (and the bytes equal final_state.bin exactly).
"""
import hashlib
import re
import sys


def main() -> int:
    out_path, rec_dir = sys.argv[1], sys.argv[2]
    text = open(out_path).read()
    # The run surface is the list literal; for `zedc replay` output
    # it is followed by a "replayed ... (N events verified)" line.
    m = re.search(r"\[.*\]", text, re.DOTALL)
    if not m:
        print("FAIL: no list found in zedc output")
        return 1
    vals = eval(m.group(0))
    final_bin = open(f"{rec_dir}/final_state.bin", "rb").read()
    journal = open(f"{rec_dir}/journal.txt").read()
    expected = re.search(r"final_sha256 (\w+)", journal).group(1)
    if len(vals) != len(final_bin) + 1:
        print(f"FAIL: {len(vals)} elements, expected {len(final_bin) + 1}")
        return 1
    bad, state = vals[-1], bytes(vals[:-1])
    digest = hashlib.sha256(state).hexdigest()
    print(f"elements            {len(vals)} (state {len(state)} + mismatch count)")
    print(f"old-value mismatches {bad}")
    print(f"reconstructed sha256 {digest}")
    print(f"recorder final sha256 {expected}")
    ok = bad == 0 and digest == expected and state == final_bin
    print("BYTE-EXACT" if ok else "FAIL: divergence")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
