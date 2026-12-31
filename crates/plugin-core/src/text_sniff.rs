//! Reconoce texto plano por su contenido, para abrir archivos cuya extensión no dice nada.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const SAMPLE: u64 = 64 * 1024;

/// ¿Es texto? Mira el principio y el final: algunos binarios empiezan con una cabecera legible.
pub fn is_text_file(path: &Path) -> bool {
    let sample = |from: u64| -> std::io::Result<Vec<u8>> {
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(from))?;
        let mut bytes = Vec::new();
        file.take(SAMPLE).read_to_end(&mut bytes)?;
        Ok(bytes)
    };
    let Ok(meta) = std::fs::metadata(path) else { return false };
    if !meta.is_file() {
        return false;
    }
    let Ok(head) = sample(0) else { return false };
    if !is_text(&head) {
        return false;
    }
    if meta.len() <= SAMPLE {
        return true;
    }
    // Posición par, para no partir un carácter UTF-16.
    let Ok(tail) = sample((meta.len() - SAMPLE.min(meta.len())) & !1) else { return false };
    match utf16(&head) {
        Some(_) => utf16_text(&tail, utf16(&head) == Some(true)),
        None => single_byte_text(&tail),
    }
}

/// `Some(true)` si parece UTF-16 LE, `Some(false)` si BE.
fn utf16(bytes: &[u8]) -> Option<bool> {
    match bytes {
        [0xFF, 0xFE, ..] => return Some(true),
        [0xFE, 0xFF, ..] => return Some(false),
        _ => {}
    }
    let pairs = (bytes.len() / 2).min(2048);
    if pairs < 2 {
        return None;
    }
    let zeros = |offset: usize| bytes.chunks_exact(2).take(pairs).filter(|p| p[offset] == 0).count() as f32 / pairs as f32;
    let (even, odd) = (zeros(0), zeros(1));
    if odd > 0.3 && even < 0.08 {
        Some(true)
    } else if even > 0.3 && odd < 0.08 {
        Some(false)
    } else {
        None
    }
}

pub fn is_text(bytes: &[u8]) -> bool {
    match utf16(bytes) {
        Some(little) => utf16_text(bytes, little),
        None => single_byte_text(bytes),
    }
}

/// Controles que sí aparecen en archivos de texto: retroceso, tabulación, saltos y secuencias ANSI.
fn odd_control(c: u32) -> bool {
    (c < 32 && !matches!(c, 8..=13 | 27)) || c == 127
}

fn utf16_text(bytes: &[u8], little: bool) -> bool {
    let units = bytes.chunks_exact(2).map(|p| if little { u16::from_le_bytes([p[0], p[1]]) } else { u16::from_be_bytes([p[0], p[1]]) });
    let (mut total, mut controls, mut broken) = (0usize, 0usize, 0usize);
    for c in char::decode_utf16(units) {
        total += 1;
        match c {
            Ok(c) => controls += usize::from(odd_control(c as u32) || c == '\u{FFFF}'),
            Err(_) => broken += 1,
        }
    }
    // Un par suplente partido en cada borde de la muestra no cuenta.
    controls <= total / 200 && broken <= 2
}

fn single_byte_text(bytes: &[u8]) -> bool {
    if bytes.contains(&0) {
        return false;
    }
    let controls = bytes.iter().filter(|b| odd_control(u32::from(**b))).count();
    if valid_utf8(bytes) {
        return controls <= bytes.len() / 100;
    }
    // Windows-1252 y similares: casi todo legible y sin un solo control.
    let high = bytes.iter().filter(|b| **b >= 128).count();
    controls == 0 && high * 10 <= bytes.len() * 3
}

/// UTF-8 válido salvo por un carácter cortado al principio o al final de la muestra.
fn valid_utf8(bytes: &[u8]) -> bool {
    let start = bytes.iter().take(3).take_while(|b| **b & 0xC0 == 0x80).count();
    match std::str::from_utf8(&bytes[start..]) {
        Ok(_) => true,
        Err(e) => e.error_len().is_none(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_texto() {
        let wide = |s: &str, little: bool| s.encode_utf16().flat_map(|u| if little { u.to_le_bytes() } else { u.to_be_bytes() }).collect::<Vec<u8>>();
        assert!(is_text(b""));
        assert!(is_text(b"hola"));
        assert!(is_text("clave = coraz\u{f3}n \u{20ac} \u{6f22}\r\n".as_bytes()));
        assert!(is_text(b"a\xF1o espa\xF1ol en Windows-1252\r\n"));
        assert!(is_text(b"\x1b[32mlog con color\x1b[0m\n"));
        assert!(is_text(&wide("Archivo del registro", true)));
        assert!(is_text(&wide("Archivo del registro", false)));
        assert!(is_text("cortado al final \u{20ac}".as_bytes().split_last().unwrap().1));
    }

    #[test]
    fn descarta_binarios() {
        assert!(!is_text(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"));
        assert!(!is_text(b"MZ\x90\0\x03\0\0\0"));
        assert!(!is_text(b"PK\x03\x04\x14\0\x06\0"));
        let noise: Vec<u8> = (0..4096u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8 | 1).collect();
        assert!(!is_text(&noise));
    }

    #[test]
    fn mira_tambien_el_final() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("datos.raro");
        let mut bytes = "línea de texto\n".repeat(10_000).into_bytes();
        std::fs::write(&path, &bytes).unwrap();
        assert!(is_text_file(&path));
        bytes.extend([0u8, 1, 2, 3].repeat(100));
        std::fs::write(&path, &bytes).unwrap();
        assert!(!is_text_file(&path));
        assert!(!is_text_file(dir.path()));
    }
}
