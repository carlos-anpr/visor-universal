//! Copiar una imagen al portapapeles de Windows en tres formatos a la vez:
//!
//! - `CF_DIB`: `BITMAPINFOHEADER` + píxeles BGRA de 32 bits *bottom-up*
//!   (Paint, Word, WhatsApp y casi cualquier aplicación).
//! - Formato registrado `"PNG"`: los bytes PNG tal cual (conserva la transparencia
//!   en las apps que lo entienden: Office, navegadores, Teams…).
//! - `CF_HDROP` (+ `Preferred DropEffect = COPIA`): un archivo físico, para que
//!   `Ctrl+V` en una carpeta del Explorador pegue la imagen como archivo.
//!
//! La construcción de los bloques binarios es pura y se prueba en cualquier SO;
//! solo la escritura en el portapapeles es específica de Windows.
//!
//! En Linux (`copy_image_linux`) se ofrece `image/png` + el archivo como
//! `x-special/gnome-copied-files` y `text/uri-list` mediante el portapapeles de GTK.

use std::path::{Path, PathBuf};

/// Límite de memoria para decodificar (≈ 16 384 × 8 192 RGBA).
const MAX_DECODE_BYTES: usize = 512 * 1024 * 1024;

/// Imagen decodificada en RGBA de 8 bits por canal.
pub struct Rgba {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// Decodifica un PNG (paleta, gris, 16 bits… se normalizan a 8 bits) a RGBA.
pub fn decode_png_rgba(png_bytes: &[u8]) -> Result<Rgba, String> {
    let limits = png::Limits { bytes: MAX_DECODE_BYTES };
    let mut decoder = png::Decoder::new_with_limits(std::io::Cursor::new(png_bytes), limits);
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().map_err(|e| format!("PNG no válido: {e}"))?;
    let size = reader
        .output_buffer_size()
        .ok_or_else(|| "La imagen es demasiado grande".to_string())?;
    let mut buf = vec![0u8; size];
    let info = reader.next_frame(&mut buf).map_err(|e| format!("PNG no válido: {e}"))?;
    let (w, h) = (info.width, info.height);
    let src = &buf[..info.buffer_size()];
    let n = (w as usize) * (h as usize);
    let mut pixels = Vec::with_capacity(n * 4);
    let stride = info.line_size;
    for y in 0..h as usize {
        let row = &src[y * stride..y * stride + stride];
        match info.color_type {
            png::ColorType::Rgba => pixels.extend_from_slice(&row[..w as usize * 4]),
            png::ColorType::Rgb => row[..w as usize * 3].chunks_exact(3).for_each(|p| pixels.extend_from_slice(&[p[0], p[1], p[2], 255])),
            png::ColorType::GrayscaleAlpha => row[..w as usize * 2].chunks_exact(2).for_each(|p| pixels.extend_from_slice(&[p[0], p[0], p[0], p[1]])),
            png::ColorType::Grayscale => row[..w as usize].iter().for_each(|&g| pixels.extend_from_slice(&[g, g, g, 255])),
            png::ColorType::Indexed => return Err("PNG con paleta no expandida".into()),
        }
    }
    Ok(Rgba { width: w, height: h, pixels })
}

/// Bloque `CF_DIB`: `BITMAPINFOHEADER` (40 bytes, 32 bpp, `BI_RGB`, alto positivo =
/// *bottom-up*) seguido de las filas BGRA empezando por la de abajo.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn build_dib(img: &Rgba) -> Vec<u8> {
    let (w, h) = (img.width as usize, img.height as usize);
    let image_size = w * h * 4;
    let mut out = Vec::with_capacity(40 + image_size);
    out.extend_from_slice(&40u32.to_le_bytes()); // biSize
    out.extend_from_slice(&(img.width as i32).to_le_bytes()); // biWidth
    out.extend_from_slice(&(img.height as i32).to_le_bytes()); // biHeight (>0: bottom-up)
    out.extend_from_slice(&1u16.to_le_bytes()); // biPlanes
    out.extend_from_slice(&32u16.to_le_bytes()); // biBitCount
    out.extend_from_slice(&0u32.to_le_bytes()); // biCompression = BI_RGB
    out.extend_from_slice(&(image_size as u32).to_le_bytes()); // biSizeImage
    out.extend_from_slice(&3780i32.to_le_bytes()); // biXPelsPerMeter (96 ppp)
    out.extend_from_slice(&3780i32.to_le_bytes()); // biYPelsPerMeter
    out.extend_from_slice(&0u32.to_le_bytes()); // biClrUsed
    out.extend_from_slice(&0u32.to_le_bytes()); // biClrImportant
    for y in (0..h).rev() {
        for p in img.pixels[y * w * 4..(y + 1) * w * 4].chunks_exact(4) {
            out.extend_from_slice(&[p[2], p[1], p[0], p[3]]);
        }
    }
    out
}

/// Bloque `CF_HDROP`: `DROPFILES` (20 bytes, `pFiles = 20`, `fWide = 1`) + rutas
/// UTF-16LE terminadas en NUL y un NUL final adicional.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn build_hdrop(paths: &[&Path]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&20u32.to_le_bytes()); // pFiles
    out.extend_from_slice(&0i32.to_le_bytes()); // pt.x
    out.extend_from_slice(&0i32.to_le_bytes()); // pt.y
    out.extend_from_slice(&0u32.to_le_bytes()); // fNC
    out.extend_from_slice(&1u32.to_le_bytes()); // fWide
    for p in paths {
        for u in p.as_os_str().to_string_lossy().encode_utf16() {
            out.extend_from_slice(&u.to_le_bytes());
        }
        out.extend_from_slice(&[0, 0]);
    }
    out.extend_from_slice(&[0, 0]);
    out
}

/// Nombre de archivo seguro para Windows a partir del nombre sugerido, siempre `.png`.
pub fn clean_png_name(file_name: Option<&str>) -> String {
    // El nombre sugerido puede venir con ruta de Windows o POSIX: se corta por ambos
    // separadores (en Unix `Path::file_name` no trata `\` como separador).
    let raw = file_name
        .map(|n| n.trim().rsplit(['/', '\\']).next().unwrap_or("").to_string())
        .unwrap_or_default();
    let stem = match raw.rsplit_once('.') {
        Some((s, _)) if !s.is_empty() => s.to_string(),
        _ => raw,
    };
    let mut s: String = stem
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    s = s.trim().trim_end_matches(['.', ' ']).to_string();
    if s.chars().count() > 120 {
        s = s.chars().take(120).collect();
    }
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"];
    if s.is_empty() {
        s = "imagen".into();
    } else if reserved.contains(&s.to_ascii_uppercase().as_str()) {
        s = format!("_{s}");
    }
    format!("{s}.png")
}

/// Carpeta temporal donde se dejan las imágenes copiadas sin archivo de origen.
pub fn temp_clip_dir() -> PathBuf {
    std::env::temp_dir().join("VisorUniversal").join("portapapeles")
}

/// Decide qué archivo va en `CF_HDROP`: `source_path` si existe; si no, guarda el PNG
/// en `%TEMP%\VisorUniversal\portapapeles\<nombre>.png`.
pub fn resolve_drop_file(png_bytes: &[u8], file_name: Option<&str>, source_path: Option<&str>, temp_dir: &Path) -> Result<PathBuf, String> {
    if let Some(src) = source_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(src);
        if p.is_file() {
            return Ok(std::path::absolute(&p).unwrap_or(p));
        }
    }
    std::fs::create_dir_all(temp_dir).map_err(|e| format!("No se pudo crear «{}»: {e}", temp_dir.display()))?;
    let path = temp_dir.join(clean_png_name(file_name));
    crate::fsio::write_atomic(&path, png_bytes).map_err(|e| format!("No se pudo guardar «{}»: {e}", path.display()))?;
    Ok(path)
}

/// Copia la imagen al portapapeles. Devuelve la ruta del archivo puesto en `CF_HDROP`.
#[cfg(not(target_os = "linux"))]
pub fn copy_image(png_bytes: &[u8], file_name: Option<&str>, source_path: Option<&str>, owner: Option<isize>) -> Result<String, String> {
    let img = decode_png_rgba(png_bytes)?;
    let dib = build_dib(&img);
    let file = resolve_drop_file(png_bytes, file_name, source_path, &temp_clip_dir())?;
    let hdrop = build_hdrop(&[file.as_path()]);
    write_clipboard(&dib, png_bytes, &hdrop, owner)?;
    Ok(file.to_string_lossy().into_owned())
}

#[cfg(windows)]
fn write_clipboard(dib: &[u8], png_bytes: &[u8], hdrop: &[u8], owner: Option<isize>) -> Result<(), String> {
    use windows_sys::Win32::Foundation::{GlobalFree, HWND};
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_DIB: u32 = 8;
    const CF_HDROP: u32 = 15;

    fn register(name: &str) -> Result<u32, String> {
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        match unsafe { RegisterClipboardFormatW(wide.as_ptr()) } {
            0 => Err(format!("No se pudo registrar el formato «{name}»")),
            id => Ok(id),
        }
    }

    /// Copia `data` a un bloque global y lo entrega al portapapeles (que pasa a ser su dueño).
    unsafe fn set(format: u32, data: &[u8]) -> Result<(), String> {
        let h = GlobalAlloc(GMEM_MOVEABLE, data.len().max(1));
        if h.is_null() {
            return Err("Memoria insuficiente para el portapapeles".into());
        }
        let ptr = GlobalLock(h) as *mut u8;
        if ptr.is_null() {
            GlobalFree(h);
            return Err("No se pudo bloquear la memoria del portapapeles".into());
        }
        std::ptr::copy_nonoverlapping(data.as_ptr(), ptr, data.len());
        GlobalUnlock(h);
        if SetClipboardData(format, h).is_null() {
            GlobalFree(h);
            return Err(format!("SetClipboardData({format}) falló: {}", std::io::Error::last_os_error()));
        }
        Ok(())
    }

    let png_format = register("PNG")?;
    let drop_effect = register("Preferred DropEffect")?;

    // Otro proceso puede tener el portapapeles abierto un instante: reintentar.
    let hwnd = owner.unwrap_or(0) as HWND;
    let mut opened = false;
    for attempt in 0..10u64 {
        if unsafe { OpenClipboard(hwnd) } != 0 {
            opened = true;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20 * (attempt + 1)));
    }
    if !opened {
        return Err(format!("El portapapeles está ocupado por otra aplicación: {}", std::io::Error::last_os_error()));
    }
    let result = unsafe {
        (|| {
            if EmptyClipboard() == 0 {
                return Err(format!("No se pudo vaciar el portapapeles: {}", std::io::Error::last_os_error()));
            }
            set(CF_DIB, dib)?;
            set(png_format, png_bytes)?;
            set(CF_HDROP, hdrop)?;
            // DROPEFFECT_COPY: pegar en el Explorador copia, nunca mueve el original.
            set(drop_effect, &1u32.to_le_bytes())
        })()
    };
    unsafe { CloseClipboard() };
    result
}

#[cfg(all(not(windows), not(target_os = "linux")))]
fn write_clipboard(_dib: &[u8], _png: &[u8], _hdrop: &[u8], _owner: Option<isize>) -> Result<(), String> {
    Err("Copiar imágenes al portapapeles no está disponible en este sistema".into())
}

/// URI `file://` de una ruta absoluta con los bytes fuera de RFC 3986 escapados
/// (también `'`, para poder incrustarla en literales GVariant de `gdbus`).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn file_uri(path: &Path) -> String {
    #[cfg(unix)]
    let bytes: Vec<u8> = {
        use std::os::unix::ffi::OsStrExt;
        path.as_os_str().as_bytes().to_vec()
    };
    #[cfg(not(unix))]
    let bytes: Vec<u8> = path.to_string_lossy().replace('\\', "/").into_bytes();
    let mut out = String::from("file://");
    if !bytes.starts_with(b"/") {
        out.push('/');
    }
    for b in bytes {
        if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Linux (GTK, X11 y Wayland): ofrece la imagen como `image/png` y el archivo como
/// `x-special/gnome-copied-files` + `text/uri-list`, de modo que `Ctrl+V` pega la
/// imagen en GIMP, LibreOffice o el navegador y el archivo en Nautilus/Dolphin.
/// GTK exige el hilo principal: se despacha con `run_on_main_thread` y se espera
/// el resultado. Devuelve la ruta del archivo ofrecido.
#[cfg(target_os = "linux")]
pub fn copy_image_linux<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    png_bytes: Vec<u8>,
    file_name: Option<&str>,
    source_path: Option<&str>,
) -> Result<String, String> {
    decode_png_rgba(&png_bytes)?; // valida antes de tocar el portapapeles
    let file = resolve_drop_file(&png_bytes, file_name, source_path, &temp_clip_dir())?;
    let uri = file_uri(&file);
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(gtk_set_image(png_bytes, uri));
        })
        .map_err(|e| format!("No se pudo acceder al portapapeles: {e}"))?;
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .map_err(|_| "El portapapeles no respondió".to_string())??;
    Ok(file.to_string_lossy().into_owned())
}

#[cfg(target_os = "linux")]
fn gtk_set_image(png_bytes: Vec<u8>, uri: String) -> Result<(), String> {
    use gtk::{gdk, TargetEntry, TargetFlags};
    const PNG: u32 = 0;
    const GNOME_FILES: u32 = 1;
    const URI_LIST: u32 = 2;
    let targets = [
        TargetEntry::new("image/png", TargetFlags::empty(), PNG),
        TargetEntry::new("x-special/gnome-copied-files", TargetFlags::empty(), GNOME_FILES),
        TargetEntry::new("text/uri-list", TargetFlags::empty(), URI_LIST),
    ];
    let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
    let ok = clipboard.set_with_data(&targets, move |_, sel, info| {
        let target = sel.target();
        match info {
            PNG => sel.set(&target, 8, &png_bytes),
            GNOME_FILES => sel.set(&target, 8, format!("copy\n{uri}").as_bytes()),
            _ => sel.set(&target, 8, format!("{uri}\r\n").as_bytes()),
        }
    });
    if !ok {
        return Err("No se pudo escribir en el portapapeles".into());
    }
    // Permite que un gestor de portapapeles conserve el contenido al cerrar la app
    // (NULL/0 = todos los formatos ofrecidos).
    {
        use gtk::glib::translate::ToGlibPtr;
        unsafe { gtk::ffi::gtk_clipboard_set_can_store(clipboard.to_glib_none().0, std::ptr::null(), 0) };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_png(w: u32, h: u32, color: png::ColorType, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut e = png::Encoder::new(&mut out, w, h);
            e.set_color(color);
            e.set_depth(png::BitDepth::Eight);
            let mut wr = e.write_header().unwrap();
            wr.write_image_data(data).unwrap();
        }
        out
    }

    #[test]
    fn dib_cabecera_y_filas_bottom_up_bgra() {
        // 2×2: fila superior roja (opaca) y verde (alfa 128); inferior azul y blanca.
        let rgba = [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 255, 255, 255, 0];
        let img = decode_png_rgba(&encode_png(2, 2, png::ColorType::Rgba, &rgba)).unwrap();
        assert_eq!((img.width, img.height), (2, 2));
        let dib = build_dib(&img);
        assert_eq!(dib.len(), 40 + 16);
        let u32_at = |o: usize| u32::from_le_bytes(dib[o..o + 4].try_into().unwrap());
        let u16_at = |o: usize| u16::from_le_bytes(dib[o..o + 2].try_into().unwrap());
        assert_eq!(u32_at(0), 40);
        assert_eq!(u32_at(4) as i32, 2);
        assert_eq!(u32_at(8) as i32, 2, "alto positivo = bottom-up");
        assert_eq!(u16_at(12), 1);
        assert_eq!(u16_at(14), 32);
        assert_eq!(u32_at(16), 0, "BI_RGB");
        assert_eq!(u32_at(20), 16);
        // Primera fila del DIB = fila inferior de la imagen, en BGRA.
        assert_eq!(&dib[40..48], &[255, 0, 0, 255, 255, 255, 255, 0]);
        assert_eq!(&dib[48..56], &[0, 0, 255, 255, 0, 255, 0, 128]);
    }

    #[test]
    fn dib_desde_rgb_y_gris() {
        let img = decode_png_rgba(&encode_png(1, 1, png::ColorType::Rgb, &[10, 20, 30])).unwrap();
        assert_eq!(&build_dib(&img)[40..], &[30, 20, 10, 255]);
        let img = decode_png_rgba(&encode_png(2, 1, png::ColorType::Grayscale, &[7, 9])).unwrap();
        assert_eq!(&build_dib(&img)[40..], &[7, 7, 7, 255, 9, 9, 9, 255]);
        assert!(decode_png_rgba(b"no es un png").is_err());
    }

    #[test]
    fn hdrop_dropfiles_utf16_doble_nul() {
        let p = Path::new(r"C:\Temp\Fotos ñ\imagen €.png");
        let b = build_hdrop(&[p]);
        assert_eq!(u32::from_le_bytes(b[0..4].try_into().unwrap()), 20, "pFiles");
        assert_eq!(&b[4..16], &[0u8; 12], "pt y fNC a cero");
        assert_eq!(u32::from_le_bytes(b[16..20].try_into().unwrap()), 1, "fWide");
        let units: Vec<u16> = b[20..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let expected: Vec<u16> = p.to_str().unwrap().encode_utf16().chain([0, 0]).collect();
        assert_eq!(units, expected);
        // Dos rutas: separadas por NUL y con NUL final adicional.
        let b2 = build_hdrop(&[Path::new("a"), Path::new("b")]);
        assert_eq!(&b2[20..], &[b'a', 0, 0, 0, b'b', 0, 0, 0, 0, 0]);
    }

    #[test]
    fn nombres_limpios() {
        assert_eq!(clean_png_name(Some("foto.jpg")), "foto.png");
        assert_eq!(clean_png_name(Some(r"C:\x\mi:foto?*.webp")), "mi_foto__.png");
        assert_eq!(clean_png_name(Some("  ")), "imagen.png");
        assert_eq!(clean_png_name(None), "imagen.png");
        assert_eq!(clean_png_name(Some("con.bmp")), "_con.png");
        assert_eq!(clean_png_name(Some("captura. ")), "captura.png");
    }

    #[test]
    fn archivo_para_hdrop() {
        let t = tempfile::tempdir().unwrap();
        let png_bytes = encode_png(1, 1, png::ColorType::Rgb, &[1, 2, 3]);
        let origen = t.path().join("origen.png");
        std::fs::write(&origen, &png_bytes).unwrap();
        let tmp = t.path().join("clip");
        // Con origen existente: se usa tal cual y no se crea nada en la carpeta temporal.
        let r = resolve_drop_file(&png_bytes, Some("x.png"), origen.to_str(), &tmp).unwrap();
        assert_eq!(r, origen);
        assert!(!tmp.exists());
        // Sin origen (o inexistente): se guarda el PNG con nombre limpio.
        let r = resolve_drop_file(&png_bytes, Some("Mi foto?.webp"), Some("C:/no/existe.png"), &tmp).unwrap();
        assert_eq!(r, tmp.join("Mi foto_.png"));
        assert_eq!(std::fs::read(&r).unwrap(), png_bytes);
    }

    #[cfg(unix)]
    #[test]
    fn uri_de_archivo_escapada() {
        assert_eq!(file_uri(Path::new("/tmp/a b/ñ'x#.png")), "file:///tmp/a%20b/%C3%B1%27x%23.png");
        assert_eq!(file_uri(Path::new("/home/u/foto-1_v2.~.png")), "file:///home/u/foto-1_v2.~.png");
    }
}
