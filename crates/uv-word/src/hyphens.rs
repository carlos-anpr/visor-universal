//! Partición de palabras: patrones TeX de hyph-utf8 (cada archivo conserva su autoría y licencia:
//! MIT, BSD de 3 cláusulas o dominio público). WordCraft los lee como paquetes de idioma en disco.
use std::path::{Path, PathBuf};
use std::sync::Once;

macro_rules! patterns {
    ($($locale:literal, $name:literal, $licence:literal;)*) => {
        [$(($locale, $name, $licence, include_str!(concat!("../patrones/hyph-", $locale, ".tex")))),*]
    };
}
const LANGUAGES: [(&str, &str, &str, &str); 11] = patterns! {
    "es", "Español", "MIT";
    "gl", "Galego", "Unlicense";
    "pt", "Português", "BSD-3-Clause";
    "fr", "Français", "MIT";
    "it", "Italiano", "MIT";
    "de", "Deutsch", "MIT";
    "nl", "Nederlands", "MIT";
    "da", "Dansk", "MIT";
    "pl", "Polski", "MIT";
    "en-us", "English (US)", "LicenseRef-hyph-en-us";
    "en-gb", "English (UK)", "MIT";
};

/// Para el inglés WordCraft solo mira sus propios datos, que no publica: se le presenta con un código
/// de uso privado y así toma los patrones de aquí.
pub const ENGLISH: &str = "qen";

fn folder(locale: &str) -> String {
    match locale {
        "en-us" => ENGLISH.to_string(),
        _ => locale.replace("en-", &format!("{ENGLISH}-")),
    }
}

/// Deja los patrones donde el motor los busca. Si el disco no lo permite, no se parten palabras.
pub fn install() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let root = std::env::temp_dir().join("visor-universal").join(concat!("idiomas-", env!("CARGO_PKG_VERSION")));
        if LANGUAGES.iter().all(|(locale, name, licence, text)| pack(&root, &folder(locale), name, licence, &adapted(locale, text)).is_some()) {
            craft_proof::packs::set_packs_dir(Some(root));
        }
    });
}

/// En español Word nunca deja menos de tres letras al empezar la línea: «de-manda», no «deman-da».
fn adapted(locale: &str, text: &str) -> String {
    if locale != "es" {
        return text.to_string();
    }
    const LETTERS: &str = "abcdefghijklmnñopqrstuvwxyzáéíóúü";
    let keep: String = LETTERS.chars().flat_map(|a| LETTERS.chars().map(move |b| format!("8{a}{b}.\n"))).collect();
    text.replacen("\\patterns{", &format!("\\patterns{{\n{keep}"), 1)
}

fn pack(root: &Path, locale: &str, name: &str, licence: &str, text: &str) -> Option<()> {
    let folder = root.join(locale);
    std::fs::create_dir_all(&folder).ok()?;
    put(folder.join("hyphenation.pat"), text)?;
    put(folder.join("pack.toml"), &format!("locale = \"{locale}\"\nname = \"{name}\"\nlicence = \"{licence}\"\n"))
}

/// Escribe el archivo entero o nada: otra ventana puede estar leyéndolo.
fn put(path: PathBuf, text: &str) -> Option<()> {
    if std::fs::read(&path).is_ok_and(|now| now == text.as_bytes()) {
        return Some(());
    }
    let draft = path.with_extension(format!("{}.tmp", std::process::id()));
    std::fs::write(&draft, text).ok()?;
    std::fs::rename(&draft, &path).ok()
}

#[cfg(test)]
mod tests {
    use craft_proof::{hyphen::{hyphen_points_in, Limits}, lang::ProofLang};

    fn split(word: &str, tag: &str) -> String {
        let points = hyphen_points_in(word, &Limits::default(), ProofLang::from_tag(Some(tag)));
        word.chars().enumerate().flat_map(|(i, c)| points.contains(&i).then_some('-').into_iter().chain([c])).collect()
    }

    #[test]
    fn silabas() {
        super::install();
        // Dos letras pueden quedar antes del guion, pero no después.
        assert_eq!(split("demanda", "es-ES"), "de-manda");
        assert_eq!(split("anterior", "es-ES"), "an-te-rior");
        assert_eq!(split("maquetación", "es-ES"), "ma-que-ta-ción");
        for (word, tag) in [("développement", "fr-FR"), ("Donaudampfschiff", "de-DE"), ("hyphenation", "qen-US"), ("hyphenation", "qen-GB"), ("desenvolvimento", "pt-BR")] {
            assert!(split(word, tag).contains('-'), "{word}");
        }
    }
}
