//! Lo que Word hace y WordCraft todavía no: fuentes que Office guarda aparte, la sustituta de Word
//! para una fuente desconocida, el espaciado entre celdas y las tablas flotantes a todo el ancho.
use std::collections::BTreeSet;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use wordcraft_doc::para::{Anchor, FloatAlign};
use wordcraft_doc::{Align, Block, Blocks, Document, Table};
use wordcraft_fonts::FontDb;

const MAX_PART: u64 = 256 << 20;

pub struct Prepared {
    /// El documento con las fuentes ausentes y el inglés que se parte cambiados; `None` si no hizo falta tocarlo.
    pub bytes: Option<Vec<u8>>,
    /// Familias que el navegador no puede encontrar instaladas.
    pub private_fonts: BTreeSet<String>,
    /// Espaciado entre celdas (puntos) de cada tabla del cuerpo, en orden de aparición.
    spacing: Vec<f32>,
}

pub fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let at = tag.find(&format!("{name}=\""))? + name.len() + 2;
    tag[at..].split('"').next()
}
/// Etiquetas de apertura o cierre cuyo nombre es `name` exactamente.
pub fn tags<'a>(xml: &'a str, name: &'a str) -> impl Iterator<Item = (usize, &'a str)> {
    xml.match_indices('<').filter_map(move |(at, _)| {
        let rest = &xml[at + 1..];
        let body = rest.strip_prefix('/').unwrap_or(rest).strip_prefix(name)?;
        matches!(body.as_bytes().first(), Some(b' ' | b'>' | b'/' | b'\n' | b'\r' | b'\t')).then(|| (at, &rest[..rest.find('>').unwrap_or(rest.len())]))
    })
}

pub fn part(bytes: &[u8], name: &str) -> Option<String> {
    let mut text = String::new();
    zip::ZipArchive::new(Cursor::new(bytes)).ok()?.by_name(name).ok()?.take(MAX_PART).read_to_string(&mut text).ok()?;
    Some(text)
}

pub fn prepare(bytes: &[u8]) -> Prepared {
    let mut out = Prepared { bytes: None, private_fonts: BTreeSet::new(), spacing: Vec::new() };
    let read = |name: &str| part(bytes, name);
    if let Some(xml) = read("word/document.xml") {
        out.spacing = table_spacing(&xml);
    }
    let missing = read("word/fontTable.xml").map(|xml| missing_fonts(&xml, &mut out.private_fonts)).unwrap_or_default();
    let mut changes = Vec::new();
    for font in missing {
        changes.extend(["ascii", "hAnsi", "cs", "eastAsia"].map(|slot| (format!("w:{slot}=\"{font}\""), format!("w:{slot}=\"Cambria\""))));
    }
    if read("word/settings.xml").is_some_and(|xml| tags(&xml, "w:autoHyphenation").any(|(_, tag)| !matches!(attribute(tag, "w:val"), Some("0" | "false" | "off")))) {
        changes.push((" w:val=\"en-".into(), format!(" w:val=\"{}-", crate::hyphens::ENGLISH)));
    }
    if !changes.is_empty() {
        out.bytes = rewrite(bytes, &changes);
    }
    out
}

/// Fuentes sin instalar ni datos de familia: Word las compone en Cambria.
fn missing_fonts(xml: &str, private: &mut BTreeSet<String>) -> Vec<String> {
    let db = FontDb::global();
    if xml.contains("Cambria") {
        // Cambria Math comparte archivo con Cambria: pedida antes, dejaría a esta sin negrita ni cursiva.
        db.face("Cambria", "Regular");
    }
    let mut missing = Vec::new();
    for declaration in xml.split("<w:font ").skip(1) {
        let Some(name) = attribute(declaration, "w:name").filter(|n| !n.is_empty()) else { continue };
        if installed(name) {
            continue;
        }
        if office_font(name, db) {
            private.insert(name.to_lowercase());
            continue;
        }
        let family = declaration.find("<w:family ").and_then(|at| attribute(&declaration[at..], "w:val")).unwrap_or("auto");
        let known = declaration.contains("<w:panose1") || declaration.contains("<w:altName") || declaration.contains("<w:embed");
        if family == "auto" && !known && !wordcraft_fonts::word::has_named_substitutes(name) && installed("cambria") {
            missing.push(name.to_string());
        }
    }
    missing
}

fn plain(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}
/// ¿La conoce el sistema? Las fuentes que WordCraft trae dentro no cuentan: Word no las tiene.
fn installed(family: &str) -> bool {
    let db = FontDb::global();
    let face = db.face(family, "Regular");
    if !face.family.eq_ignore_ascii_case(family) && !face.legacy_family.eq_ignore_ascii_case(family) {
        return false;
    }
    if !wordcraft_fonts::bundled().iter().any(|b| b.as_ptr() == face.data().as_ptr()) {
        return true;
    }
    let wanted = plain(family);
    let folders = [std::env::var_os("WINDIR").map(|d| PathBuf::from(d).join("Fonts")), std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Microsoft/Windows/Fonts"))];
    folders.into_iter().flatten().filter_map(|d| std::fs::read_dir(d).ok()).flatten().flatten().any(|file| {
        let name = file.file_name().to_string_lossy().to_lowercase();
        let stem = name.split(['-', '_', '.', '[']).next().unwrap_or_default();
        [wanted.clone(), format!("{wanted}variable"), format!("{wanted}regular")].contains(&plain(stem))
    })
}
/// Fuente en la nube que Office ya descargó en este equipo.
fn office_font(family: &str, db: &FontDb) -> bool {
    let Some(root) = std::env::var_os("LOCALAPPDATA").map(|d| Path::new(&d).join("Microsoft/FontCache/4/CloudFonts")) else { return false };
    let Some(folder) = std::fs::read_dir(root).ok().and_then(|mut d| d.find_map(|f| f.ok().filter(|f| f.file_name().to_string_lossy().eq_ignore_ascii_case(family)))) else {
        return false;
    };
    let files = std::fs::read_dir(folder.path()).into_iter().flatten().flatten().filter_map(|f| std::fs::read(f.path()).ok());
    files.for_each(|font| {
        db.add_font(font);
    });
    let face = db.face(family, "Regular");
    face.family.eq_ignore_ascii_case(family) || face.legacy_family.eq_ignore_ascii_case(family)
}

fn rewrite(bytes: &[u8], changes: &[(String, String)]) -> Option<Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for index in 0..zip.len() {
        let file = zip.by_index_raw(index).ok()?;
        let name = file.name().ok()?.into_owned();
        if !(name.starts_with("word/") && name.ends_with(".xml") && !name.contains("fontTable")) {
            out.raw_copy_file(file).ok()?;
            continue;
        }
        drop(file);
        let mut text = String::new();
        zip.by_index(index).ok()?.take(MAX_PART).read_to_string(&mut text).ok()?;
        for (from, to) in changes {
            text = text.replace(from, to);
        }
        out.start_file(name, options).ok()?;
        out.write_all(text.as_bytes()).ok()?;
    }
    Some(out.finish().ok()?.into_inner())
}

fn table_spacing(xml: &str) -> Vec<f32> {
    let mut found = Vec::new();
    for (at, tag) in tags(xml, "w:tbl") {
        if tag.starts_with('/') {
            continue;
        }
        let props = xml[at..].split("</w:tblPr>").next().unwrap_or_default();
        let value = tags(props, "w:tblCellSpacing").next().filter(|(_, t)| attribute(t, "w:type") != Some("pct"));
        found.push(value.and_then(|(_, t)| attribute(t, "w:w")?.parse::<f32>().ok()).unwrap_or(0.0).clamp(0.0, 1584.0) / 20.0);
    }
    found
}

/// Ajustes sobre el documento ya leído.
pub fn adjust(doc: &mut Document, prepared: &Prepared) {
    if prepared.spacing.iter().any(|s| *s > 0.0) && count(&doc.body) == prepared.spacing.len() {
        let mut spacing = prepared.spacing.iter().copied();
        space_cells(&mut doc.body, &mut spacing);
    }
    anchor_wide_tables(doc);
}

fn count(blocks: &Blocks) -> usize {
    blocks.iter().map(|b| match &**b {
        Block::Table(t) => 1 + t.rows.iter().flat_map(|r| &r.cells).map(|c| count(&c.blocks)).sum::<usize>(),
        Block::Para(_) => 0,
    }).sum()
}

/// El hueco entre celdas pasa a los márgenes: una vez hacia cada vecina y dos hacia el borde de la tabla.
fn space_cells(blocks: &mut Blocks, spacing: &mut impl Iterator<Item = f32>) {
    for block in blocks.iter_mut() {
        if !matches!(&**block, Block::Table(_)) {
            continue;
        }
        let Block::Table(table) = Arc::make_mut(block) else { continue };
        let gap = spacing.next().unwrap_or(0.0);
        let defaults = table.props.cell_margins.unwrap_or([0.0, 5.4, 0.0, 5.4]);
        let rows = table.rows.len();
        for (r, row) in table.rows.iter_mut().enumerate() {
            let cells = row.cells.len();
            for (c, cell) in row.cells.iter_mut().enumerate() {
                if gap > 0.0 {
                    let edge = |outer: bool| if outer { gap * 2.0 } else { gap };
                    let [top, left, bottom, right] = cell.props.resolved_margins(defaults);
                    cell.props.margins = Some([top + edge(r == 0), left + edge(c == 0), bottom + edge(r + 1 == rows), right + edge(c + 1 == cells)]);
                }
                space_cells(&mut cell.blocks, spacing);
            }
        }
    }
}

/// Una tabla flotante que no deja sitio para texto a los lados se comporta como una normal, y como
/// tal Word la reparte entre páginas.
fn anchor_wide_tables(doc: &mut Document) {
    for index in 0..doc.body.len() {
        let Block::Table(table) = &*doc.body[index] else { continue };
        let Some(float) = table.props.float else { continue };
        let section = doc.sections()[doc.section_index_of(index)].1;
        let room = section.page_w - section.margin_left - section.margin_right - width(table);
        if float.v_rel != Anchor::Paragraph || float.v_align.is_some() || float.y < 0.0 || room >= 72.0 || table.rows.len() < 2 {
            continue;
        }
        let empty = matches!(doc.body.get(index + 1).map(|b| &**b), Some(Block::Para(p)) if p.text.is_empty());
        let Block::Table(table) = Arc::make_mut(&mut doc.body[index]) else { continue };
        table.props.float = None;
        table.props.align = Some(match float.h_align {
            Some(FloatAlign::Center) => Align::Center,
            Some(FloatAlign::End | FloatAlign::Outside) => Align::Right,
            _ => Align::Left,
        });
        if float.h_align.is_none() {
            table.props.indent = Some(float.x);
        }
        // La primera línea del párrafo de anclaje queda encima si cabe en el desplazamiento.
        const LINE: f32 = 14.0;
        let above = empty && float.y >= LINE;
        table.props.space_before = Some(if above { float.y - LINE } else { float.y });
        if above {
            doc.body.swap(index, index + 1);
        }
    }
}
fn width(table: &Table) -> f32 {
    table.grid.iter().sum::<f32>().max(table.props.width.unwrap_or(0.0))
}
