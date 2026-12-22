use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use plugin_core::PluginRegistry;
use crate::share::ShareManager;

/// Sin respuesta de la UI a una petición de cierre durante este tiempo, el siguiente
/// intento cierra la ventana aunque la UI no conteste.
const CLOSE_ACK_TIMEOUT: Duration = Duration::from_secs(5);
/// Caídas del motor web que se recuperan solas dentro de `CRASH_WINDOW`.
const MAX_RECOVERIES: usize = 2;
const CRASH_WINDOW: Duration = Duration::from_secs(60);

/// Petición de cierre enviada a la UI y todavía sin acuse de recibo.
#[derive(Default)]
pub struct CloseGuard {
    pending_since: Option<Instant>,
}

impl CloseGuard {
    /// `true` si hay que esperar a la UI; `false` si no responde y se debe cerrar ya.
    pub fn wait_for_ui(&mut self, now: Instant) -> bool {
        let since = *self.pending_since.get_or_insert(now);
        now.duration_since(since) < CLOSE_ACK_TIMEOUT
    }

    pub fn acknowledge(&mut self) {
        self.pending_since = None;
    }
}

/// Evita recargar sin fin cuando el documento activo tumba el motor web cada vez.
#[derive(Default)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct CrashGuard {
    crashes: Vec<Instant>,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl CrashGuard {
    /// Registra una caída e indica si conviene recargar la UI.
    pub fn should_recover(&mut self, now: Instant) -> bool {
        self.crashes.retain(|at| now.duration_since(*at) < CRASH_WINDOW);
        self.crashes.push(now);
        self.crashes.len() <= MAX_RECOVERIES
    }
}

/// Estado compartido del host.
pub struct AppCtx {
    /// Serializa las operaciones de instalación/gestión de plugins.
    pub registry: Mutex<PluginRegistry>,
    pub plugins_dir: PathBuf,
    pub data_dir: PathBuf,
    /// Archivos pendientes de abrir al arrancar la UI. Se entregan una sola vez para
    /// que una recarga no reabra documentos ya cerrados.
    pub launch_args: Mutex<Vec<String>>,
    /// Serializa lectura/escritura de app-state.json.
    pub state_lock: Mutex<()>,
    /// La UI ya confirmó (o no necesita confirmar) el cierre de la ventana principal.
    pub allow_close: AtomicBool,
    /// La UI ha arrancado (llamó a `get_app_state`/`list_plugins`) y puede gestionar
    /// `visor://close-requested`; antes de eso el cierre nunca se bloquea.
    pub ui_ready: AtomicBool,
    pub close_guard: Mutex<CloseGuard>,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub crash_guard: Mutex<CrashGuard>,
    /// La UI se ha recargado tras una caída del motor web y aún no ha avisado al usuario.
    pub recovered: AtomicBool,
    /// Servidor LAN bajo demanda del plugin `visor-share`.
    pub share: ShareManager,
}

impl AppCtx {
    pub fn new(registry: PluginRegistry, launch_args: Vec<String>) -> Self {
        let data_dir = registry.data_dir().to_path_buf();
        let share = ShareManager::new(&data_dir);
        Self {
            plugins_dir: registry.plugins_dir(),
            data_dir,
            registry: Mutex::new(registry),
            launch_args: Mutex::new(launch_args),
            state_lock: Mutex::new(()),
            allow_close: AtomicBool::new(false),
            ui_ready: AtomicBool::new(false),
            close_guard: Mutex::default(),
            crash_guard: Mutex::default(),
            recovered: AtomicBool::new(false),
            share,
        }
    }

    pub fn app_state_path(&self) -> PathBuf {
        self.data_dir.join("app-state.json")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TabGroupState {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_group_color")]
    pub color: String,
    #[serde(default)]
    pub collapsed: bool,
}

fn default_group_color() -> String {
    "blue".into()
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
    #[serde(default, alias = "tabGroups")]
    pub tab_groups: Vec<TabGroupState>,
    #[serde(default, alias = "tabGroupMap")]
    pub tab_group_map: HashMap<String, String>,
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
            tab_groups: Vec::new(),
            tab_group_map: HashMap::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_waits_for_ui_until_timeout() {
        let start = Instant::now();
        let mut guard = CloseGuard::default();
        assert!(guard.wait_for_ui(start));
        assert!(guard.wait_for_ui(start + Duration::from_secs(1)));
        assert!(!guard.wait_for_ui(start + CLOSE_ACK_TIMEOUT));
    }

    #[test]
    fn close_acknowledged_by_ui_restarts_the_wait() {
        let start = Instant::now();
        let mut guard = CloseGuard::default();
        assert!(guard.wait_for_ui(start));
        guard.acknowledge();
        assert!(guard.wait_for_ui(start + CLOSE_ACK_TIMEOUT * 10));
    }

    #[test]
    fn repeated_crashes_stop_recovery_until_window_passes() {
        let start = Instant::now();
        let mut guard = CrashGuard::default();
        assert!(guard.should_recover(start));
        assert!(guard.should_recover(start + Duration::from_secs(1)));
        assert!(!guard.should_recover(start + Duration::from_secs(2)));
        assert!(guard.should_recover(start + CRASH_WINDOW * 2));
    }

    #[test]
    fn reads_state_saved_before_tab_groups() {
        let state: AppState = serde_json::from_str(
            r#"{"theme":"dark","recentFiles":["old.txt"],"last_tabs":["open.txt"]}"#,
        )
        .unwrap();

        assert_eq!(state.theme, "dark");
        assert_eq!(state.recent_files, ["old.txt"]);
        assert_eq!(state.last_tabs, ["open.txt"]);
        assert!(state.tab_groups.is_empty());
        assert!(state.tab_group_map.is_empty());
        assert_eq!(
            serde_json::from_str::<AppState>("{}").unwrap(),
            AppState::default()
        );
    }

    #[test]
    fn reads_group_aliases_and_defaults() {
        let state: AppState = serde_json::from_str(
            r#"{"tabGroups":[{"id":"group-1"}],"tabGroupMap":{"open.txt":"group-1"}}"#,
        )
        .unwrap();

        assert_eq!(
            state.tab_groups,
            [TabGroupState {
                id: "group-1".into(),
                title: String::new(),
                color: "blue".into(),
                collapsed: false,
            }]
        );
        assert_eq!(state.tab_group_map["open.txt"], "group-1");
    }

    #[test]
    fn round_trips_full_state_with_tab_groups() {
        let state = AppState {
            theme: "system".into(),
            recent_files: vec!["a.txt".into(), "b.txt".into()],
            last_tabs: vec!["b.txt".into(), "a.txt".into()],
            tab_groups: vec![TabGroupState {
                id: "group-7".into(),
                title: "Work".into(),
                color: "purple".into(),
                collapsed: true,
            }],
            tab_group_map: [("a.txt".into(), "group-7".into())].into(),
        };

        let json = serde_json::to_value(&state).unwrap();
        assert_eq!(json["tab_groups"][0]["id"], "group-7");
        assert_eq!(json["tab_group_map"]["a.txt"], "group-7");
        assert_eq!(serde_json::from_value::<AppState>(json).unwrap(), state);
    }
}
