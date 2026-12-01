// Phext grammar spike runner (spike tooling, not part of wbic16/zed).
// Loads phext.peg through zed-syntax's PEG machinery (parse_peg ->
// verify_peg -> CompiledPeg::compile -> parse) and runs the fixture
// suite, printing one PASS/FAIL line per check.
use std::process::exit;
use zed_syntax::peg::{CompiledPeg, parse_peg, verify_peg};

fn read(spike: &str, rel: &str) -> String {
    let path = format!("{spike}/{rel}");
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path}: {e}"))
}

fn main() {
    let spike = std::env::args().nth(1).unwrap_or_else(|| ".".to_string());
    let mut failures = 0u32;
    let mut check = |name: &str, ok: bool, detail: String| {
        println!("{} {} ({})", if ok { "PASS" } else { "FAIL" }, name, detail);
        if !ok { failures += 1; }
    };

    let grammar_src = read(&spike, "phext.peg");
    let grammar = match parse_peg(&grammar_src) {
        Ok(g) => { check("grammar-parses", true, format!("{} rules", g.rules.len())); g }
        Err(e) => { check("grammar-parses", false, format!("{e}")); exit(1); }
    };
    let externals: &[&str] = &["ANY"]; // the tree's built-in primitive (peg::LEXICAL_EXTERNAL_RULES)
    match verify_peg(&grammar, externals) {
        Ok(_) => check("grammar-verifies", true, "verify_peg ok".to_string()),
        Err(errs) => { for e in &errs { println!("  verify error: {e}"); } check("grammar-verifies", false, format!("{} errors", errs.len())); }
    }
    let compiled = match CompiledPeg::compile(&grammar) {
        Ok(c) => { check("grammar-compiles", true, format!("{} rules", c.rule_count())); c }
        Err(e) => { check("grammar-compiles", false, format!("{e}")); exit(1); }
    };

    // Fixture 1: multi-scroll phext excerpt must full-match `Phext`.
    let multi = read(&spike, "fixtures/multi-scroll.phext");
    let r = compiled.parse("Phext", &multi).expect("parse multi-scroll");
    check("multi-scroll", r.full_match,
          format!("full_match={} matched={}/{} nodes={}", r.full_match, r.matched_len, multi.len(), r.tree.node_count()));

    // Fixture 2: coordinate set must full-match `Coordinates`,
    // and each line must full-match `Coordinate`.
    let coords = read(&spike, "fixtures/coordinates.txt");
    let r = compiled.parse("Coordinates", &coords).expect("parse coordinates");
    check("coordinate-set", r.full_match,
          format!("full_match={} matched={}/{}", r.full_match, r.matched_len, coords.len()));
    let mut lines_ok = true;
    for line in coords.lines() {
        let r = compiled.parse("Coordinate", line).expect("parse coordinate");
        if !r.full_match { lines_ok = false; }
    }
    check("coordinate-lines", lines_ok, "each line full-matches Coordinate".to_string());

    // Fixture 3: binary scroll file must full-match `Phext`, and the
    // `BinaryScroll` rule alone must consume exactly up to the break.
    let bin = read(&spike, "fixtures/binary-scroll.phext");
    let r = compiled.parse("Phext", &bin).expect("parse binary-scroll file");
    check("binary-scroll-file", r.full_match,
          format!("full_match={} matched={}/{}", r.full_match, r.matched_len, bin.len()));
    let break_at = bin.find('\u{17}').expect("fixture has a scroll break");
    let r = compiled.parse("BinaryScroll", &bin).expect("parse BinaryScroll");
    check("binary-scroll-rule", r.matched_len == break_at,
          format!("matched={} expected={}", r.matched_len, break_at));

    // Fixture 4 (negative): a malformed binary scroll must NOT
    // full-match `BinaryScroll`.
    let bad = read(&spike, "fixtures/bad-binary.phext");
    let r = compiled.parse("BinaryScroll", &bad).expect("parse bad binary");
    check("bad-binary-rejected", !r.full_match,
          format!("full_match={} matched={}/{}", r.full_match, r.matched_len, bad.len()));

    println!("---");
    if failures > 0 { println!("{failures} check(s) FAILED"); exit(1); }
    println!("all checks passed");
}
