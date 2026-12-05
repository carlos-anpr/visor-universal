use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use plugin_core::PluginRegistry;

/// Estado compartido del host.
pub struct AppCtx {
    /// Serializa las operaciones de instalación/gestión de plugins.
    pub registry: Mutex<PluginRegistry>,
    pub plugins_dir: PathBuf,
    pub data_dir: PathBuf,
    pub launch_args: Vec<String>,
    /// Serializa lectura/escritura de app-state.json.
    pub state_lock: Mutex<()>,
    /// La UI ya confirmó (o no necesita confirmar) el cierre de la ventana principal.
    pub allow_close: AtomicBool,
    /// La UI ha arrancado (llamó a `get_app_state`/`list_plugins`) y puede gestionar
    /// `visor://close-requested`; antes de eso el cierre nunca se bloquea.
    pub ui_ready: AtomicBool,
}

impl AppCtx {
    pub fn new(registry: PluginRegistry, launch_args: Vec<String>) -> Self {
        Self {
            plugins_dir: registry.plugins_dir(),
            data_dir: registry.data_dir().to_path_buf(),
            registry: Mutex::new(registry),
            launch_args,
            state_lock: Mutex::new(()),
            allow_close: AtomicBool::new(false),
            ui_ready: AtomicBool::new(false),
        }
    }

    pub fn app_state_path(&self) -> PathBuf {
        self.data_dir.join("app-state.json")
    }
}

/// Sesión persistida (`<data_dir>/app-state.json`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppState {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default, alias = "recentFiles")]
    pub recent_files: Vec<String>,
    #[serde(default, alias = "lastTabs")]
    pub last_tabs: Vec<String>,
}

fn default_theme() -> String {
    "light".into()
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            recent_files: Vec::new(),
            last_tabs: Vec::new(),
        }
    }
}
