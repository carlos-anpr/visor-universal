use std::path::PathBuf;

/// Errores del motor de plugins. Los mensajes están en español porque se
/// muestran tal cual en la interfaz.
#[derive(Debug, thiserror::Error)]
pub enum PluginError {
    #[error("Manifiesto inválido: {0}")]
    InvalidManifest(String),
    #[error("Identificador de plugin inválido: «{0}»")]
    InvalidId(String),
    #[error("Ruta insegura en el paquete: «{0}»")]
    UnsafePath(String),
    #[error("Paquete de plugin inválido: {0}")]
    InvalidPackage(String),
    #[error("El plugin «{0}» no está instalado")]
    NotInstalled(String),
    #[error("Error del backend del plugin: {0}")]
    Backend(String),
    #[error("Error de E/S en «{path}»: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("Error de JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Error leyendo ZIP: {0}")]
    Zip(#[from] zip::result::ZipError),
}

pub type Result<T> = std::result::Result<T, PluginError>;

pub(crate) trait IoContext<T> {
    fn ctx(self, path: impl Into<PathBuf>) -> Result<T>;
}

impl<T> IoContext<T> for std::io::Result<T> {
    fn ctx(self, path: impl Into<PathBuf>) -> Result<T> {
        self.map_err(|source| PluginError::Io {
            path: path.into(),
            source,
        })
    }
}
