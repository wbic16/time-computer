# Ultima × Zed — Integration Audit

Copyright (c) 2026 Phext, Inc.
Intake audit, EE 1855, 2026-12-01. Evidence class: read-back from the
cloned source on aletheia-core (~/zed-work), not general knowledge.
Scope: audit + scaffolding only; no Ultima features implemented.

## 1. The headline finding

wbic16/zed is a GitHub fork in the zed-industries/zed network
(fork=true), but the tree its `main` carries is **not the Zed
editor**. It is the **Zed programming language** — compiler and
runtime, of the zedlanguage lineage:

- Repo description: "A reactive dataflow programming language for
  the AI era, with automatic parallelization and very high standards
  of static verification"
- Workspace `repository` field: https://github.com/zedlanguage/zed
- Fork-point HEAD (bf5fdfe, 2026-11-30): "Remediate zed-rt runtime
  and PAM tree audit findings"
- README: "Zed Compiler & Runtime (zed-impl) … removing the ability
  to read the 'current' value of a mutable place turns every
  program's source text into an explicit, acyclic value-dependency
  DAG"

So "use Zed to implement Ultima" reads, against this tree, as:
**implement Ultima's software layer in the Zed language, on this
compiler/runtime** — not "build Ultima inside the Zed editor's
pane system." That reading is this audit's working assumption, and
it is flagged as the riskiest unknown in §5 for Will's ratification.

## 2. Architecture as found (inspected)

22 crates (24 Cargo.toml files incl. root and an excluded corpus
fixture), 112 MB on disk, organized as a strictly acyclic 5-layer
DAG, mechanically verified by `cargo run -p xtask -- check-dag`:

- **Layer 0 — foundation:** zed-span (source ids, byte spans,
  line/column indices, source maps), zed-intern, zed-hash (framed
  BLAKE3 content addressing), zed-num (exact Int/Rat), zed-diag,
  zed-ds (arenas, graph algorithms)
- **Layer 1 — syntax & kernel:** zed-syntax (lexer/, parser/, ast/,
  format/, peg/), zed-kernel (trusted 7-generator evaluator: fam,
  reindex, discard, fold, fix, gen, port), zed-domains (exact
  refinement domains), zed-zir (RVSDG intermediate representation)
- **Layer 2 — types & resolution:** zed-types (set-theoretic type
  arena), zed-resolve (multi-unit resolution, capability grants),
  zed-check (bidirectional checker, AST→ZIR elaborator)
- **Layer 3 — staging & proof:** zed-stage (partial evaluation),
  zed-opt (certificate-emitting optimizer), zed-verify
  (independent verifier, zero shared code with the optimizer)
- **Layer 4 — runtime & driver:** zed-rt (standalone RC runtime,
  zero compiler dependencies), zed-codegen (Cranelift JIT/AOT +
  LLD), zed-driver (incremental driver; notable `agent_*` modules —
  agent_ast_walk, agent_edit, agent_query_render, agent_handles,
  agent_mem, agent_explain — a programmatic agent-facing surface),
  zedc (thin CLI: check, run, build, test, fmt, **replay**, pin,
  info)
- **Tooling:** zed-benchkit (scaling harness), xtask
- **Also present:** design/ (language spec), docs/plan_dag.md,
  zed/ (grammar, prelude, corpus reference implementations kept as
  ground-truth fixtures, excluded from the workspace)

Correctness culture: a 4-way differential oracle (kernel == pre-PE
JIT == post-PE JIT == standalone AOT ELF) — the same
prove-it-against-an-oracle discipline Bux used with its 6502.

## 3. The editor questions, answered from the tree

The editor's architecture (gpui, editor, workspace, project,
terminal, WASM extension system, panes/docks) **does not exist in
this fork**:

- `grep -c 'name = "gpui"' Cargo.lock` → 0; same for "editor"
- No winit / wgpu / blade-graphics / cosmic-text packages in
  Cargo.lock — no windowing or GPU text stack at all
- No extensions/ directory; no extension API anywhere in the tree

Any plan that assumes editor panes must be re-based on what is
actually here. Nothing in this section is a defect: the fork's
content is a deliberate tree (actively developed through
2026-11-30); it is simply a different "Zed" than the editor.

## 4. Where Ultima plugs in

**(a) The lab / world view.** This repo offers no rendering
substrate, so the view layer does not live here. The workstation
(Bux+WASM, four panes, rendered world) stays in time-computer,
where its first host is already being built. What the Zed language
offers the lab instead is a *model*: Ultima's core semantics —
a succession of states (0x02), forks (0x03), replay as a jump —
are dataflow-shaped, and Zed is a deterministic reactive dataflow
language with a `replay` verb in its own CLI. The lab's logic
(state streams, fork traversal, lab simulation) is a plausible
Zed program; the lab's pixels are not a Zed-crate concern.

**(b) The emulator host (Bux).** Bux is native Rust; two routes
were assessed:
- *In-process crate dependency:* technically easy (both are Rust
  workspaces), but this workspace is a compiler, not an
  application host — there is no plugin surface to host an
  emulator in, and welding an emulator into a compiler's DAG
  would violate its layer discipline (and our scope discipline).
- *WASM extension system:* does not exist in this tree (that was
  the editor's mechanism).
- *Assessment:* keep Bux in wbic16/bux as its own crate line.
  Integrate at the Ultima level in time-computer: the workstation
  hosts Bux (WASM today); Zed-language programs run as Era
  software on top. If a programmatic bridge is needed,
  zed-driver's `agent_*` surface is the only integration API this
  tree actually exposes, and it is the place to study first.

**(c) Phext / 3D-text editing surfaces.** No editor buffer, rope,
or multi-cursor model exists here. What exists is language-side
text machinery: zed-syntax (lexer, parser, AST, a formatter, a PEG
module) and zed-span (byte spans and source maps), plus a zed/
grammar directory. A phext grammar/parser experiment on
zed-syntax's PEG machinery is feasible and is the honest version
of "phext in Zed"; the interactive editing surface itself remains
phext-edit + SQ, unchanged.

## 5. Build reality check

- Toolchain: rust-toolchain.toml pins **nightly-2026-11-18**
  (clippy, rustfmt, llvm-tools; "zero nightly-only language or
  compiler flags", Edition 2024)
- On the hub, rustup fetched the pinned toolchain on demand during
  this intake (rustup network path works from aletheia-core), and
  the crates.io index updated without error
- Leaf check, run this pass: `cargo check -p zed-span` →
  **exit 0, finished in 1.20 s** (after index update)
- No system GUI libraries are needed — there is no GUI. The Zed
  editor's build requirements (Vulkan/gpui stack) are moot here
- Headless build checks are feasible on ranch nodes for this
  codebase. A full workspace check was **not** attempted in this
  pass (per instructions); the heavy leg will be zed-codegen's
  Cranelift stack, and it should be scheduled ranch-side, not on
  the hub's critical path

## 6. First three implementation steps (estimates, EE = 7 min)

1. **Ratify the integration shape (~30 EE).** A one-page decision
   record in time-computer: view layer in the WASM workstation;
   Zed as the implementation language for Ultima's software-layer
   programs; Bux stays its own repo; bridges only through
   zed-driver's agent surface if needed. *This step is a decision,
   not code — it waits on Will's confirmation of §1's reading.*
2. **State-stream spike (~80 EE).** Express neverlost's delta
   journal replay as a small Zed program; run it under
   `zedc replay` against a recorded Bux founding-machine stream;
   success = byte-exact reconstruction of a checkpoint state.
   This tests the §4(a) thesis where it can fail cheaply.
3. **Phext grammar spike (~60 EE).** A zed-syntax PEG grammar for
   phext scroll addressing, including binary scrolls
   (phext-binary:1:base64, per libphext-rs src/binary.rs);
   success = round-trip parse/re-emit of a real ultima.phext
   fragment with zero byte drift.

**Riskiest unknown:** the §1 ambiguity itself — language vs
editor. Everything downstream of this audit inherits it, which is
why step 1 is a ratification and not a build. Second risk:
zed-rt's maturity (README marks milestones R0–R2 active) — the
spike in step 2 is sized to expose it early.

## 7. Intake facts

- Clone: aletheia-core:~/zed-work (origin git@github.com:wbic16/zed.git,
  upstream git@github.com:zed-industries/zed.git added at intake)
- Fork point (main): bf5fdfe568640a75a852cfe907ffdc0db3856c79
- Upstream HEAD at intake: 48293a780e93c758b15fe947a6a8e235fa6bde91
- exo branch: created from main, pushed; PATCHES.md landed at
  74768902fdc1a28f10566183698d46fa46604a3b (read-back verified
  from a fresh clone)
- Size on disk: 112 MB · Crates: 22 (24 Cargo.toml files)
- Hub git identity for these commits: Theia <theia@mirrorborn.us>
  (the hub's pre-existing config; not changed by this intake)

## Ratification (EE 1856 · 2026-12-01)

Will ratified the language reading, verbatim: **"Yes — implement
Ultima in the Zed language."** Ultima's software layer is written
in Zed — the reactive dataflow language this fork carries — not
hosted in the Zed editor. Step 1 of this audit (ratify the
integration shape) is **closed**.

Companion rulings, same night:

- **wbic16/zed's branch of record is `exo`** ("switching
  wbic16/zed to exo"). Note: flipping GitHub's *default branch*
  setting to exo was attempted via the API and refused (HTTP 403,
  "Resource not accessible by personal access token" — the token
  lacks Administration on the repo), so the GitHub-side default
  still shows `main` until Will flips it in repo settings. The
  branch of record by our discipline is exo regardless.
- **Fork posture: track upstream, but likely fork.** Upstream
  (the zedlanguage tree) is followed; divergence is expected,
  and every divergence is ledgered in PATCHES.md on exo at the
  time it is made. Spike work is proposal, not divergence:
  nothing enters wbic16/zed without Will's word.
