//! Bux state-stream recorder (spike tooling; lives in this clone only).
//!
//! Boots ONE Bux machine on the shipped boot image (SUM_PROG at
//! $0600, reset vector $0600) using the clean-room 6502 core
//! directly, mirroring `Machine::new`'s boot state byte-for-byte
//! (RAM = 0xEA NOP sled; screen = black with four lit corners).
//! Steps the core instruction by instruction; after every step,
//! any RAM byte that changed is appended to the delta journal,
//! indexed by the cycle count at instruction retirement (the
//! finest granularity `Cpu6502::step` exposes).
//!
//! State for hashing = RAM (65,536 B) followed by the framebuffer
//! (280x192 = 53,760 B) = 119,296 B.
//!
//! Outputs (in the directory given as argv[2], default "."):
//!   stream.txt        header + initial state as hex + W records
//!   initial_state.bin raw initial state
//!   final_state.bin   raw final state
//! and prints both SHA-256 hashes + run statistics to stdout.
//!
//! Usage: record_stream [cycles] [outdir]

use bux::cpu6502::{Cpu6502, SUM_PROG};
use bux::machine::{SCREEN_H, SCREEN_W};
use bux::RAM_PER_MACHINE;
use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::fs;
use std::path::PathBuf;

fn sha256_hex(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let target_cycles: u64 = args.get(1).map(|s| s.parse().expect("cycles")).unwrap_or(1_000_000);
    let outdir = PathBuf::from(args.get(2).map(|s| s.as_str()).unwrap_or("."));
    fs::create_dir_all(&outdir).unwrap();

    // Boot state, mirroring Machine::new + main.rs's boot image.
    let mut ram = vec![0xEAu8; RAM_PER_MACHINE];
    ram[0x0600..0x0600 + SUM_PROG.len()].copy_from_slice(SUM_PROG);
    ram[0xFFFC] = 0x00;
    ram[0xFFFD] = 0x06;
    let mut screen = vec![0u8; SCREEN_W * SCREEN_H];
    screen[0] = 255;
    screen[SCREEN_W - 1] = 255;
    screen[SCREEN_W * (SCREEN_H - 1)] = 255;
    screen[SCREEN_W * SCREEN_H - 1] = 255;

    let mut initial = ram.clone();
    initial.extend_from_slice(&screen);
    let initial_hash = sha256_hex(&initial);

    let mut cpu = Cpu6502::new();
    cpu.reset(&ram);

    let t0 = std::time::Instant::now();
    let mut journal = String::new();
    let mut events: u64 = 0;
    let mut steps: u64 = 0;
    let mut cycles: u64 = 0;
    let mut prev = ram.clone();
    while cycles < target_cycles {
        let spent = cpu.step(&mut ram) as u64;
        cycles += spent;
        steps += 1;
        if ram != prev {
            for addr in 0..RAM_PER_MACHINE {
                if ram[addr] != prev[addr] {
                    let _ = writeln!(journal, "W {cycles} {addr} {} {}", prev[addr], ram[addr]);
                    events += 1;
                }
            }
            prev.copy_from_slice(&ram);
        }
    }
    let wall = t0.elapsed();

    let mut final_state = ram.clone();
    final_state.extend_from_slice(&screen);
    let final_hash = sha256_hex(&final_state);
    let sum = (ram[0x11] as u16) << 8 | ram[0x10] as u16;

    // stream.txt: header, initial state hex (64 B per line), journal.
    let total = initial.len();
    let n_init_lines = total / 64;
    let mut stream = String::new();
    let _ = writeln!(stream, "BUXSTREAM1 {total} {n_init_lines} {events}");
    for chunk in initial.chunks(64) {
        for b in chunk {
            let _ = write!(stream, "{b:02X}");
        }
        stream.push('\n');
    }
    stream.push_str(&journal);

    fs::write(outdir.join("stream.txt"), &stream).unwrap();
    let mut j = String::new();
    let _ = writeln!(j, "BUXJ1");
    let _ = writeln!(j, "boot SUM_PROG @ $0600, reset vector $0600, core bux-6502 (clean-room, MIT)");
    let _ = writeln!(j, "cycles {cycles}");
    let _ = writeln!(j, "steps {steps}");
    let _ = writeln!(j, "state_layout ram[0..65536) ++ screen[0..53760) = 119296 bytes");
    let _ = writeln!(j, "initial_sha256 {initial_hash}");
    let _ = writeln!(j, "final_sha256 {final_hash}");
    let _ = writeln!(j, "events {events}");
    let _ = writeln!(j, "record W <retire_cycle> <addr> <old> <new>");
    j.push_str(&journal);
    fs::write(outdir.join("journal.txt"), &j).unwrap();
    fs::write(outdir.join("initial_state.bin"), &initial).unwrap();
    fs::write(outdir.join("final_state.bin"), &final_state).unwrap();

    println!("cycles         {cycles} (target {target_cycles})");
    println!("steps          {steps}");
    println!("delta events   {events}");
    println!("sum $10/$11    ${sum:04X} {}", if sum == 0x7F80 { "(correct)" } else { "(WRONG)" });
    println!("initial_sha256 {initial_hash}");
    println!("final_sha256   {final_hash}");
    println!("recorder wall  {:.3}s", wall.as_secs_f64());
    println!("stream bytes   {}", stream.len());
}
