#!/bin/bash
# Build the spike runner against a wbic16/zed checkout and run the
# fixture suite. ZED_DIR defaults to ~/zed-admin-work.
set -e
SPIKE_DIR="$(cd "$(dirname "$0")" && pwd)"
ZED_DIR="${ZED_DIR:-$HOME/zed-admin-work}"
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-nightly-2026-11-18}"
sed "s|__ZED_DIR__|$ZED_DIR|" "$SPIKE_DIR/runner/Cargo.toml.template" > "$SPIKE_DIR/runner/Cargo.toml"
cargo run --quiet --release --manifest-path "$SPIKE_DIR/runner/Cargo.toml" -- "$SPIKE_DIR"
