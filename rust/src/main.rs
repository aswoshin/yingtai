use std::{env, fs, io::{self, Write}, process::ExitCode};

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let path = env::args().nth(1).ok_or("usage: parser-core <listing.html>")?;
    let html = fs::read_to_string(path)?;
    let rows = parser_core::parse_listing_cards(html, serde_json::Value::Null);
    let mut output = io::BufWriter::new(io::stdout().lock());
    serde_json::to_writer_pretty(&mut output, &rows)?;
    writeln!(output)?;
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => { eprintln!("{error}"); ExitCode::FAILURE }
    }
}
