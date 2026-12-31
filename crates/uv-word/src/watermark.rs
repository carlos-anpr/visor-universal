//! La marca de agua de Word: rótulo estirado hasta llenar su marco, solo en las hojas cuyo
//! encabezado la contiene.
use crate::prepare::{attribute, part, tags};
use kurbo::{Affine, BezPath, Shape as _};
use std::collections::{HashMap, HashSet};
use wordcraft_doc::Watermark;
use wordcraft_fonts::FontDb;
use wordcraft_layout::{display::Paint, HfSlot, Page};

/// Sección y encabezado (primera hoja, pares o normal) que llevan marca de agua.
pub struct Places(HashSet<(usize, &'static str)>);

fn slot(kind: HfSlot) -> &'static str {
    match kind {
        HfSlot::First => "first",
        HfSlot::Even => "even",
        _ => "default",
    }
}
impl Places {
    pub fn contains(&self, section: usize, kind: HfSlot) -> bool {
        self.0.contains(&(section, slot(kind)))
    }
}

pub fn places(bytes: &[u8]) -> Places {
    let mut found = HashSet::new();
    let (Some(body), Some(rels)) = (part(bytes, "word/document.xml"), part(bytes, "word/_rels/document.xml.rels")) else { return Places(found) };
    let marked: HashSet<String> = tags(&rels, "Relationship")
        .filter(|(_, tag)| attribute(tag, "Type").is_some_and(|t| t.ends_with("/header")))
        .filter_map(|(_, tag)| {
            let target = attribute(tag, "Target")?;
            let path = target.strip_prefix('/').map_or_else(|| format!("word/{target}"), str::to_string);
            part(bytes, &path).filter(|xml| xml.contains("<v:textpath"))?;
            Some(attribute(tag, "Id")?.to_string())
        })
        .collect();
    // Una sección sin encabezado propio usa el de la anterior.
    let mut current: HashMap<&'static str, String> = HashMap::new();
    let mut section = 0;
    for (at, tag) in tags(&body, "w:sectPr") {
        if tag.starts_with('/') || tag.ends_with('/') || body[..at].ends_with("<w:sectPrChange>") || inside_change(&body[..at]) {
            continue;
        }
        let props = body[at..].split("</w:sectPr>").next().unwrap_or_default();
        for (_, reference) in tags(props, "w:headerReference") {
            let kind = ["first", "even"].into_iter().find(|k| attribute(reference, "w:type") == Some(k)).unwrap_or("default");
            if let Some(id) = attribute(reference, "r:id") {
                current.insert(kind, id.to_string());
            }
        }
        found.extend(current.iter().filter(|(_, id)| marked.contains(*id)).map(|(kind, _)| (section, *kind)));
        section += 1;
    }
    Places(found)
}
/// Las propiedades anteriores de una sección revisada no abren otra.
fn inside_change(before: &str) -> bool {
    before.rfind("<w:sectPrChange").is_some_and(|open| !before[open..].contains("</w:sectPrChange>"))
}

/// Contorno del rótulo ya colocado: la tinta ocupa el marco entero, centrado entre los márgenes.
pub fn outline(mark: &Watermark, page: &Page) -> Option<(BezPath, Paint)> {
    let (face, _, glyphs) = wordcraft_layout::watermark_run(mark, usize::MAX)?;
    let mut path = BezPath::new();
    let mut x = 0.0;
    for glyph in &glyphs {
        path.extend(Affine::translate((x, 0.0)) * FontDb::global().outline(&face, glyph.gid).as_ref());
        x += f64::from(glyph.x_advance);
    }
    let ink = path.bounding_box();
    let [w, h] = mark.frame(page.w - page.markup.max(0.0), page.h).map(f64::from);
    if !(ink.width() > 0.0 && ink.height() > 0.0 && w > 0.0 && h > 0.0) {
        return None;
    }
    let body = page.body;
    let center = if body.w > 0.0 && body.h > 0.0 { (body.x + body.w / 2.0, body.y + body.h / 2.0) } else { (page.w / 2.0, page.h / 2.0) };
    let turn = if mark.diagonal { -std::f64::consts::FRAC_PI_4 } else { 0.0 };
    let place = Affine::translate((f64::from(center.0), f64::from(center.1)))
        * Affine::rotate(turn)
        * Affine::scale_non_uniform(w / ink.width(), h / ink.height())
        * Affine::translate((-ink.center().x, -ink.center().y));
    Some((place * path, Paint::Solid(mark.color, if mark.semitransparent { 0.5 } else { 1.0 })))
}
