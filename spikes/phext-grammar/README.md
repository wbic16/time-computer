# Spike: a phext grammar for the Zed PEG engine

Copyright (c) 2026 Phext, Inc. · Spike landed EE 1856 · Status:
**proposal, not divergence** — nothing in wbic16/zed was changed.
This spike answers one question: can zed-syntax's PEG machinery
(`parse_peg` → `verify_peg` → `CompiledPeg`) describe and
recognize phext's stored form? **Yes, completely, with zero
engine changes.**

## The grammar (phext.peg, 15 rules)

The nine dimension-break bytes are libphext's canonical set
(`is_dimension_break` in libphext-rs `phext.rs`):

| byte | break      | byte | break      |
|------|------------|------|------------|
| 0x17 | scroll     | 0x1D | collection |
| 0x18 | section    | 0x1E | series     |
| 0x19 | chapter    | 0x1F | shelf      |
| 0x1A | book       | 0x01 | library    |
| 0x1C | volume     |      |            |

Line break (0x0A) stays inside a scroll, per libphext. The set
is one character class: `[\u{01}\u{17}-\u{1A}\u{1C}-\u{1F}]`.
Scroll text is `!Break ANY` repetition — the same idiom
lexical.peg uses for TextChar. Coordinates are the textual form
(three triples, `.` micro-breaks, `/` macro-breaks, `;`
accepted as the URL-alt macro-break). A binary scroll is
recognized by its canonical header `phext-binary:1:base64`
plus a strict RFC 4648 body (libphext `binary.rs` format v1).

## Results (run.sh, against wbic16/zed@exo 7476890)

| check | verdict | evidence |
|-------|---------|----------|
| grammar-parses | PASS | 15 rules via parse_peg |
| grammar-verifies | PASS | verify_peg ok (see finding 2) |
| grammar-compiles | PASS | CompiledPeg, 15 rules |
| multi-scroll | PASS | full match, 174/174 bytes, 198 tree nodes |
| coordinate-set | PASS | full match, 84/84 bytes |
| coordinate-lines | PASS | each line full-matches Coordinate |
| binary-scroll-file | PASS | full match, 145/145 bytes |
| binary-scroll-rule | PASS | consumed exactly 110 bytes, stopping at the 0x17 break |
| bad-binary-rejected | PASS | malformed body does not full-match (25/39) |

## Findings

1. **The stored form is text, and that settles the engine
   question.** CompiledPeg parses `&str`. A stored phext is
   always valid UTF-8 — binary payloads ride armoured as
   base64 binary scrolls — so stored phexts parse with no
   engine change. Raw pre-ingestion byte streams would need a
   `&[u8]` engine path; see the cost note.
2. **`ANY` must be declared external to verify.** The first
   run failed verification with "undefined PEG nonterminal
   `ANY`" ×3. `ANY` is the tree's built-in primitive:
   the tree verifies its own lexical.peg with
   `verify_peg(&g, LEXICAL_EXTERNAL_RULES)`
   (peg/mod.rs, tests/syntax_unit.rs:330). The runner now
   does the same. Compile and execution never needed it —
   only the verifier did.
3. **Recognition is not addressing.** The grammar proves
   structure; a scroll's coordinate comes from *counting*
   breaks, which is a walker beside the grammar (libphext's
   phokenize), not a grammar rule. Budget for the walker in
   any real integration.
4. **0x07 (MORE_COWBELL) is not a dimension break** in
   libphext and is ordinary scroll text to this grammar —
   matching `is_dimension_break` exactly.

## What real integration would require (PATCHES terms)

If Will adopts this into wbic16/zed, the divergence is
additive-only:

- `zed/grammar/phext.peg` — 1 new file; 0 upstream files
  modified.
- Corpus/differential tests in `crates/zed-syntax/tests/`
  — new files; libphext-rs as the differential oracle.
- A phokenize-analogue coordinate walker — new module
  (zed-syntax, L1 in the DAG) if Zed programs must address
  scrolls, not just recognize them.
- PATCHES.md gains one entry: "phext grammar + walker
  (additive)".

**Estimate: ~40–80 EE** for the stored-form integration
including corpus hardening (multi-MB phexts, pathological
break runs, differential pass against libphext-rs).

**Not recommended:** a byte-native (`&[u8]`) PEG engine.
engine.rs/memo.rs are `&str`-indexed; making them
byte-generic is a permanent fork surface in the PEG core —
roughly **+300–500 EE** plus a standing PATCHES burden on
every upstream sync, to solve a problem the stored form
does not have.

## Run it

```
./run.sh            # ZED_DIR=/path/to/zed checkout if not ~/zed-admin-work
```
