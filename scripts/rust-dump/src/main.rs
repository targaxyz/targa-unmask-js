//! Writes test/rust.json: what targa-unmask (Rust) answers for a set of
//! texts, for the JavaScript package to replay: findings, findings_with,
//! unmask_mapped text and the original span of every character of the
//! unmasked text. Needs targa-unmask-rs checked out next to this repository.
//!
//! ```sh
//! R=../targa-unmask-rs
//! python3 scripts/rust-dump/extract.py $R/tests/findings.rs $R/tests/positions.rs $R/tests/unmask.rs $R/src/*.rs
//! CARGO_TARGET_DIR=/tmp/rust-dump cargo run --release \
//!     --manifest-path scripts/rust-dump/Cargo.toml -- $R literals.json test/rust.json
//! rm literals.json
//! ```

use serde_json::{json, Map, Value};
use targa_unmask::{findings, findings_with, unmask, unmask_mapped, Options};

fn options() -> Vec<(&'static str, Options)> {
    vec![
        ("plain", Options::new()),
        ("leet", Options::new().leet(true)),
        ("accents", Options::new().accents(false)),
        ("case", Options::new().lower(false)),
        ("allOff", Options::new().leet(true).accents(false).lower(false)),
        ("thorough", Options::thorough()),
        ("thoroughLeet", Options::thorough().leet(true).accents(false)),
        ("thoroughCase", Options::thorough().lower(false)),
    ]
}

fn js_options(o: &Options) -> Value {
    json!({
        "leet": o.leet, "accents": o.accents, "lower": o.lower,
        "splitLetters": o.split_letters, "tags": o.tags, "emojiLetters": o.emoji_letters,
        "leetInContext": o.leet_in_context, "strikeThrough": o.strike_through,
    })
}

const WITH: [&str; 4] = ["plain", "leet", "thoroughCase", "thoroughLeet"];

struct Random(u64);
impl Random {
    fn below(&mut self, n: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) as usize) % n
    }
}

fn dump(s: &str, spans: bool) -> Value {
    let mut mapped = Map::new();
    let mut with = Map::new();
    for (name, o) in options() {
        let m = unmask_mapped(s, &o);
        assert_eq!(m.text, unmask(s, &o));
        let mut entry = Map::new();
        entry.insert("text".into(), json!(m.text));
        let len = m.text.len();
        let whole = m.original_span(0..len);
        entry.insert("whole".into(), json!([whole.start, whole.end]));
        if spans {
            let mut flat = Vec::new();
            for (i, c) in m.text.char_indices() {
                let sp = m.original_span(i..i + c.len_utf8());
                flat.push(sp.start);
                flat.push(sp.end);
            }
            entry.insert("chars".into(), json!(flat));
            // Each word (split at spaces) and the empty range at its start.
            let mut words = Vec::new();
            let mut at = 0;
            for w in m.text.split(' ') {
                let sp = m.original_span(at..at + w.len());
                let empty = m.original_span(at..at);
                words.push(json!([at, at + w.len(), sp.start, sp.end, empty.start]));
                at += w.len() + 1;
            }
            entry.insert("words".into(), json!(words));
        }
        mapped.insert(name.into(), Value::Object(entry));
        if WITH.contains(&name) {
            with.insert(name.into(), serde_json::to_value(findings_with(s, &o)).unwrap());
        }
    }
    json!({
        "s": s,
        "findings": serde_json::to_value(findings(s)).unwrap(),
        "with": with,
        "mapped": mapped,
    })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let rs = &args[1];
    let read = |p: &str| -> Value {
        serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
    };
    let literals = read(&args[2]);
    let mut groups = Map::new();

    let lits: Vec<String> = literals["texts"].as_array().unwrap().iter()
        .map(|v| v.as_str().unwrap().to_string()).collect();
    groups.insert("literals".into(), json!(lits.iter().map(|s| dump(s, true)).collect::<Vec<_>>()));

    let vectors = read(&format!("{rs}/tests/vectors.json"));
    let v: Vec<Value> = vectors["rows"].as_array().unwrap().iter()
        .map(|r| dump(r["s"].as_str().unwrap(), true)).collect();
    groups.insert("vectors".into(), json!(v));

    let innocent = read(&format!("{rs}/tests/innocent.json"));
    let v: Vec<Value> = innocent["lines"].as_array().unwrap().iter()
        .map(|r| dump(r.as_str().unwrap(), false)).collect();
    groups.insert("innocent".into(), json!(v));

    let disguised = read(&format!("{rs}/tests/disguised.json"));
    let v: Vec<Value> = disguised["rows"].as_array().unwrap().iter()
        .map(|r| dump(r["s"].as_str().unwrap(), false)).collect();
    groups.insert("disguised".into(), json!(v));

    // Random texts, made the way tests/positions.rs makes them.
    let alphabet: Vec<char> = literals["alphabet"].as_str().unwrap().chars().collect();
    let mut random = Random(0x7A26_A001);
    let mut v = Vec::new();
    for round in 0..500 {
        let len = 1 + random.below(if round % 10 == 0 { 40 } else { 12 });
        let few: Vec<char> = (0..1 + random.below(5))
            .map(|_| alphabet[random.below(alphabet.len())]).collect();
        let mut text = String::new();
        for _ in 0..len {
            text.push(if random.below(4) == 0 {
                alphabet[random.below(alphabet.len())]
            } else {
                few[random.below(few.len())]
            });
        }
        v.push(dump(&text, true));
    }
    groups.insert("random".into(), json!(v));

    let mut opts = Map::new();
    for (name, o) in options() {
        opts.insert(name.into(), js_options(&o));
    }
    let out = json!({
        "about": "What targa-unmask (Rust) answers, written by scripts/rust-dump (see src/main.rs there). findings is findings(s); with holds findings_with(s, options); mapped holds unmask_mapped(s, options): its text, the byte span of the whole text, and (when present) the byte span of each character (chars, flat start/end pairs) and of each space-separated word ([start, end] in the unmasked text, original start, end, and the start of the empty span at the word).",
        "crate": "targa-unmask 0.2.1",
        "options": opts,
        "groups": groups,
    });
    std::fs::write(&args[3], serde_json::to_string(&out).unwrap()).unwrap();
}
