//! Maqueta un `.docx` con WordCraft y lo entrega como páginas HTML de posición absoluta.
//!
//! WordCraft (https://github.com/storytold/wordcraft, © ArtCraft Team y colaboradores, MIT o
//! Apache-2.0) decide dónde va cada línea; aquí solo se traduce su lista de dibujo a texto real,
//! para que el visor conserve selección, búsqueda, enlaces e impresión.
mod hyphens;
mod prepare;
mod watermark;

use base64::Engine as _;
use kurbo::{BezPath, Shape as _};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use wordcraft_doc::{connector::LineCap, para::ShapeKind, Document, Path, Rgb, StoryRef, Watermark};
use wordcraft_fonts::{FaceRef, FontDb};
use wordcraft_geom::Rect;
use wordcraft_layout::display::{seg_path, DisplayOptions, Draw, ItemDisplay, Paint, Stroke};
use wordcraft_layout::{LayoutCache, LayoutOptions, Page, Placed};
use wordcraft_render::{render_items, render_page, shape_path, RenderOptions, Rendered};

#[derive(Serialize)]
pub struct WordPage {
    /// Tamaño del papel en puntos.
    pub w: f32,
    pub h: f32,
    pub html: String,
}

#[derive(Serialize)]
pub struct WordLayout {
    /// Reglas `@font-face`: han de ir en el documento, no en un shadow root.
    pub fonts: String,
    pub css: String,
    pub pages: Vec<WordPage>,
    /// Imágenes como URI `data:`, por clave (`data-m` en el HTML).
    pub media: BTreeMap<String, String>,
}

/// Maqueta en un hilo propio: un documento patológico no debe agotar la pila ni tumbar la app.
pub fn layout_json(bytes: Vec<u8>, prefix: String) -> Result<String, String> {
    std::thread::Builder::new()
        .name("uv-word".into())
        .stack_size(64 << 20)
        .spawn(move || layout(&bytes, &prefix).and_then(|l| serde_json::to_string(&l).map_err(|e| e.to_string())))
        .map_err(|e| e.to_string())?
        .join()
        .map_err(|_| "el motor de Word no pudo maquetar este documento".to_string())?
}

pub fn layout(bytes: &[u8], prefix: &str) -> Result<WordLayout, String> {
    hyphens::install();
    let prepared = prepare::prepare(bytes);
    let mut doc = wordcraft_docx::read(prepared.bytes.as_deref().unwrap_or(bytes)).map_err(|e| e.to_string())?;
    prepare::adjust(&mut doc, &prepared);
    // El motor la pinta en todas las hojas; Word, solo donde la lleva el encabezado.
    let watermark = doc.settings.watermark.take().map(|mark| (mark, watermark::places(bytes)));
    let laid = wordcraft_layout::layout(&doc, &mut LayoutCache::new(), &LayoutOptions { hide_deleted: true, output_page_refs: true, ..Default::default() });
    let mut paragraphs = HashMap::new();
    let mut anchors: HashMap<Path, Vec<String>> = HashMap::new();
    for (name, pos) in doc.bookmarks() {
        match name.strip_prefix(prefix).filter(|_| !prefix.is_empty()).and_then(|n| n.parse::<usize>().ok()) {
            Some(index) => {
                paragraphs.entry(pos.path).or_insert(index);
            }
            None => anchors.entry(pos.path).or_default().push(name),
        }
    }
    let mut out = Writer { doc: &doc, watermark, private_fonts: prepared.private_fonts, html: String::new(), svg: String::new(), faces: BTreeMap::new(), media: BTreeMap::new(), serial: 0, label: None, paragraphs, anchors };
    let pages = laid.pages.iter().map(|page| WordPage { w: page.w, h: page.h, html: out.page(page) }).collect();
    let (fonts, css) = out.css();
    Ok(WordLayout { fonts, css, pages, media: out.media })
}

struct Writer<'a> {
    doc: &'a Document,
    watermark: Option<(Watermark, watermark::Places)>,
    private_fonts: BTreeSet<String>,
    html: String,
    /// Dibujo vectorial pendiente: lo consecutivo comparte un único `<svg>`.
    svg: String,
    faces: BTreeMap<u32, FaceRef>,
    media: BTreeMap<String, String>,
    serial: usize,
    /// Número o viñeta que toca pintar: se ve, pero no es texto del párrafo.
    label: Option<String>,
    paragraphs: HashMap<Path, usize>,
    anchors: HashMap<Path, Vec<String>>,
}

/// Número corto para CSS y SVG.
fn n(v: f32) -> String {
    let v = if v.is_finite() { (f64::from(v) * 1000.0).round() / 1000.0 } else { 0.0 };
    format!("{v}")
}
/// Trazado con centésimas de punto: más precisión solo engorda la página.
fn outline(path: &BezPath) -> String {
    use kurbo::PathEl::{ClosePath, CurveTo, LineTo, MoveTo, QuadTo};
    let mut out = String::new();
    let mut add = |name: char, points: &[kurbo::Point]| {
        out.push(name);
        for p in points {
            let short = |v: f64| if v.is_finite() { (v * 100.0).round() / 100.0 } else { 0.0 };
            let _ = write!(out, "{} {} ", short(p.x), short(p.y));
        }
    };
    for el in path.elements() {
        match *el {
            MoveTo(a) => add('M', &[a]),
            LineTo(a) => add('L', &[a]),
            QuadTo(a, b) => add('Q', &[a, b]),
            CurveTo(a, b, c) => add('C', &[a, b, c]),
            ClosePath => add('Z', &[]),
        }
    }
    out
}
fn hex(c: Rgb) -> String {
    format!("#{:02x}{:02x}{:02x}", c.0, c.1, c.2)
}
fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || *c == '\t')
        .fold(String::with_capacity(text.len()), |mut s, c| {
            match c {
                '&' => s.push_str("&amp;"),
                '<' => s.push_str("&lt;"),
                '>' => s.push_str("&gt;"),
                '"' => s.push_str("&quot;"),
                _ => s.push(c),
            }
            s
        })
}
fn png_uri(r: &Rendered) -> Option<String> {
    let mut px = r.pixels.clone();
    // El lienzo viene con el alfa premultiplicado; PNG lo quiere sin multiplicar.
    for p in px.chunks_exact_mut(4) {
        let a = u32::from(p[3]);
        if a > 0 && a < 255 {
            for v in &mut p[..3] {
                *v = ((u32::from(*v) * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, r.width, r.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().ok()?.write_image_data(&px).ok()?;
    Some(data_uri("image/png", &bytes))
}
fn data_uri(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}
/// Formatos que el navegador pinta sin ayuda.
fn mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'B', b'M', ..] => Some("image/bmp"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}
fn has_text(items: &[Draw]) -> bool {
    items.iter().any(|d| match d {
        Draw::Glyphs { .. } | Draw::Image { .. } | Draw::Art { .. } => true,
        Draw::Figure { draws: items, .. } | Draw::Turned { items, .. } | Draw::Rotated { items, .. } | Draw::Clip { items, .. } => has_text(items),
        _ => false,
    })
}
/// Extremos del texto de una lista: dan su caja al párrafo.
fn bounds(items: &[Draw], b: &mut Option<[f32; 4]>) {
    for d in items {
        let r = match d {
            Draw::Glyphs { glyphs, size, .. } => {
                let (Some(first), Some(last)) = (glyphs.first(), glyphs.last()) else { continue };
                [first.1.min(last.1), first.2 - size, last.1.max(first.1) + size, first.2 + size * 0.3]
            }
            Draw::Image { rect, .. } => [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h],
            _ => continue,
        };
        *b = Some(match *b {
            Some(o) => [o[0].min(r[0]), o[1].min(r[1]), o[2].max(r[2]), o[3].max(r[3])],
            None => r,
        });
    }
}

impl Writer<'_> {
    fn css(&self) -> (String, String) {
        let bundled = wordcraft_fonts::bundled();
        let (mut fonts, mut css) = (String::new(), String::new());
        for (id, face) in &self.faces {
            let f = face.get();
            let mut names: Vec<String> = Vec::new();
            if let Some(font) = f.skrifa() {
                use skrifa::{string::StringId, MetadataProvider as _};
                for id in [StringId::FULL_NAME, StringId::POSTSCRIPT_NAME] {
                    names.extend(font.localized_strings(id).english_or_first().map(|s| s.to_string()));
                }
            }
            names.push(format!("{} {}", f.family, f.style));
            if f.weight == 400.0 && !f.italic {
                names.push(f.family.clone());
            }
            names.dedup();
            let mut src: Vec<String> = names.iter().map(|s| format!("local(\"{}\")", s.replace(['"', '\\', '<', '\n'], ""))).collect();
            if bundled.iter().any(|b| b.as_ptr() == f.data().as_ptr()) || [&f.family, &f.legacy_family].iter().any(|n| self.private_fonts.contains(&n.to_lowercase())) {
                src = vec![format!("url({})", data_uri("font/ttf", f.data()))];
            }
            let axes: Vec<String> = f.coords.iter().map(|(t, v)| format!("\"{}\" {v}", String::from_utf8_lossy(t))).collect();
            let _ = write!(fonts, "@font-face{{font-family:uvw{id};src:{};ascent-override:95%;descent-override:25%;line-gap-override:0%}}", src.join(","));
            let generic = if f.is_serif() { "serif" } else { "sans-serif" };
            let _ = write!(css, ".uvw-f{id}{{font-family:uvw{id},\"{}\",{generic}", f.legacy_family.replace(['"', '\\', '<'], ""));
            if !axes.is_empty() {
                let _ = write!(css, ";font-variation-settings:{}", axes.join(","));
            }
            css.push('}');
        }
        (fonts, css)
    }

    fn page(&mut self, page: &Page) -> String {
        self.html.clear();
        let s = &self.doc.settings;
        // Fondo de página: una sola imagen con la hoja sin contenido.
        if s.page_color.is_some() || s.page_picture.is_some() {
            let mut blank = page.clone();
            blank.items.clear();
            blank.header.clear();
            blank.footer.clear();
            let key = format!("fondo-{}x{}-{}", page.w, page.h, page.section);
            if !self.media.contains_key(&key) {
                if let Some(uri) = png_uri(&render_page(self.doc, &blank, 2.0, &RenderOptions::default())) {
                    self.media.insert(key.clone(), uri);
                }
            }
            self.image(&key, Rect::new(0.0, 0.0, page.w, page.h), (0.0, 0.0), 1.0, "");
        }
        if let Some((mark, places)) = self.watermark.take() {
            if places.contains(page.section, page.hf_slot) {
                if let Some((path, paint)) = watermark::outline(&mark, page) {
                    self.path(&path, Some(&paint), None, 0.0, &[], LineCap::Flat);
                    self.flush((0.0, 0.0));
                }
            }
            self.watermark = Some((mark, places));
        }
        let shown = ItemDisplay::new(self.doc, page);
        let options = DisplayOptions::default();
        for (kind, items) in [("header", &page.header), ("footer", &page.footer), ("article", &page.items)] {
            let _ = write!(self.html, "<{kind}>");
            for item in items {
                let draws = shown.draws(item, &options);
                match item {
                    Placed::Lines { story, path, para, l0, l1, .. } if has_text(&draws) => {
                        self.label = para.label.as_ref().filter(|_| *l0 == 0).map(|l| l.text.clone());
                        self.paragraph(page, *story, path, (*l0, *l1), &draws);
                        self.label = None;
                    }
                    _ => self.items(&draws, (0.0, 0.0)),
                }
            }
            self.flush((0.0, 0.0));
            let _ = write!(self.html, "</{kind}>");
        }
        std::mem::take(&mut self.html)
    }

    fn paragraph(&mut self, _page: &Page, story: StoryRef, path: &Path, lines: (usize, usize), draws: &[Draw]) {
        self.flush((0.0, 0.0));
        let mut b = None;
        bounds(draws, &mut b);
        let b = b.unwrap_or_default();
        let index = (story == StoryRef::Body).then(|| self.paragraphs.get(path)).flatten();
        let _ = write!(self.html, "<p data-l=\"{} {}\"", lines.0, lines.1);
        if let Some(i) = index {
            let _ = write!(self.html, " data-i=\"{i}\"");
        }
        let _ = write!(self.html, " style=\"left:{}pt;top:{}pt;width:{}pt;height:{}pt\">", n(b[0]), n(b[1]), n(b[2] - b[0]), n(b[3] - b[1]));
        if story == StoryRef::Body && lines.0 == 0 {
            for name in self.anchors.get(path).into_iter().flatten() {
                let _ = write!(self.html, "<i id=\"{}\"></i>", escape(name));
            }
        }
        let at = (b[0], b[1]);
        self.items(draws, at);
        self.flush(at);
        self.html.push_str("</p>");
    }

    /// Vuelca el dibujo pendiente. `at` es el punto de la página donde está el origen del contenedor.
    fn flush(&mut self, at: (f32, f32)) {
        if self.svg.is_empty() {
            return;
        }
        let svg = std::mem::take(&mut self.svg);
        let _ = write!(self.html, "<svg aria-hidden=\"true\" viewBox=\"0 0 9 9\" style=\"left:{}pt;top:{}pt\">{svg}</svg>", n(-at.0), n(-at.1));
    }

    fn items(&mut self, draws: &[Draw], at: (f32, f32)) {
        for d in draws {
            self.item(d, at);
        }
    }

    fn item(&mut self, d: &Draw, at: (f32, f32)) {
        match d {
            Draw::Figure { draws, .. } => self.items(draws, at),
            Draw::Glyphs { .. } => self.glyphs(d, at),
            Draw::Fill { rect: r, color, alpha, .. } => {
                let _ = write!(self.svg, "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\" fill-opacity=\"{}\" shape-rendering=\"crispEdges\"/>", n(r.x), n(r.y), n(r.w.max(0.0)), n(r.h.max(0.0)), hex(*color), n(*alpha));
            }
            Draw::Line { x0, y0, x1, y1, width, color, stroke, alpha, .. } => self.line([*x0, *y0, *x1, *y1], *width, *color, *stroke, *alpha),
            Draw::Path { segs, fill, stroke, stroke_width, dash, cap } => self.path(&seg_path(segs), fill.as_ref(), *stroke, *stroke_width, dash, *cap),
            Draw::Ink { pts, color, width, alpha } => {
                let points: Vec<String> = pts.iter().map(|p| format!("{},{}", n(p.0), n(p.1))).collect();
                let _ = write!(self.svg, "<polyline points=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\" stroke-opacity=\"{}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", points.join(" "), hex(*color), n(*width), n(*alpha));
            }
            Draw::Shape { rect: r, kind, fill, stroke, stroke_width, dash, cap, effects, corner } => {
                if !effects.sanitized().is_empty() {
                    self.raster(d, r.x - 24.0, r.y - 24.0, r.w + 48.0, r.h + 48.0, at);
                    return;
                }
                let outline = shape_path(*kind, kurbo::Rect::new(r.x.into(), r.y.into(), (r.x + r.w).into(), (r.y + r.h).into()), *corner);
                self.path(&outline, fill.as_ref().filter(|_| *kind != ShapeKind::Line), *stroke, *stroke_width, dash, *cap);
            }
            Draw::Art { path, .. } => {
                let b = path.bounding_box();
                self.raster(d, b.x0 as f32 - 8.0, b.y0 as f32 - 8.0, b.width() as f32 + 16.0, b.height() as f32 + 16.0, at);
            }
            Draw::Image { rect, media, crop, alpha, alt, fx, .. } => self.picture(d, *rect, media, *crop, *alpha, alt, fx.changes_pixels(), at),
            Draw::Turned { x, y, turn, items } => self.frame(Draw::turn_matrix(*turn, *x, *y), items, at),
            Draw::Rotated { cx, cy, spin, items } => self.frame(spin.matrix(*cx, *cy), items, at),
            Draw::Clip { rect: r, items } => {
                self.flush(at);
                let _ = write!(self.html, "<span class=\"uvw-clip\" style=\"left:{}pt;top:{}pt;width:{}pt;height:{}pt\">", n(r.x - at.0), n(r.y - at.1), n(r.w), n(r.h));
                self.items(items, (r.x, r.y));
                self.flush((r.x, r.y));
                self.html.push_str("</span>");
            }
            Draw::Mark { .. } | Draw::MarkText { .. } => {}
        }
    }

    fn frame(&mut self, m: [f32; 6], items: &[Draw], at: (f32, f32)) {
        self.flush(at);
        // `matrix()` traslada en píxeles CSS; el resto de la hoja está en puntos.
        let px = 96.0 / 72.0;
        let _ = write!(self.html, "<span class=\"uvw-g\" style=\"left:{}pt;top:{}pt;transform:matrix({},{},{},{},{},{})\">", n(-at.0), n(-at.1), n(m[0]), n(m[1]), n(m[2]), n(m[3]), n(m[4] * px), n(m[5] * px));
        self.items(items, (0.0, 0.0));
        self.flush((0.0, 0.0));
        self.html.push_str("</span>");
    }

    fn line(&mut self, [x0, y0, x1, y1]: [f32; 4], width: f32, color: Rgb, stroke: Stroke, alpha: f32) {
        let w = if width.is_finite() { width.clamp(0.1, 100.0) } else { 0.5 };
        let (dx, dy) = (x1 - x0, y1 - y0);
        let len = (dx * dx + dy * dy).sqrt().max(1e-3);
        let (nx, ny) = (-dy / len * w, dx / len * w);
        let look = |k: f32| format!("fill=\"none\" stroke=\"{}\" stroke-opacity=\"{}\" stroke-width=\"{}\"", hex(color), n(alpha), n(w * k));
        let mut segment = |k: f32, thick: f32, extra: &str| {
            let _ = write!(self.svg, "<path d=\"M{} {}L{} {}\" {}{extra}/>", n(x0 + nx * k), n(y0 + ny * k), n(x1 + nx * k), n(y1 + ny * k), look(thick));
        };
        match stroke {
            Stroke::Solid => segment(0.0, 1.0, ""),
            Stroke::Double => [-0.9, 0.9].into_iter().for_each(|k| segment(k, 0.6, "")),
            Stroke::Triple => [-1.8, 0.0, 1.8].into_iter().for_each(|k| segment(k, 0.6, "")),
            Stroke::Wave => {
                let amp = (w * 1.2).max(0.8);
                let (ux, uy) = (dx / len, dy / len);
                let mut d = format!("M{} {}", n(x0), n(y0));
                let (mut t, mut side) = (0.0f32, -1.0f32);
                while t < len && t < 20_000.0 {
                    let end = (t + amp * 2.0).min(len);
                    let mid = (t + end) / 2.0;
                    let _ = write!(d, "Q{} {} {} {}", n(x0 + ux * mid - uy * amp * side), n(y0 + uy * mid + ux * amp * side), n(x0 + ux * end), n(y0 + uy * end));
                    t = end;
                    side = -side;
                }
                let _ = write!(self.svg, "<path d=\"{d}\" {} stroke-linecap=\"round\"/>", look(0.8));
            }
            other => {
                let dashes: Vec<String> = other.dashes().unwrap_or(&[]).iter().map(|k| n(k * w)).collect();
                segment(0.0, 1.0, &format!(" stroke-dasharray=\"{}\"", dashes.join(" ")));
            }
        }
    }

    fn paint(&mut self, p: &Paint) -> String {
        let stops = |stops: &[(f32, Rgb, f32)]| stops.iter().map(|(o, c, a)| format!("<stop offset=\"{}\" stop-color=\"{}\" stop-opacity=\"{}\"/>", n(*o), hex(*c), n(*a))).collect::<String>();
        self.serial += 1;
        let id = format!("uvw-d{}", self.serial);
        match p {
            Paint::Solid(c, a) => return format!("fill=\"{}\" fill-opacity=\"{}\"", hex(*c), n(*a)),
            Paint::Linear { p0, p1, stops: s } => {
                let _ = write!(self.svg, "<linearGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">{}</linearGradient>", n(p0.0), n(p0.1), n(p1.0), n(p1.1), stops(s));
            }
            Paint::Radial { c, r, stops: s } => {
                let _ = write!(self.svg, "<radialGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" cx=\"{}\" cy=\"{}\" r=\"{}\">{}</radialGradient>", n(c.0), n(c.1), n(*r), stops(s));
            }
        }
        format!("fill=\"url(#{id})\"")
    }

    fn path(&mut self, path: &BezPath, fill: Option<&Paint>, stroke: Option<Rgb>, width: f32, dash: &[f32], cap: LineCap) {
        if fill.is_none() && stroke.is_none() {
            return;
        }
        let look = fill.map_or_else(|| "fill=\"none\"".to_string(), |p| self.paint(p));
        let _ = write!(self.svg, "<path d=\"{}\" {look}", outline(path));
        if let Some(c) = stroke {
            let w = if width.is_finite() && width > 0.0 { width.clamp(0.25, 200.0) } else { 0.75 };
            let cap = match cap {
                LineCap::Round => "round",
                LineCap::Square => "square",
                LineCap::Flat => "butt",
            };
            let _ = write!(self.svg, " stroke=\"{}\" stroke-width=\"{}\" stroke-linecap=\"{cap}\"", hex(c), n(w));
            if !dash.is_empty() {
                let _ = write!(self.svg, " stroke-dasharray=\"{}\"", dash.iter().map(|v| n(*v)).collect::<Vec<_>>().join(" "));
            }
        }
        self.svg.push_str("/>");
    }

    fn image(&mut self, key: &str, r: Rect, at: (f32, f32), alpha: f32, alt: &str) {
        let _ = write!(self.html, "<img data-m=\"{}\" alt=\"{}\" style=\"left:{}pt;top:{}pt;width:{}pt;height:{}pt", escape(key), escape(alt), n(r.x - at.0), n(r.y - at.1), n(r.w), n(r.h));
        if alpha < 0.999 {
            let _ = write!(self.html, ";opacity:{}", n(alpha));
        }
        self.html.push_str("\">");
    }

    #[allow(clippy::too_many_arguments)]
    fn picture(&mut self, d: &Draw, r: Rect, media: &str, crop: [f32; 4], alpha: f32, alt: &str, altered: bool, at: (f32, f32)) {
        let Some(bytes) = self.doc.media.get(media) else { return };
        let Some(kind) = mime(bytes).filter(|_| !altered) else {
            // Metarchivos, TIFF y fotos con brillo o contraste: las pinta WordCraft.
            self.raster(d, r.x, r.y, r.w, r.h, at);
            return;
        };
        if !self.media.contains_key(media) {
            self.media.insert(media.to_string(), data_uri(kind, bytes));
        }
        self.flush(at);
        let [cl, ct, vw, vh] = wordcraft_layout::crop_window(crop).map(|v| v as f32);
        if (cl, ct, vw, vh) == (0.0, 0.0, 1.0, 1.0) || vw <= 0.0 || vh <= 0.0 {
            self.image(media, r, at, alpha, alt);
            return;
        }
        let (fw, fh) = (r.w / vw, r.h / vh);
        let _ = write!(self.html, "<span class=\"uvw-clip\" style=\"left:{}pt;top:{}pt;width:{}pt;height:{}pt\">", n(r.x - at.0), n(r.y - at.1), n(r.w), n(r.h));
        self.image(media, Rect::new(-cl * fw, -ct * fh, fw, fh), (0.0, 0.0), alpha, alt);
        self.html.push_str("</span>");
    }

    /// Lo que HTML no sabe pintar igual se entrega como imagen a triple resolución.
    fn raster(&mut self, d: &Draw, x: f32, y: f32, w: f32, h: f32, at: (f32, f32)) {
        if !(w > 0.0 && h > 0.0 && w.is_finite() && h.is_finite()) {
            return;
        }
        self.flush(at);
        let area = Rect::new(x, y, w, h);
        let Some(uri) = png_uri(&render_items(self.doc, std::slice::from_ref(d), area, 3.0, &RenderOptions::default())) else { return };
        self.serial += 1;
        let key = format!("dibujo-{}", self.serial);
        self.media.insert(key.clone(), uri);
        self.image(&key, area, at, 1.0, "");
    }

    fn glyphs(&mut self, d: &Draw, at: (f32, f32)) {
        let Draw::Glyphs { face, size, glyphs, color, alpha, synth_bold, synth_italic, text, link, ranges, x_scale, .. } = d else { return };
        if glyphs.is_empty() || !size.is_finite() || *size <= 0.0 {
            return;
        }
        let f = face.get();
        self.faces.entry(f.id()).or_insert(*face);
        let symbol = ["Symbol", "Wingdings", "Webdings", "MT Extra", "Marlett"].iter().any(|s| f.family.starts_with(s));
        let advance = |gid: u32| (f.advance(gid) / f.upem) as f32 * size * x_scale;
        // Sin correspondencia ordenada con el texto (escritura de derecha a izquierda) va entero.
        let ordered = ranges.len() == glyphs.len() && ranges.windows(2).all(|w| w[0].end == w[1].start) && ranges.first().is_some_and(|r| r.start == 0);
        // Las ligaduras latinas («fi», «ti») las compone el navegador; lo demás sin letra propia se dibuja.
        let source = |k: usize| text.get(ranges[k].clone()).unwrap_or("");
        let joined = |k: usize| source(k).len() > 1 && source(k).bytes().all(|b| b.is_ascii_lowercase());
        let plain = |k: usize| {
            let mut chars = source(k).chars();
            matches!((chars.next(), chars.next()), (Some(c), None) if f.glyph_for(c) == glyphs[k].0 || c == '\u{a0}' || c == ' ')
        };
        let mut words = Vec::new();
        // Una tabulación no deja carácter: se reconoce por un hueco que no tiene el resto.
        let holes: Vec<f32> = glyphs.windows(2).map(|g| g[1].1 - g[0].1 - advance(g[0].0)).collect();
        let usual = {
            let mut sorted = holes.clone();
            sorted.sort_by(f32::total_cmp);
            sorted.get(sorted.len() / 2).copied().unwrap_or(0.0).max(0.0)
        };
        if ordered && !symbol {
            let mut start = 0;
            for i in 0..glyphs.len() {
                let space = |k: usize| text.get(ranges[k].clone()) == Some(" ");
                // Cada palabra lleva sus espacios detrás, así la selección y la copia son continuas.
                if i + 1 == glyphs.len() || (space(i) && !space(i + 1)) || holes[i] > usual * 2.0 + size * 0.4 || (glyphs[i + 1].2 - glyphs[i].2).abs() > 0.01 {
                    words.push(start..i + 1);
                    start = i + 1;
                }
            }
        } else {
            words.push(0..glyphs.len());
        }
        self.flush(at);
        let label = self.label.as_deref().is_some_and(|l| l.trim() == text.trim());
        if label {
            self.label = None;
        }
        for word in words {
            let g = &glyphs[word.clone()];
            let part = if ordered { &text[ranges[word.start].start..ranges[word.end - 1].end] } else { text.as_str() };
            let visible = g.len() - if ordered { word.clone().rev().take_while(|k| source(*k) == " ").count() } else { 0 };
            let natural: f32 = g.iter().take(visible.saturating_sub(1)).map(|g| advance(g.0)).sum();
            let spacing = if visible > 1 { (g[visible - 1].1 - g[0].1 - natural) / (visible - 1) as f32 } else { 0.0 };
            // Con separación entre letras el navegador deshace las ligaduras; el ajuste entre pares, que
            // solo mueve algunas, lo hace él igual.
            let ligature = ordered && word.clone().any(joined);
            let gaps = &holes[word.start..word.start + visible.saturating_sub(1)];
            let (low, high) = gaps.iter().fold((f32::MAX, f32::MIN), |(l, h), g| (l.min(*g), h.max(*g)));
            let even = low > 0.004 || (high < -0.004 && high - low < 0.01 && gaps.len() > 1);
            let outlined = symbol || !ordered || (ligature && even) || !word.clone().all(|k| plain(k) || joined(k));
            if outlined {
                let mut path = BezPath::new();
                let k = f64::from(*size) / f.upem;
                for (gid, x, y) in g {
                    let slant = if *synth_italic { -0.2126 } else { 0.0 };
                    path.extend(kurbo::Affine::new([k * f64::from(*x_scale), 0.0, k * slant, k, f64::from(*x), f64::from(*y)]) * FontDb::global().outline(f, *gid).as_ref());
                }
                let bold = if *synth_bold { Some(*color) } else { None };
                self.path(&path, Some(&Paint::Solid(*color, *alpha)), bold, size * 0.03, &[], LineCap::Flat);
                self.flush(at);
            }
            let href = link.as_ref().filter(|l| l.starts_with('#') || ["http://", "https://", "mailto:"].iter().any(|s| l.to_ascii_lowercase().starts_with(s)));
            let tag = if href.is_some() { "a" } else { "b" };
            let _ = write!(self.html, "<{tag} class=\"uvw-f{}\"", f.id());
            if label {
                self.html.push_str(" aria-hidden=\"true\"");
            }
            if let Some(h) = href {
                let _ = write!(self.html, " href=\"{}\"", escape(h));
            }
            let _ = write!(self.html, " style=\"left:{}pt;top:{}pt;font-size:{}pt;color:{}", n(g[0].1 - at.0), n(g[0].2 - size * 0.95 - at.1), n(*size), if outlined { "transparent".into() } else { hex(*color) });
            if *alpha < 0.999 {
                let _ = write!(self.html, ";opacity:{}", n(*alpha));
            }
            if spacing.abs() > 0.004 && !outlined && !ligature {
                let _ = write!(self.html, ";letter-spacing:{}pt", n(spacing / x_scale.max(0.01)));
            }
            if ligature && !outlined {
                self.html.push_str(";font-variant-ligatures:common-ligatures");
                if spacing.abs() > 0.004 {
                    self.html.push_str(";font-kerning:normal");
                }
            }
            if (x_scale - 1.0).abs() > 0.001 {
                let _ = write!(self.html, ";transform:scaleX({})", n(*x_scale));
            }
            if *synth_bold && !outlined {
                self.html.push_str(";font-weight:700");
            }
            if *synth_italic && !outlined {
                self.html.push_str(";font-style:italic");
            }
            let _ = write!(self.html, "\">{}</{tag}>", escape(part));
        }
    }
}
