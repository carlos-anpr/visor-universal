//! Rasterizado de páginas PDF con Poppler, el motor de Okular y Evince (solo Linux).
//!
//! WebKitGTK no implementa `CanvasRenderingContext2D.filter`, que pdf.js necesita para
//! las máscaras suaves de luminosidad, y su lienzo pinta los glifos con un antialiasing
//! irregular: partes de algunas páginas desaparecen y el texto sale con grosores
//! desiguales. En Linux las páginas se pintan con Poppler y pdf.js queda para la capa
//! de texto (selección y búsqueda) y la edición. En Windows (WebView2) no se usa.
//!
//! Los objetos de Poppler no son `Send`: un único hilo es dueño de todos los documentos
//! y atiende las peticiones en orden.

use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};

/// Documentos abiertos a la vez como máximo; al superarlo se cierra el más antiguo
/// (red de seguridad por si un plugin no llega a cerrar los suyos).
const MAX_DOCUMENTS: usize = 12;
/// Tope de píxeles por página, igual que el del lienzo del plugin.
const MAX_PIXELS: u64 = 40_000_000;

type Reply<T> = Sender<Result<T, String>>;

enum Request {
    Open(Vec<u8>, Reply<u64>),
    Render { id: u64, page: i32, rotation: i32, width: i32, height: i32, reply: Reply<Vec<u8>> },
    Close(u64),
}

fn worker() -> Result<Sender<Request>, String> {
    static WORKER: OnceLock<Mutex<Sender<Request>>> = OnceLock::new();
    let sender = WORKER.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<Request>();
        std::thread::Builder::new()
            .name("pdf-poppler".into())
            .spawn(move || serve(rx))
            .expect("no se pudo iniciar el hilo de Poppler");
        Mutex::new(tx)
    });
    sender.lock().map(|tx| tx.clone()).map_err(|_| "motor PDF no disponible".to_string())
}

fn serve(rx: mpsc::Receiver<Request>) {
    let mut documents: Vec<(u64, poppler::Document)> = Vec::new();
    let mut next_id = 1u64;
    for request in rx {
        match request {
            Request::Open(bytes, reply) => {
                let bytes = glib::Bytes::from_owned(bytes);
                let result = poppler::Document::from_bytes(&bytes, None)
                    .map(|document| {
                        let id = next_id;
                        next_id += 1;
                        if documents.len() >= MAX_DOCUMENTS {
                            documents.remove(0);
                        }
                        documents.push((id, document));
                        id
                    })
                    .map_err(|error| format!("Poppler no pudo abrir el PDF: {error}"));
                let _ = reply.send(result);
            }
            Request::Render { id, page, rotation, width, height, reply } => {
                let result = documents
                    .iter()
                    .find(|(key, _)| *key == id)
                    .ok_or_else(|| "documento PDF no abierto".to_string())
                    .and_then(|(_, document)| render(document, page, rotation, width, height));
                let _ = reply.send(result);
            }
            Request::Close(id) => documents.retain(|(key, _)| *key != id),
        }
    }
}

/// Pinta la página `page` (base 0) en un lienzo de `width`×`height` píxeles con un giro
/// extra de `rotation` grados (el `/Rotate` propio de la página ya lo aplica Poppler).
/// Devuelve los píxeles en RGBA opaco, fila a fila, listos para un `ImageData`.
fn render(document: &poppler::Document, page: i32, rotation: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
    if width <= 0 || height <= 0 || (width as u64) * (height as u64) > MAX_PIXELS {
        return Err(format!("tamaño de página no válido: {width}×{height}"));
    }
    let page = document.page(page).ok_or_else(|| format!("la página {} no existe", page + 1))?;
    let (page_w, page_h) = page.size();
    if page_w <= 0.0 || page_h <= 0.0 {
        return Err("página sin tamaño".into());
    }
    let rotation = rotation.rem_euclid(360) / 90 * 90;
    let quarter = rotation % 180 != 0;

    let mut surface = cairo::ImageSurface::create(cairo::Format::Rgb24, width, height).map_err(|e| e.to_string())?;
    {
        let cr = cairo::Context::new(&surface).map_err(|e| e.to_string())?;
        cr.set_source_rgb(1.0, 1.0, 1.0);
        cr.paint().map_err(|e| e.to_string())?;
        let (w, h) = (f64::from(width), f64::from(height));
        cr.translate(w / 2.0, h / 2.0);
        cr.rotate(f64::from(rotation).to_radians());
        // Tras un giro de 90°, el ancho de la página ocupa el alto del lienzo.
        let (sx, sy) = if quarter { (h / page_w, w / page_h) } else { (w / page_w, h / page_h) };
        cr.scale(sx, sy);
        cr.translate(-page_w / 2.0, -page_h / 2.0);
        page.render(&cr);
        cr.target().flush();
    }
    let stride = surface.stride() as usize;
    let data = surface.data().map_err(|e| e.to_string())?;
    let (width, height) = (width as usize, height as usize);
    let mut rgba = Vec::with_capacity(width * height * 4);
    for row in data.chunks_exact(stride).take(height) {
        // Rgb24 es un u32 nativo 0x00RRGGBB: en little endian, bytes B, G, R, X.
        for px in row[..width * 4].chunks_exact(4) {
            let value = u32::from_ne_bytes([px[0], px[1], px[2], px[3]]);
            rgba.extend_from_slice(&[(value >> 16) as u8, (value >> 8) as u8, value as u8, 255]);
        }
    }
    Ok(rgba)
}

fn call<T: Send + 'static>(make: impl FnOnce(Reply<T>) -> Request) -> Result<T, String> {
    let (tx, rx) = mpsc::channel();
    worker()?.send(make(tx)).map_err(|_| "motor PDF no disponible".to_string())?;
    rx.recv().map_err(|_| "el motor PDF no respondió".to_string())?
}

pub fn open(bytes: Vec<u8>) -> Result<u64, String> {
    call(|reply| Request::Open(bytes, reply))
}

pub fn render_page(id: u64, page: i32, rotation: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
    call(|reply| Request::Render { id, page, rotation, width, height, reply })
}

pub fn close(id: u64) {
    if let Ok(worker) = worker() {
        let _ = worker.send(Request::Close(id));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Vec<u8> {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-data/muestra-6-paginas.pdf");
        std::fs::read(dir).expect("PDF de prueba")
    }

    #[test]
    fn pinta_paginas_con_poppler() {
        let id = open(sample()).unwrap();
        let rgba = render_page(id, 0, 0, 120, 170).unwrap();
        assert_eq!(rgba.len(), 120 * 170 * 4);
        assert!(rgba.chunks_exact(4).all(|px| px[3] == 255));
        // La cabecera de la página 1 es azul: hay píxeles con azul dominante arriba.
        assert!(rgba[..120 * 20 * 4].chunks_exact(4).any(|px| px[2] > 180 && px[0] < 100));
        // Girada 90°: el lienzo apaisado también se rellena.
        assert_eq!(render_page(id, 0, 90, 170, 120).unwrap().len(), 170 * 120 * 4);
        assert!(render_page(id, 99, 0, 10, 10).is_err());
        assert!(render_page(id, 0, 0, 0, 10).is_err());
        close(id);
        assert!(render_page(id, 0, 0, 10, 10).is_err());
    }

    #[test]
    fn rechaza_bytes_que_no_son_pdf() {
        assert!(open(b"no es un pdf".to_vec()).is_err());
    }
}
