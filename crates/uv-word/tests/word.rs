use std::io::{Cursor, Write};

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

fn docx(body: &str) -> Vec<u8> {
    package(body, &[])
}
fn package(body: &str, extra: &[(&str, String)]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default();
    let page = r#"<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>"#;
    for (name, text) in [
        ("[Content_Types].xml", r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#.to_string()),
        ("_rels/.rels", r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_string()),
        ("word/document.xml", format!(r#"<w:document xmlns:w="{W}"><w:body>{body}{page}</w:body></w:document>"#)),
    ]
    .into_iter()
    .chain(extra.iter().map(|(name, text)| (*name, text.clone())))
    {
        zip.start_file(name, options).unwrap();
        zip.write_all(text.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}
fn paragraph(text: &str) -> String {
    format!("<w:p><w:r><w:t>{text}</w:t></w:r></w:p>")
}
fn table(props: &str, rows: usize) -> String {
    let row = format!(r#"<w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>{}</w:tc></w:tr>"#, paragraph("Celda"));
    format!(r#"<w:tbl><w:tblPr>{props}<w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid>{}</w:tbl>{}"#, row.repeat(rows), paragraph(""))
}
/// Posición izquierda del primer párrafo con texto.
fn left(html: &str) -> f32 {
    let at = html.find("left:").expect("un párrafo colocado") + 5;
    html[at..].split("pt").next().unwrap().parse().unwrap()
}

#[test]
fn texto_y_marcadores() {
    let body = r#"<w:p><w:bookmarkStart w:id="1" w:name="uv-7"/><w:bookmarkEnd w:id="1"/><w:r><w:t>Hola &amp; adiós</w:t></w:r></w:p>"#;
    let out = uv_word::layout(&docx(body), "uv-").unwrap();
    assert_eq!(out.pages.len(), 1);
    assert!((out.pages[0].w - 595.3).abs() < 0.1);
    assert!(out.pages[0].html.contains("data-i=\"7\""), "{}", out.pages[0].html);
    assert!(out.pages[0].html.contains("&amp;"));
}

#[test]
fn espaciado_entre_celdas() {
    let plain = uv_word::layout(&docx(&table("", 2)), "").unwrap();
    let spaced = uv_word::layout(&docx(&table(r#"<w:tblCellSpacing w:w="75" w:type="dxa"/>"#, 2)), "").unwrap();
    let moved = left(&spaced.pages[0].html) - left(&plain.pages[0].html);
    assert!((moved - 7.5).abs() < 0.1, "{moved}");
}

#[test]
fn tabla_flotante_ancha_se_reparte_entre_paginas() {
    let float = r#"<w:tblpPr w:vertAnchor="text" w:horzAnchor="margin" w:tblpXSpec="center" w:tblpY="533"/>"#;
    let out = uv_word::layout(&docx(&table(float, 90)), "").unwrap();
    assert!(out.pages.len() >= 2);
    let cells: Vec<usize> = out.pages.iter().map(|p| p.html.matches("Celda").count()).collect();
    assert_eq!(cells.iter().sum::<usize>(), 90, "{cells:?}");
    assert!(cells[0] > 10, "{cells:?}");
}

#[test]
fn un_archivo_que_no_es_docx_da_error() {
    assert!(uv_word::layout_json(b"no es un zip".to_vec(), String::new()).is_err());
}

/// Texto visible, sin etiquetas.
fn plain(html: &str) -> String {
    html.split('<').filter_map(|s| s.split_once('>')).map(|(_, text)| text).collect()
}

#[test]
fn las_tabulaciones_no_separan_las_letras() {
    let body = r#"<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr><w:r><w:t>Informe</w:t></w:r><w:r><w:tab/><w:t>Seccion</w:t></w:r></w:p>"#;
    let html = uv_word::layout(&docx(body), "").unwrap().pages.remove(0).html;
    assert!(html.contains(">Informe</b>") && html.contains(">Seccion</b>"), "{html}");
}

#[test]
fn parte_palabras_segun_el_idioma() {
    let text = "Conviene subrayar que las cifras sirven unicamente para comprobar la maquetacion, la justificacion y la particion automatica de palabras largas. ".repeat(6);
    let body = |lang: &str| format!(r#"<w:p><w:pPr><w:ind w:right="6500"/><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:lang w:val="{lang}"/></w:rPr><w:t>{text}</w:t></w:r></w:p>"#);
    let settings = [
        ("word/settings.xml", format!(r#"<w:settings xmlns:w="{W}"><w:autoHyphenation/><w:hyphenationZone w:val="0"/></w:settings>"#)),
        ("word/_rels/document.xml.rels", r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>"#.to_string()),
    ];
    for lang in ["es-ES", "en-US"] {
        let split = uv_word::layout(&package(&body(lang), &settings), "").unwrap();
        assert!(plain(&split.pages[0].html).contains('-'), "{lang}: {}", plain(&split.pages[0].html));
    }
    let whole = uv_word::layout(&docx(&body("es-ES")), "").unwrap();
    assert!(!plain(&whole.pages[0].html).contains('-'));
}

#[test]
fn la_marca_de_agua_solo_en_su_seccion() {
    let header = |text: &str| format!(r#"<w:hdr xmlns:w="{W}" xmlns:v="urn:schemas-microsoft-com:vml"><w:p><w:r>{text}</w:r></w:p></w:hdr>"#);
    let mark = r##"<w:pict><v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136" style="position:absolute;width:400pt;height:150pt;rotation:315;mso-position-horizontal:center;mso-position-vertical:center" fillcolor="silver"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Calibri&quot;" string="BORRADOR"/></v:shape></w:pict>"##;
    let link = |id: &str, name: &str| format!(r#"<Relationship Id="{id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="{name}"/>"#);
    let section = |id: &str| format!(r#"<w:p><w:pPr><w:sectPr><w:headerReference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" w:type="default" r:id="{id}"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:pPr></w:p>"#);
    let body = format!("{}{}{}{}{}", paragraph("Uno"), section("h1"), paragraph("Dos"), section("h2"), paragraph("Tres"));
    let out = uv_word::layout(&package(&body, &[
        ("word/header1.xml", header("<w:t>Limpio</w:t>")),
        ("word/header2.xml", header(mark)),
        ("word/_rels/document.xml.rels", format!(r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{}{}</Relationships>"#, link("h1", "header1.xml"), link("h2", "header2.xml"))),
    ]), "").unwrap();
    // La tercera sección hereda el encabezado de la segunda.
    let marked: Vec<bool> = out.pages.iter().map(|p| p.html.contains("fill=\"#c0c0c0\"")).collect();
    assert_eq!(marked, [false, true, true]);
}

#[test]
fn las_ligaduras_siguen_siendo_texto() {
    let run = |props: &str| format!(r#"<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>{props}</w:rPr><w:t>Castilla Óptica oficina</w:t></w:r></w:p>"#);
    let html = uv_word::layout(&docx(&run("")), "").unwrap().pages.remove(0).html;
    assert!(!html.contains("color:transparent"), "{html}");
    // Con espaciado entre letras el navegador las desharía: se dibujan.
    let spaced = uv_word::layout(&docx(&run(r#"<w:spacing w:val="40"/>"#)), "").unwrap().pages.remove(0).html;
    assert!(!spaced.contains("common-ligatures"), "{spaced}");
}
