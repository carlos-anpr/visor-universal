//! Motor de plugins de Visor Universal: manifiestos, registro, instalador
//! `.uvplugin` (ZIP) con protección anti Zip-Slip y backend JSON-RPC opcional.

pub mod backend_host;
pub mod error;
pub mod manifest;
pub mod registry;
pub mod text_sniff;

pub use error::{PluginError, Result};
pub use manifest::{
    normalize_extension, normalize_relative_path, validate_plugin_id, BackendSpec, PluginManifest,
    API_VERSION, MANIFEST_FILE,
};
pub use registry::{default_data_dir, InstalledPluginInfo, PluginRegistry};

#[cfg(test)]
mod tests;
