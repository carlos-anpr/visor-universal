//! Herramienta de prueba: `uv-word documento.docx salida.json [prefijo-de-marcadores]`.
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&args[1]).expect("no se pudo leer el documento");
    let started = std::time::Instant::now();
    match uv_word::layout_json(bytes, args.get(3).cloned().unwrap_or_default()) {
        Ok(json) => {
            std::fs::write(&args[2], &json).expect("no se pudo escribir");
            println!("{} ms, {} KB", started.elapsed().as_millis(), json.len() / 1024);
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
