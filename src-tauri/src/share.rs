//! Servidor LAN bajo demanda (HTTP/1.1 + SSE) para el plugin `visor-share`.
//!
//! - Permanece apagado (0 puertos abiertos) hasta que el usuario abre «Dispositivos»
//!   o pulsa «Enviar a…» / «Compartir por QR rápido».
//! - Arranca en < 5 ms en el puerto preferido 47821 (con fallback automático).
//! - Se apaga automáticamente tras 5 minutos de inactividad sin clientes conectados,
//!   o al instante si se detiene manualmente o se desactiva el plugin `visor-share`.

use serde::{Deserialize, Serialize};
use std::collections::hash_map::RandomState;
use std::collections::{HashMap, VecDeque};
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::fsio;

const DEFAULT_PORT: u16 = 47821;
const IDLE_TIMEOUT_MS: u64 = 5 * 60 * 1000;
const PAIR_TOKEN_TTL_MS: u64 = 5 * 60 * 1000;
const TRANSFER_TTL_MS: u64 = 15 * 60 * 1000;
const QUICK_QR_TTL_MS: u64 = 10 * 60 * 1000;
const MAX_UPLOAD_BYTES: u64 = 250 * 1024 * 1024;
const MAX_NOTE_BYTES: usize = 64 * 1024;
const MAX_NOTES: usize = 30;
const NOTE_TTL_MS: u64 = 24 * 60 * 60 * 1000;

static TOKEN_COUNTER: AtomicU64 = AtomicU64::new(1);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn generate_token(chunks: usize) -> String {
    let mut out = String::with_capacity(chunks * 16);
    for i in 0..chunks {
        let s = RandomState::new();
        let mut h = s.build_hasher();
        h.write_u64(now_ms());
        h.write_u64(TOKEN_COUNTER.fetch_add(1, Ordering::Relaxed));
        h.write_usize(i);
        let v = h.finish();
        out.push_str(&format!("{v:016x}"));
    }
    out
}

pub fn detect_lan_ip() -> String {
    for probe in ["8.8.8.8:80", "1.1.1.1:80", "192.168.1.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(local) = sock.local_addr() {
                    if let IpAddr::V4(v4) = local.ip() {
                        if !v4.is_loopback() && v4 != Ipv4Addr::UNSPECIFIED {
                            return v4.to_string();
                        }
                    }
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredDevice {
    id: String,
    name: String,
    token: String,
    created_at_ms: u64,
    last_seen_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicDevice {
    pub id: String,
    pub name: String,
    pub online: bool,
    pub created_at_ms: u64,
    pub last_seen_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareStatus {
    pub running: bool,
    pub lan_ip: String,
    pub port: u16,
    pub base_url: Option<String>,
    pub pair_url: Option<String>,
    pub pair_expires_at_ms: Option<u64>,
    pub devices: Vec<PublicDevice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareSendResult {
    pub transfer_id: String,
    pub device_id: String,
    pub device_name: String,
    pub online: bool,
    pub base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickQrResult {
    pub url: String,
    pub file_name: String,
    pub file_size: u64,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SharedNote {
    pub id: String,
    pub text: String,
    pub from_device: String,
    pub device_id: Option<String>,
    pub direction: String,
    pub created_at_ms: u64,
}

impl SharedNote {
    fn is_relevant_to(&self, device_id: &str) -> bool {
        self.device_id.as_deref() == Some(device_id)
            || (self.device_id.is_none() && self.direction == "pc-to-device")
    }

    fn sse_frame(&self) -> String {
        format!("event: note\ndata: {}\n\n", serde_json::json!(self))
    }
}

fn validate_note_text(text: &str) -> Result<(), &'static str> {
    if text.len() > MAX_NOTE_BYTES {
        return Err("El texto supera el límite de 64 KB.");
    }
    if text.trim().is_empty() {
        return Err("El texto no puede estar vacío.");
    }
    Ok(())
}

#[derive(Debug, Clone)]
struct PairSession {
    token: String,
    expires_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingTransfer {
    id: String,
    device_id: String,
    #[serde(skip_serializing)]
    file_path: PathBuf,
    file_name: String,
    file_size: u64,
    created_at_ms: u64,
    expires_at_ms: u64,
}

#[derive(Debug, Clone)]
struct QuickShareItem {
    file_path: PathBuf,
    file_name: String,
    expires_at_ms: u64,
}

struct SseClient {
    id: u64,
    device_id: String,
    tx: mpsc::Sender<String>,
}

struct ShareInner {
    devices_path: PathBuf,
    received_dir: PathBuf,
    devices: Vec<StoredDevice>,
    pair_session: Option<PairSession>,
    transfers: HashMap<String, PendingTransfer>,
    quick_shares: HashMap<String, QuickShareItem>,
    notes: VecDeque<SharedNote>,
    clients: Vec<SseClient>,
    next_client_id: u64,
    running: bool,
    port: u16,
    lan_ip: String,
    stop_flag: Option<Arc<AtomicBool>>,
    on_change: Option<Arc<dyn Fn() + Send + Sync>>,
    on_file_received: Option<Arc<dyn Fn(PathBuf, String) + Send + Sync>>,
    on_note_received: Option<Arc<dyn Fn(SharedNote) + Send + Sync>>,
}

impl ShareInner {
    fn save_devices(&mut self, devices: Vec<StoredDevice>) -> Result<(), String> {
        if let Some(parent) = self.devices_path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(&devices).map_err(|error| error.to_string())?;
        fsio::write_private_atomic(&self.devices_path, &bytes).map_err(|error| error.to_string())?;
        self.devices = devices;
        Ok(())
    }

    fn prune_expired(&mut self) {
        let now = now_ms();
        if let Some(p) = &self.pair_session {
            if p.expires_at_ms <= now {
                self.pair_session = None;
            }
        }
        self.transfers.retain(|_, t| t.expires_at_ms > now);
        self.quick_shares.retain(|_, q| q.expires_at_ms > now);
        self.notes
            .retain(|note| now.saturating_sub(note.created_at_ms) <= NOTE_TTL_MS);
    }

    fn store_note(&mut self, note: SharedNote) {
        self.prune_expired();
        if self.notes.len() == MAX_NOTES {
            self.notes.pop_front();
        }
        self.notes.push_back(note);
    }

    fn public_devices(&self) -> Vec<PublicDevice> {
        self.devices
            .iter()
            .map(|d| PublicDevice {
                id: d.id.clone(),
                name: d.name.clone(),
                online: self.clients.iter().any(|c| c.device_id == d.id),
                created_at_ms: d.created_at_ms,
                last_seen_ms: d.last_seen_ms,
            })
            .collect()
    }

    fn status(&mut self) -> ShareStatus {
        self.prune_expired();
        let base_url = if self.running && self.port > 0 {
            Some(format!("http://{}:{}", self.lan_ip, self.port))
        } else {
            None
        };
        let (pair_url, pair_expires_at_ms) = match (&base_url, &self.pair_session) {
            (Some(base), Some(pair)) => (
                Some(format!("{base}/?pair={}", pair.token)),
                Some(pair.expires_at_ms),
            ),
            _ => (None, None),
        };
        ShareStatus {
            running: self.running,
            lan_ip: self.lan_ip.clone(),
            port: self.port,
            base_url,
            pair_url,
            pair_expires_at_ms,
            devices: self.public_devices(),
        }
    }

    fn notify_ui(&self) {
        if let Some(cb) = &self.on_change {
            cb();
        }
    }
}

/// Gestor thread-safe de emparejamiento y compartición LAN.
pub struct ShareManager {
    inner: Arc<Mutex<ShareInner>>,
    last_activity_ms: Arc<AtomicU64>,
}

impl ShareManager {
    pub fn new(data_dir: &Path) -> Self {
        let devices_path = data_dir.join("share-devices.json");
        let received_dir = default_received_dir(data_dir);
        let devices = match load_devices(&devices_path) {
            Ok(devices) => devices,
            Err(error) => {
                eprintln!("[visor] no se pudieron leer los dispositivos emparejados: {error}");
                Vec::new()
            }
        };

        Self {
            inner: Arc::new(Mutex::new(ShareInner {
                devices_path,
                received_dir,
                devices,
                pair_session: None,
                transfers: HashMap::new(),
                quick_shares: HashMap::new(),
                notes: VecDeque::new(),
                clients: Vec::new(),
                next_client_id: 1,
                running: false,
                port: 0,
                lan_ip: detect_lan_ip(),
                stop_flag: None,
                on_change: None,
                on_file_received: None,
                on_note_received: None,
            })),
            last_activity_ms: Arc::new(AtomicU64::new(now_ms())),
        }
    }

    pub fn set_on_change(&self, cb: Arc<dyn Fn() + Send + Sync>) {
        if let Ok(mut g) = self.inner.lock() {
            g.on_change = Some(cb);
        }
    }

    pub fn set_on_file_received(&self, cb: Arc<dyn Fn(PathBuf, String) + Send + Sync>) {
        if let Ok(mut g) = self.inner.lock() {
            g.on_file_received = Some(cb);
        }
    }

    pub fn set_on_note_received(&self, cb: Arc<dyn Fn(SharedNote) + Send + Sync>) {
        if let Ok(mut g) = self.inner.lock() {
            g.on_note_received = Some(cb);
        }
    }

    fn touch(&self) {
        self.last_activity_ms.store(now_ms(), Ordering::Relaxed);
    }

    /// Estado actual (NO arranca el servidor si estaba apagado).
    pub fn get_status(&self) -> Result<ShareStatus, String> {
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        Ok(g.status())
    }

    /// Arranca el servidor LAN bajo demanda en < 5 ms si no estaba activo.
    pub fn ensure_running(&self) -> Result<(String, u16), String> {
        self.touch();
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        if g.running && g.port > 0 {
            return Ok((g.lan_ip.clone(), g.port));
        }

        let listener = TcpListener::bind(("0.0.0.0", DEFAULT_PORT))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .map_err(|e| format!("No se pudo abrir el servidor local: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("No se pudo leer el puerto local: {e}"))?
            .port();
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("No se pudo configurar el socket: {e}"))?;

        let lan_ip = detect_lan_ip();
        let stop_flag = Arc::new(AtomicBool::new(false));
        g.running = true;
        g.port = port;
        g.lan_ip = lan_ip.clone();
        g.stop_flag = Some(Arc::clone(&stop_flag));

        let inner_arc = Arc::clone(&self.inner);
        let activity_arc = Arc::clone(&self.last_activity_ms);
        std::thread::spawn(move || {
            run_accept_loop(listener, inner_arc, activity_arc, stop_flag);
        });

        g.notify_ui();
        Ok((lan_ip, port))
    }

    /// Detiene el servidor LAN inmediatamente y libera el puerto.
    pub fn stop_server(&self) -> Result<ShareStatus, String> {
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        if let Some(flag) = g.stop_flag.take() {
            flag.store(true, Ordering::Relaxed);
        }
        g.running = false;
        g.port = 0;
        g.pair_session = None;
        g.clients.clear();
        g.notify_ui();
        Ok(g.status())
    }

    /// Arranca el servidor y genera un nuevo token/QR de emparejamiento (5 min).
    pub fn start_pairing(&self) -> Result<ShareStatus, String> {
        let _ = self.ensure_running()?;
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        g.pair_session = Some(PairSession {
            token: generate_token(2),
            expires_at_ms: now_ms() + PAIR_TOKEN_TTL_MS,
        });
        g.notify_ui();
        Ok(g.status())
    }

    /// Arranca el servidor bajo demanda y envía un archivo a un dispositivo emparejado.
    pub fn send_file(&self, device_id: &str, file_path: &str) -> Result<ShareSendResult, String> {
        let path = PathBuf::from(file_path.trim());
        let meta = std::fs::metadata(&path)
            .map_err(|e| format!("No se puede leer el archivo «{}»: {e}", path.display()))?;
        if !meta.is_file() {
            return Err("La ruta seleccionada no es un archivo.".to_string());
        }
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "documento".to_string());
        let file_size = meta.len();

        let (lan_ip, port) = self.ensure_running()?;
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        g.prune_expired();

        let device = g
            .devices
            .iter()
            .find(|d| d.id == device_id)
            .cloned()
            .ok_or_else(|| "El dispositivo emparejado ya no existe.".to_string())?;

        let now = now_ms();
        let transfer_id = format!("tr-{}", generate_token(1));
        let transfer = PendingTransfer {
            id: transfer_id.clone(),
            device_id: device.id.clone(),
            file_path: path,
            file_name,
            file_size,
            created_at_ms: now,
            expires_at_ms: now + TRANSFER_TTL_MS,
        };

        let payload = serde_json::to_string(&transfer).unwrap_or_default();
        g.transfers.insert(transfer_id.clone(), transfer);

        let mut delivered_sse = false;
        let sse_frame = format!("event: transfer\ndata: {payload}\n\n");
        g.clients.retain(|c| {
            if c.device_id == device.id {
                if c.tx.send(sse_frame.clone()).is_ok() {
                    delivered_sse = true;
                    true
                } else {
                    false
                }
            } else {
                true
            }
        });

        Ok(ShareSendResult {
            transfer_id,
            device_id: device.id,
            device_name: device.name,
            online: delivered_sse,
            base_url: format!("http://{lan_ip}:{port}"),
        })
    }

    pub fn send_note(&self, device_id: Option<String>, text: String) -> Result<SharedNote, String> {
        validate_note_text(&text)?;
        self.ensure_running()?;
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        if let Some(id) = &device_id {
            if !g.devices.iter().any(|device| &device.id == id) {
                return Err("El dispositivo emparejado ya no existe.".to_string());
            }
        }

        let note = SharedNote {
            id: format!("note-{}", generate_token(1)),
            text,
            from_device: local_device_name(),
            device_id,
            direction: "pc-to-device".into(),
            created_at_ms: now_ms(),
        };
        let frame = note.sse_frame();
        g.store_note(note.clone());
        g.clients.retain(|client| {
            !note.is_relevant_to(&client.device_id) || client.tx.send(frame.clone()).is_ok()
        });
        g.notify_ui();
        Ok(note)
    }

    pub fn get_notes(&self) -> Result<Vec<SharedNote>, String> {
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        g.prune_expired();
        Ok(g.notes.iter().rev().cloned().collect())
    }

    /// Arranca el servidor bajo demanda y crea un enlace QR rápido (10 min) para un archivo.
    pub fn create_quick_qr(&self, file_path: &str) -> Result<QuickQrResult, String> {
        let path = PathBuf::from(file_path.trim());
        let meta = std::fs::metadata(&path)
            .map_err(|e| format!("No se puede leer el archivo «{}»: {e}", path.display()))?;
        if !meta.is_file() {
            return Err("La ruta seleccionada no es un archivo.".to_string());
        }
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "documento".to_string());
        let file_size = meta.len();

        let (lan_ip, port) = self.ensure_running()?;
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        g.prune_expired();

        let token = generate_token(2);
        let expires_at_ms = now_ms() + QUICK_QR_TTL_MS;
        g.quick_shares.insert(
            token.clone(),
            QuickShareItem {
                file_path: path,
                file_name: file_name.clone(),
                expires_at_ms,
            },
        );

        Ok(QuickQrResult {
            url: format!("http://{lan_ip}:{port}/api/quick/{token}"),
            file_name,
            file_size,
            expires_at_ms,
        })
    }

    pub fn rename_device(&self, device_id: &str, new_name: &str) -> Result<ShareStatus, String> {
        let clean = new_name.trim();
        if clean.is_empty() {
            return Err("El nombre del dispositivo no puede estar vacío.".to_string());
        }
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        let mut devices = g.devices.clone();
        let dev = devices
            .iter_mut()
            .find(|d| d.id == device_id)
            .ok_or_else(|| "Dispositivo no encontrado.".to_string())?;
        dev.name = clean.chars().take(48).collect();
        g.save_devices(devices)?;
        g.notify_ui();
        Ok(g.status())
    }

    pub fn remove_device(&self, device_id: &str) -> Result<ShareStatus, String> {
        let mut g = self.inner.lock().map_err(|_| "Estado bloqueado".to_string())?;
        let mut devices = g.devices.clone();
        devices.retain(|d| d.id != device_id);
        if devices.len() == g.devices.len() {
            return Err("Dispositivo no encontrado.".to_string());
        }
        g.save_devices(devices)?;
        g.clients.retain(|c| c.device_id != device_id);
        g.transfers.retain(|_, t| t.device_id != device_id);
        g.notify_ui();
        Ok(g.status())
    }
}

fn run_accept_loop(
    listener: TcpListener,
    inner: Arc<Mutex<ShareInner>>,
    last_activity_ms: Arc<AtomicU64>,
    stop_flag: Arc<AtomicBool>,
) {
    while !stop_flag.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, _addr)) => {
                last_activity_ms.store(now_ms(), Ordering::Relaxed);
                let inner_c = Arc::clone(&inner);
                let act_c = Arc::clone(&last_activity_ms);
                let stop_c = Arc::clone(&stop_flag);
                std::thread::spawn(move || {
                    handle_connection(stream, inner_c, act_c, stop_c);
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                // Auto-apagado por inactividad si no hay clientes conectados.
                let elapsed = now_ms().saturating_sub(last_activity_ms.load(Ordering::Relaxed));
                if elapsed >= IDLE_TIMEOUT_MS {
                    let should_stop = if let Ok(mut g) = inner.lock() {
                        g.prune_expired();
                        if g.clients.is_empty() && g.pair_session.is_none() && g.quick_shares.is_empty() {
                            g.running = false;
                            g.port = 0;
                            g.stop_flag = None;
                            g.notify_ui();
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if should_stop {
                        break;
                    }
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(_) => {
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

fn handle_connection(
    mut stream: TcpStream,
    inner: Arc<Mutex<ShareInner>>,
    last_activity_ms: Arc<AtomicU64>,
    stop_flag: Arc<AtomicBool>,
) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let Ok(cloned) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }

    let parts: Vec<&str> = request_line.trim().split_whitespace().collect();
    if parts.len() < 2 {
        write_simple(&mut stream, 400, "text/plain; charset=utf-8", b"Bad Request");
        return;
    }
    let method = parts[0];
    let raw_target = parts[1];

    let mut content_length: u64 = 0;
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let t = line.trim();
                if t.is_empty() {
                    break;
                }
                if let Some((k, v)) = t.split_once(':') {
                    if k.eq_ignore_ascii_case("content-length") {
                        content_length = v.trim().parse::<u64>().unwrap_or(0);
                    }
                }
            }
        }
    }

    let (path, query) = match raw_target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (raw_target, ""),
    };

    last_activity_ms.store(now_ms(), Ordering::Relaxed);

    if method == "GET" && (path == "/" || path == "/index.html") {
        write_simple(&mut stream, 200, "text/html; charset=utf-8", SHARE_PWA_HTML.as_bytes());
        return;
    }

    if method == "GET" && path == "/manifest.webmanifest" {
        write_simple(
            &mut stream,
            200,
            "application/manifest+json; charset=utf-8",
            SHARE_MANIFEST_JSON.as_bytes(),
        );
        return;
    }

    if method == "POST" && path == "/api/pair" {
        let len = (content_length as usize).min(64 * 1024);
        let mut body = vec![0u8; len];
        if len > 0 && reader.read_exact(&mut body).is_err() {
            write_json(&mut stream, 400, &serde_json::json!({ "error": "Cuerpo inválido" }));
            return;
        }
        handle_pair(&mut stream, &body, &inner);
        return;
    }

    if method == "POST" && path == "/api/upload" {
        let token = query_param(query, "token").unwrap_or_default();
        let file_name = query_param(query, "name").unwrap_or_default();
        handle_upload(
            &mut stream,
            &mut reader,
            content_length,
            &token,
            &file_name,
            &inner,
            &last_activity_ms,
        );
        return;
    }

    if method == "POST" && path == "/api/note" {
        let token = query_param(query, "token").unwrap_or_default();
        handle_post_note(&mut stream, &mut reader, content_length, &token, &inner);
        return;
    }

    if method == "GET" && path == "/api/notes" {
        let token = query_param(query, "token").unwrap_or_default();
        handle_get_notes(&mut stream, &token, &inner);
        return;
    }

    if method == "GET" && path == "/api/events" {
        let token = query_param(query, "token").unwrap_or_default();
        handle_sse(stream, &token, inner, last_activity_ms, stop_flag);
        return;
    }

    if method == "GET" && path == "/api/pending" {
        let token = query_param(query, "token").unwrap_or_default();
        handle_pending(&mut stream, &token, &inner);
        return;
    }

    if method == "GET" && path.starts_with("/api/download/") {
        let transfer_id = &path["/api/download/".len()..];
        let token = query_param(query, "token").unwrap_or_default();
        handle_download(&mut stream, transfer_id, &token, &inner, &last_activity_ms);
        return;
    }

    if method == "GET" && path.starts_with("/api/quick/") {
        let quick_token = &path["/api/quick/".len()..];
        handle_quick_download(&mut stream, quick_token, &inner, &last_activity_ms);
        return;
    }

    write_simple(&mut stream, 404, "text/plain; charset=utf-8", b"Not Found");
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairRequest {
    pair_token: String,
    #[serde(default)]
    device_name: String,
}

fn handle_pair(stream: &mut TcpStream, body: &[u8], inner: &Arc<Mutex<ShareInner>>) {
    let Ok(req) = serde_json::from_slice::<PairRequest>(body) else {
        write_json(stream, 400, &serde_json::json!({ "error": "JSON inválido" }));
        return;
    };

    let Ok(mut g) = inner.lock() else {
        write_json(stream, 500, &serde_json::json!({ "error": "Error interno" }));
        return;
    };
    g.prune_expired();

    let valid = g
        .pair_session
        .as_ref()
        .is_some_and(|p| p.token == req.pair_token && p.expires_at_ms > now_ms());
    if !valid {
        write_json(
            stream,
            403,
            &serde_json::json!({ "error": "El código QR ha caducado. Genera uno nuevo en Visor Universal." }),
        );
        return;
    }

    let clean_name: String = {
        let t = req.device_name.trim();
        if t.is_empty() {
            format!("Dispositivo {}", g.devices.len() + 1)
        } else {
            t.chars().take(48).collect()
        }
    };
    let now = now_ms();
    let device_id = format!("dev-{}", generate_token(1));
    let device_token = generate_token(3);

    let mut devices = g.devices.clone();
    devices.push(StoredDevice {
        id: device_id.clone(),
        name: clean_name.clone(),
        token: device_token.clone(),
        created_at_ms: now,
        last_seen_ms: now,
    });
    if let Err(error) = g.save_devices(devices) {
        eprintln!("[visor] no se pudo guardar el emparejamiento: {error}");
        write_json(stream, 500, &serde_json::json!({ "error": "Error en el servidor" }));
        return;
    }
    g.pair_session = None;
    g.notify_ui();

    write_json(
        stream,
        200,
        &serde_json::json!({
            "deviceId": device_id,
            "deviceName": clean_name,
            "token": device_token
        }),
    );
}

fn load_devices(path: &Path) -> std::io::Result<Vec<StoredDevice>> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let metadata = file.metadata()?;
    if !metadata.is_file() {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "el estado de dispositivos no es un archivo regular"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        if metadata.permissions().mode() & 0o7777 != 0o600 {
            if let Err(error) = file.set_permissions(std::fs::Permissions::from_mode(0o600)) {
                eprintln!("[visor] no se pudo proteger el archivo de dispositivos: {error}");
            }
        }
    }
    Ok(serde_json::from_reader(BufReader::new(file))?)
}

fn local_device_name() -> String {
    #[cfg(target_os = "linux")]
    let name = std::fs::read_to_string("/proc/sys/kernel/hostname").ok();
    #[cfg(windows)]
    let name = std::env::var("COMPUTERNAME").ok();
    #[cfg(not(any(target_os = "linux", windows)))]
    let name: Option<String> = None;

    name.as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("PC (Visor Universal)")
        .to_owned()
}

fn default_received_dir(data_dir: &Path) -> PathBuf {
    #[cfg(all(not(test), target_os = "linux"))]
    if let Some(downloads) = dirs::download_dir().filter(|path| path.is_absolute()) {
        return downloads.join("Visor Universal");
    }
    #[cfg(all(not(test), not(target_os = "linux")))]
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let downloads = PathBuf::from(home).join("Downloads");
        if downloads.is_dir() {
            return downloads.join("Visor Universal");
        }
    }

    data_dir.join("received")
}

fn sanitize_received_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    let clean = clean.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if clean.is_empty() {
        "archivo-recibido".into()
    } else {
        clean.to_owned()
    }
}

const MAX_RECEIVED_NAME_BYTES: usize = 120;

fn truncate_utf8(text: &str, max_bytes: usize) -> &str {
    let mut end = text.len().min(max_bytes);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn publish_received(
    mut temporary: tempfile::NamedTempFile,
    directory: &Path,
    name: &str,
) -> std::io::Result<PathBuf> {
    use std::io::{Error, ErrorKind};

    let (stem, extension) = name.rfind('.').map_or((name, ""), |index| name.split_at(index));
    for index in 1..=9999 {
        let suffix = if index == 1 { String::new() } else { format!(" ({index})") };
        // Conserva al menos el primer carácter del nombre y deja espacio al sufijo.
        let extension = truncate_utf8(extension, MAX_RECEIVED_NAME_BYTES - suffix.len() - 4);
        let stem = truncate_utf8(stem, MAX_RECEIVED_NAME_BYTES - suffix.len() - extension.len());
        let target = directory.join(format!("{stem}{suffix}{extension}"));
        match temporary.persist_noclobber(&target) {
            Ok(_) => return Ok(target),
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => temporary = error.file,
            Err(error) => return Err(error.error),
        }
    }
    Err(Error::new(ErrorKind::AlreadyExists, "no queda un nombre disponible para el archivo recibido"))
}

fn handle_upload(
    stream: &mut TcpStream,
    reader: &mut BufReader<TcpStream>,
    content_length: u64,
    token: &str,
    raw_file_name: &str,
    inner: &Arc<Mutex<ShareInner>>,
    last_activity_ms: &Arc<AtomicU64>,
) {
    if content_length == 0 {
        write_json(stream, 400, &serde_json::json!({ "error": "El archivo está vacío." }));
        return;
    }
    if content_length > MAX_UPLOAD_BYTES {
        write_json(
            stream,
            400,
            &serde_json::json!({ "error": "El archivo supera el límite de 250 MB." }),
        );
        return;
    }

    let (device_name, received_dir, on_received) = {
        let Ok(mut g) = inner.lock() else {
            write_json(stream, 500, &serde_json::json!({ "error": "Error interno" }));
            return;
        };
        let Some(dev) = g.devices.iter_mut().find(|d| d.token == token) else {
            write_json(stream, 401, &serde_json::json!({ "error": "No autorizado" }));
            return;
        };
        dev.last_seen_ms = now_ms();
        (dev.name.clone(), g.received_dir.clone(), g.on_file_received.clone())
    };

    if let Err(e) = std::fs::create_dir_all(&received_dir) {
        write_json(
            stream,
            500,
            &serde_json::json!({ "error": format!("No se pudo crear la carpeta de recibidos: {e}") }),
        );
        return;
    }

    let clean_name = sanitize_received_filename(raw_file_name);
    let Ok(mut out_file) = tempfile::Builder::new().prefix(".part-").tempfile_in(&received_dir) else {
        write_json(
            stream,
            500,
            &serde_json::json!({ "error": "No se pudo crear el archivo temporal." }),
        );
        return;
    };

    let mut remaining = content_length;
    let mut buf = [0u8; 64 * 1024];
    while remaining > 0 {
        let want = (remaining as usize).min(buf.len());
        match reader.read(&mut buf[..want]) {
            Ok(0) | Err(_) => {
                write_json(
                    stream,
                    400,
                    &serde_json::json!({ "error": "La transferencia se interrumpió." }),
                );
                return;
            }
            Ok(n) => {
                if out_file.write_all(&buf[..n]).is_err() {
                    write_json(
                        stream,
                        500,
                        &serde_json::json!({ "error": "Error al escribir el archivo en disco." }),
                    );
                    return;
                }
                remaining -= n as u64;
                last_activity_ms.store(now_ms(), Ordering::Relaxed);
            }
        }
    }
    let final_path = match out_file
        .as_file()
        .sync_all()
        .and_then(|()| publish_received(out_file, &received_dir, &clean_name))
    {
        Ok(path) => path,
        Err(error) => {
            eprintln!("[visor] no se pudo guardar el archivo recibido: {error}");
            write_json(stream, 500, &serde_json::json!({ "error": "Error en el servidor" }));
            return;
        }
    };

    if let Some(cb) = on_received {
        cb(final_path.clone(), device_name);
    }

    let saved_name = final_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or(clean_name);
    write_json(
        stream,
        200,
        &serde_json::json!({
            "ok": true,
            "fileName": saved_name,
            "fileSize": content_length
        }),
    );
}

fn handle_pending(stream: &mut TcpStream, token: &str, inner: &Arc<Mutex<ShareInner>>) {
    let Ok(mut g) = inner.lock() else {
        write_json(stream, 500, &serde_json::json!({ "error": "Error interno" }));
        return;
    };
    g.prune_expired();
    let Some(device_id) = g.devices.iter().find(|d| d.token == token).map(|d| d.id.clone()) else {
        write_json(stream, 401, &serde_json::json!({ "error": "No autorizado" }));
        return;
    };
    let mut list: Vec<PendingTransfer> = g
        .transfers
        .values()
        .filter(|t| t.device_id == device_id)
        .cloned()
        .collect();
    list.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
    write_json(stream, 200, &serde_json::json!({ "transfers": list }));
}

#[derive(Deserialize)]
struct NoteRequest {
    text: String,
}

fn handle_post_note(
    stream: &mut TcpStream,
    reader: &mut impl Read,
    content_length: u64,
    token: &str,
    inner: &Arc<Mutex<ShareInner>>,
) {
    if content_length > MAX_NOTE_BYTES as u64 {
        write_json(stream, 413, &serde_json::json!({ "error": "El cuerpo supera el límite de 64 KB." }));
        return;
    }
    let mut body = vec![0; content_length as usize];
    let request = reader
        .read_exact(&mut body)
        .ok()
        .and_then(|_| serde_json::from_slice::<NoteRequest>(&body).ok());

    let result = (|| {
        let mut g = inner.lock().map_err(|_| (500, "Error interno"))?;
        let device = g.devices.iter().find(|device| device.token == token)
            .ok_or((401, "No autorizado"))?;
        let request = request.ok_or((400, "Cuerpo inválido"))?;
        validate_note_text(&request.text).map_err(|error| (400, error))?;
        let note = SharedNote {
            id: format!("note-{}", generate_token(1)),
            text: request.text,
            from_device: device.name.clone(),
            device_id: Some(device.id.clone()),
            direction: "device-to-pc".into(),
            created_at_ms: now_ms(),
        };
        g.store_note(note.clone());
        Ok((note, g.on_note_received.clone()))
    })();

    match result {
        Ok((note, callback)) => {
            if let Some(callback) = callback {
                callback(note.clone());
            }
            write_json(stream, 200, &serde_json::json!({ "ok": true, "note": note }));
        }
        Err((status, error)) => write_json(stream, status, &serde_json::json!({ "error": error })),
    }
}

fn handle_get_notes(stream: &mut TcpStream, token: &str, inner: &Arc<Mutex<ShareInner>>) {
    let result = (|| {
        let mut g = inner.lock().map_err(|_| (500, "Error interno"))?;
        g.prune_expired();
        let device = g.devices.iter().find(|device| device.token == token)
            .ok_or((401, "No autorizado"))?;
        Ok(g.notes.iter().rev().filter(|note| note.is_relevant_to(&device.id))
            .cloned().collect::<Vec<_>>())
    })();

    match result {
        Ok(notes) => write_json(stream, 200, &serde_json::json!({ "notes": notes })),
        Err((status, error)) => write_json(stream, status, &serde_json::json!({ "error": error })),
    }
}

fn handle_sse(
    mut stream: TcpStream,
    token: &str,
    inner: Arc<Mutex<ShareInner>>,
    last_activity_ms: Arc<AtomicU64>,
    stop_flag: Arc<AtomicBool>,
) {
    let (client_id, device_id, device_name, initial_transfers, initial_notes, rx) = {
        let Ok(mut g) = inner.lock() else {
            return;
        };
        g.prune_expired();
        let Some(dev) = g.devices.iter_mut().find(|d| d.token == token) else {
            write_simple(&mut stream, 401, "text/plain; charset=utf-8", b"Unauthorized");
            return;
        };
        dev.last_seen_ms = now_ms();
        let device_id = dev.id.clone();
        let device_name = dev.name.clone();
        let (tx, rx) = mpsc::channel::<String>();
        let client_id = g.next_client_id;
        g.next_client_id += 1;
        g.clients.push(SseClient {
            id: client_id,
            device_id: device_id.clone(),
            tx,
        });
        let mut pending: Vec<PendingTransfer> = g
            .transfers
            .values()
            .filter(|t| t.device_id == device_id)
            .cloned()
            .collect();
        pending.sort_by_key(|t| t.created_at_ms);
        let notes: Vec<SharedNote> = g.notes.iter()
            .filter(|note| note.is_relevant_to(&device_id))
            .cloned()
            .collect();
        g.notify_ui();
        (client_id, device_id, device_name, pending, notes, rx)
    };

    let headers = concat!(
        "HTTP/1.1 200 OK\r\n",
        "Content-Type: text/event-stream; charset=utf-8\r\n",
        "Cache-Control: no-cache, no-store\r\n",
        "Connection: keep-alive\r\n",
        "\r\n"
    );
    if stream.write_all(headers.as_bytes()).is_err() {
        remove_sse_client(&inner, client_id);
        return;
    }

    let hello = serde_json::json!({ "deviceId": device_id, "deviceName": device_name });
    let _ = stream.write_all(format!("event: connected\ndata: {hello}\n\n").as_bytes());
    for tr in initial_transfers {
        if let Ok(payload) = serde_json::to_string(&tr) {
            let _ = stream.write_all(format!("event: transfer\ndata: {payload}\n\n").as_bytes());
        }
    }
    for note in initial_notes {
        if stream.write_all(note.sse_frame().as_bytes()).is_err() {
            remove_sse_client(&inner, client_id);
            return;
        }
    }
    let _ = stream.flush();

    while !stop_flag.load(Ordering::Relaxed) {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(frame) => {
                last_activity_ms.store(now_ms(), Ordering::Relaxed);
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if stream.write_all(b": keepalive\n\n").is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    remove_sse_client(&inner, client_id);
}

fn remove_sse_client(inner: &Arc<Mutex<ShareInner>>, client_id: u64) {
    if let Ok(mut g) = inner.lock() {
        let before = g.clients.len();
        g.clients.retain(|c| c.id != client_id);
        if g.clients.len() != before {
            g.notify_ui();
        }
    }
}

fn handle_download(
    stream: &mut TcpStream,
    transfer_id: &str,
    token: &str,
    inner: &Arc<Mutex<ShareInner>>,
    last_activity_ms: &Arc<AtomicU64>,
) {
    let target = {
        let Ok(mut g) = inner.lock() else {
            write_simple(stream, 500, "text/plain; charset=utf-8", b"Internal Error");
            return;
        };
        g.prune_expired();
        let Some(device_id) = g.devices.iter().find(|d| d.token == token).map(|d| d.id.clone()) else {
            write_simple(stream, 401, "text/plain; charset=utf-8", b"Unauthorized");
            return;
        };
        g.transfers
            .get(transfer_id)
            .filter(|t| t.device_id == device_id)
            .cloned()
    };

    let Some(tr) = target else {
        write_simple(stream, 404, "text/plain; charset=utf-8", b"Transferencia no encontrada o caducada");
        return;
    };

    stream_file_response(stream, &tr.file_path, &tr.file_name, last_activity_ms);
}

fn handle_quick_download(
    stream: &mut TcpStream,
    quick_token: &str,
    inner: &Arc<Mutex<ShareInner>>,
    last_activity_ms: &Arc<AtomicU64>,
) {
    let target = {
        let Ok(mut g) = inner.lock() else {
            write_simple(stream, 500, "text/plain; charset=utf-8", b"Internal Error");
            return;
        };
        g.prune_expired();
        g.quick_shares.get(quick_token).cloned()
    };

    let Some(item) = target else {
        write_simple(stream, 404, "text/plain; charset=utf-8", b"Enlace caducado o no valido");
        return;
    };

    stream_file_response(stream, &item.file_path, &item.file_name, last_activity_ms);
}

fn stream_file_response(
    stream: &mut TcpStream,
    file_path: &Path,
    file_name: &str,
    last_activity_ms: &Arc<AtomicU64>,
) {
    let Ok(mut file) = std::fs::File::open(file_path) else {
        write_simple(stream, 404, "text/plain; charset=utf-8", b"El archivo ya no existe");
        return;
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    let safe_ascii: String = file_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') { c } else { '_' })
        .collect();
    let encoded_utf8 = percent_encode(file_name);
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {size}\r\nContent-Disposition: attachment; filename=\"{safe_ascii}\"; filename*=UTF-8''{encoded_utf8}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }
    let mut buf = [0u8; 64 * 1024];
    loop {
        match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                last_activity_ms.store(now_ms(), Ordering::Relaxed);
                if stream.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let _ = stream.flush();
}

fn write_simple(stream: &mut TcpStream, status: u16, content_type: &str, body: &[u8]) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        _ => "Internal Server Error",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn write_json(stream: &mut TcpStream, status: u16, value: &serde_json::Value) {
    let body = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    write_simple(stream, status, "application/json; charset=utf-8", &body);
}

fn query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(percent_decode(v));
            }
        }
    }
    None
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

const SHARE_MANIFEST_JSON: &str = r##"{
  "name": "Visor Universal · Recibir",
  "short_name": "Visor Share",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#14161a",
  "theme_color": "#1a73e8"
}"##;

const SHARE_PWA_HTML: &str = r##"<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#1a73e8">
  <link rel="manifest" href="/manifest.webmanifest">
  <title>Visor Universal · Dispositivo emparejado</title>
  <style>
    :root { color-scheme: light dark; --bg: #f6f7f9; --card: #ffffff; --text: #181a1f; --muted: #5f6672; --border: #dfe3ea; --accent: #1a73e8; --ok: #188038; --warn: #d97706; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #14161a; --card: #1e2128; --text: #eef1f6; --muted: #9aa3b2; --border: #2e333d; --accent: #6ea8fe; --ok: #6fdc8c; --warn: #f7c948; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; display: flex; flex-direction: column; align-items: center; padding: 20px 16px; }
    .wrap { width: 100%; max-width: 460px; display: flex; flex-direction: column; gap: 14px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; box-shadow: 0 6px 24px rgba(0,0,0,0.08); }
    h1 { margin: 0 0 6px; font-size: 19px; }
    p { margin: 0; color: var(--muted); font-size: 14px; line-height: 1.45; }
    .status { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; margin-top: 10px; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--warn); }
    .dot.ok { background: var(--ok); }
    label { display: block; font-size: 13px; font-weight: 600; margin: 14px 0 6px; }
    input, textarea { width: 100%; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; }
    textarea { resize: vertical; }
    button, a.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 11px 14px; border-radius: 10px; border: 0; background: var(--accent); color: #fff; font-size: 15px; font-weight: 600; text-decoration: none; cursor: pointer; margin-top: 12px; }
    .btn-ghost { background: transparent; color: var(--muted); border: 1px solid var(--border); font-size: 13px; padding: 8px 12px; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .item { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--bg); }
    .item-name { font-weight: 650; font-size: 15px; word-break: break-word; }
    .item-meta { font-size: 12px; color: var(--muted); }
    .note-text { white-space: pre-wrap; overflow-wrap: anywhere; }
    .note-text a { color: var(--accent); }
    .note-actions button { width: auto; margin: 0; }
    #notes-status, #notes-list { margin-top: 12px; }
    .empty { text-align: center; padding: 24px 10px; color: var(--muted); font-size: 14px; }
    .err { color: #e5484d; font-size: 13px; margin-top: 10px; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Visor Universal</h1>
      <p id="subtitle">Recepción local de documentos sin cables.</p>
      <div class="status"><span class="dot" id="dot"></span><span id="status-text">Comprobando…</span></div>
    </div>

    <div class="card" id="pair-card" hidden>
      <h1>Emparejar este dispositivo</h1>
      <p>Ponle un nombre para reconocerlo en el menú «Enviar a…» de Visor Universal.</p>
      <label for="dev-name">Nombre del dispositivo</label>
      <input id="dev-name" type="text" maxlength="48" placeholder="Ej. Mi móvil">
      <button id="pair-btn" type="button">Emparejar ahora</button>
      <div class="err" id="pair-err" hidden></div>
    </div>

    <div class="card" id="send-card" hidden>
      <h1>Enviar al PC</h1>
      <p>Elige uno o varios archivos de este dispositivo para abrirlos directamente en Visor Universal.</p>
      <input id="upload-input" type="file" multiple hidden>
      <button id="upload-btn" type="button">Enviar archivo(s) a Visor Universal</button>
      <p id="upload-status" style="margin-top:10px" hidden></p>
    </div>

    <section class="card" id="notes-card" aria-labelledby="notes-title" hidden>
      <h1 id="notes-title">Texto y enlaces rápidos</h1>
      <form id="notes-form">
        <label for="notes-input">Texto o enlace</label>
        <textarea id="notes-input" rows="3" maxlength="65536" required></textarea>
        <button id="notes-send" type="submit">Enviar al PC</button>
      </form>
      <p id="notes-status" role="status"></p>
      <div class="list" id="notes-list"></div>
      <div class="empty" id="notes-empty">Aún no has recibido textos ni enlaces.</div>
    </section>

    <div class="card" id="inbox-card" hidden>
      <h1 id="inbox-title">Documentos recibidos</h1>
      <p>Los archivos que envíes desde Visor Universal aparecerán aquí al instante.</p>
      <div class="list" id="files-list" style="margin-top:14px"></div>
      <div class="empty" id="empty-msg">Esperando documentos… Haz clic derecho en una pestaña de Visor Universal y elige «Enviar a…».</div>
      <button class="btn-ghost" id="unpair-local" type="button">Desvincular este navegador</button>
    </div>
  </div>
  <script>
    const KEY = 'uv_share_device_v1';
    const params = new URLSearchParams(location.search);
    const pairToken = params.get('pair');
    const dot = document.getElementById('dot');
    const statusText = document.getElementById('status-text');
    const pairCard = document.getElementById('pair-card');
    const sendCard = document.getElementById('send-card');
    const inboxCard = document.getElementById('inbox-card');
    const uploadInput = document.getElementById('upload-input');
    const uploadBtn = document.getElementById('upload-btn');
    const uploadStatus = document.getElementById('upload-status');
    let activeToken = '';
    const devNameInput = document.getElementById('dev-name');
    const pairBtn = document.getElementById('pair-btn');
    const pairErr = document.getElementById('pair-err');
    const filesList = document.getElementById('files-list');
    const emptyMsg = document.getElementById('empty-msg');
    const inboxTitle = document.getElementById('inbox-title');
    const seen = new Set();
    const notesCard = document.getElementById('notes-card');
    const notesForm = document.getElementById('notes-form');
    const notesInput = document.getElementById('notes-input');
    const notesSend = document.getElementById('notes-send');
    const notesStatus = document.getElementById('notes-status');
    const notesList = document.getElementById('notes-list');
    const notesEmpty = document.getElementById('notes-empty');
    let notes = [];

    function guessDeviceName() {
      const ua = navigator.userAgent || '';
      if (/iPad/i.test(ua)) return 'iPad';
      if (/iPhone/i.test(ua)) return 'iPhone';
      if (/Android/i.test(ua)) return 'Android';
      if (/Windows/i.test(ua)) return 'PC Windows';
      if (/Mac/i.test(ua)) return 'Mac';
      return 'Mi dispositivo';
    }

    function formatSize(bytes) {
      if (!bytes) return '0 B';
      const units = ['B', 'KB', 'MB', 'GB'];
      let i = 0, v = bytes;
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
      return v.toFixed(v < 10 && i > 0 ? 1 : 0) + ' ' + units[i];
    }

    function setStatus(ok, text) {
      dot.classList.toggle('ok', ok);
      statusText.textContent = text;
    }

    function addTransfer(tr, token) {
      if (!tr || !tr.id || seen.has(tr.id)) return;
      seen.add(tr.id);
      emptyMsg.hidden = true;
      const el = document.createElement('div');
      el.className = 'item';
      const name = document.createElement('div');
      name.className = 'item-name';
      name.textContent = tr.fileName || 'documento';
      const meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = formatSize(tr.fileSize || 0) + ' · Recibido ahora';
      const link = document.createElement('a');
      link.className = 'btn';
      link.href = '/api/download/' + encodeURIComponent(tr.id) + '?token=' + encodeURIComponent(token);
      link.download = tr.fileName || 'documento';
      link.textContent = 'Descargar documento';
      el.append(name, meta, link);
      filesList.prepend(el);
    }

    function renderNotes(newNotes) {
      const byId = new Map([...newNotes, ...notes].filter((note) =>
        note.direction === 'pc-to-device' && Date.now() - note.createdAtMs <= 24 * 60 * 60 * 1000
      ).map((note) => [note.id, note]));
      notes = Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 30);
      notesEmpty.hidden = notes.length > 0;
      notesList.replaceChildren(...notes.map((note) => {
        const item = document.createElement('article');
        item.className = 'item';
        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = note.fromDevice + ' · ' + new Date(note.createdAtMs).toLocaleString();
        const text = document.createElement('div');
        text.className = 'note-text';
        const url = note.text.trim();
        if (/^https?:\/\/[^\s]+$/i.test(url)) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = url;
          text.append(link);
        } else {
          text.textContent = note.text;
        }
        const actions = document.createElement('div');
        actions.className = 'note-actions';
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'btn-ghost';
        copy.textContent = 'Copiar';
        copy.addEventListener('click', () => void copyNote(note.text));
        actions.append(copy);
        item.append(meta, text, actions);
        return item;
      }));
    }

    async function copyNote(text) {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          // La página LAN se sirve por HTTP, donde Clipboard API puede faltar.
          const field = document.createElement('textarea');
          field.value = text;
          field.readOnly = true;
          field.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
          const focused = document.activeElement;
          document.body.append(field);
          field.select();
          field.setSelectionRange(0, field.value.length);
          try {
            if (!document.execCommand('copy')) throw new Error('No se pudo copiar');
          } finally {
            field.remove();
            focused?.focus();
          }
        }
        notesStatus.textContent = 'Texto copiado.';
      } catch {
        notesStatus.textContent = 'No se pudo copiar. Puedes seleccionar el texto para copiarlo manualmente.';
      }
    }

    notesForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const text = notesInput.value;
      if (!activeToken || !text.trim() || notesSend.disabled) return;
      const body = JSON.stringify({ text });
      if (new TextEncoder().encode(body).length > 64 * 1024) {
        notesStatus.textContent = 'El envío supera el límite de 64 KB.';
        return;
      }
      notesSend.disabled = true;
      notesStatus.textContent = 'Enviando texto…';
      try {
        const response = await fetch('/api/note?token=' + encodeURIComponent(activeToken), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo enviar el texto.');
        if (notesInput.value === text) notesInput.value = '';
        notesStatus.textContent = 'Texto enviado al PC.';
      } catch (error) {
        notesStatus.textContent = error.message || String(error);
      } finally {
        notesSend.disabled = false;
      }
    });

    function startInbox(saved) {
      activeToken = saved.token;
      pairCard.hidden = true;
      sendCard.hidden = false;
      inboxCard.hidden = false;
      notesCard.hidden = false;
      inboxTitle.textContent = 'Recibir en «' + saved.deviceName + '»';
      setStatus(false, 'Conectando con Visor Universal…');

      const es = new EventSource('/api/events?token=' + encodeURIComponent(saved.token));
      es.addEventListener('connected', () => {
        setStatus(true, 'Conectado a Visor Universal');
      });
      es.addEventListener('transfer', (ev) => {
        try { addTransfer(JSON.parse(ev.data), saved.token); } catch {}
      });
      es.addEventListener('note', (ev) => {
        try { renderNotes([JSON.parse(ev.data)]); } catch {}
      });
      es.onerror = () => {
        setStatus(false, 'Esperando conexión con Visor Universal…');
      };
    }

    uploadBtn.addEventListener('click', () => {
      if (!activeToken) return;
      uploadInput.value = '';
      uploadInput.click();
    });

    uploadInput.addEventListener('change', async () => {
      const files = Array.from(uploadInput.files || []);
      if (!files.length || !activeToken) return;
      uploadBtn.disabled = true;
      uploadStatus.hidden = false;
      let okCount = 0;
      try {
        for (const file of files) {
          uploadStatus.textContent = 'Enviando «' + file.name + '»…';
          const url = '/api/upload?token=' + encodeURIComponent(activeToken) + '&name=' + encodeURIComponent(file.name);
          const res = await fetch(url, { method: 'POST', body: file });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Error enviando ' + file.name);
          okCount += 1;
        }
        uploadStatus.textContent = okCount === 1
          ? 'Archivo enviado y abierto en Visor Universal.'
          : okCount + ' archivos enviados y abiertos en Visor Universal.';
      } catch (err) {
        uploadStatus.textContent = 'Error: ' + (err.message || String(err));
      } finally {
        uploadBtn.disabled = false;
      }
    });

    document.getElementById('unpair-local').addEventListener('click', () => {
      localStorage.removeItem(KEY);
      location.href = '/';
    });

    const raw = localStorage.getItem(KEY);
    let saved = null;
    try { saved = raw ? JSON.parse(raw) : null; } catch {}

    if (pairToken) {
      pairCard.hidden = false;
      devNameInput.value = saved?.deviceName || guessDeviceName();
      setStatus(false, 'Listo para emparejar');
      pairBtn.addEventListener('click', async () => {
        pairBtn.disabled = true;
        pairErr.hidden = true;
        try {
          const res = await fetch('/api/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairToken, deviceName: devNameInput.value })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'No se pudo emparejar');
          localStorage.setItem(KEY, JSON.stringify(data));
          history.replaceState({}, '', '/');
          startInbox(data);
        } catch (err) {
          pairErr.textContent = err.message || String(err);
          pairErr.hidden = false;
          pairBtn.disabled = false;
        }
      });
    } else if (saved && saved.token) {
      startInbox(saved);
    } else {
      setStatus(false, 'Sin emparejar');
      pairCard.hidden = false;
      pairCard.innerHTML = '<h1>Escanea el código QR</h1><p>Abre Visor Universal en tu PC, pulsa <strong>Dispositivos</strong> y escanea el código QR con este dispositivo.</p>';
    }
  </script>
</body>
</html>
"##;

#[cfg(test)]
mod tests {
    use super::*;

    fn add_test_device(manager: &ShareManager, id: &str) -> String {
        let token = generate_token(2);
        manager.inner.lock().unwrap().devices.push(StoredDevice {
            id: id.into(),
            name: format!("Móvil {id}"),
            token: token.clone(),
            created_at_ms: now_ms(),
            last_seen_ms: 0,
        });
        token
    }

    fn post_note(port: u16, token: &str, body: &str) -> String {
        http_request(port, &format!(
            "POST /api/note?token={token} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        ))
    }

    fn notes_response(port: u16, token: &str) -> String {
        http_request(port, &format!("GET /api/notes?token={token} HTTP/1.1\r\nHost: localhost\r\n\r\n"))
    }

    fn json_body(response: &str) -> serde_json::Value {
        serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap()
    }

    #[test]
    fn post_note_authenticates_validates_and_notifies_pc() {
        let dir = tempfile::tempdir().unwrap();
        let manager = ShareManager::new(dir.path());
        let token = add_test_device(&manager, "tablet");
        let other_token = add_test_device(&manager, "phone");
        let (tx, rx) = mpsc::channel();
        manager.set_on_note_received(Arc::new(move |note| tx.send(note).unwrap()));
        let (_, port) = manager.ensure_running().unwrap();

        assert!(post_note(port, "bad", r#"{"text":"Blocked"}"#).starts_with("HTTP/1.1 401"));
        assert!(post_note(port, &token, r#"{"text":"  \n "}"#).starts_with("HTTP/1.1 400"));
        assert!(post_note(port, &token, "bad JSON").starts_with("HTTP/1.1 400"));
        let oversized = serde_json::json!({ "text": "é".repeat(MAX_NOTE_BYTES / 2 + 1) }).to_string();
        assert!(post_note(port, &token, &oversized).starts_with("HTTP/1.1 413"));
        assert!(rx.try_recv().is_err());
        assert!(manager.get_notes().unwrap().is_empty());

        let response = post_note(port, &token, r#"{"text":" https://example.com/\n"}"#);
        assert!(response.starts_with("HTTP/1.1 200 OK"));
        let body = json_body(&response);
        let received = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(body["ok"], true);
        assert_eq!(body["note"], serde_json::to_value(&received).unwrap());
        assert_eq!(received.from_device, "Móvil tablet");
        assert_eq!(received.device_id.as_deref(), Some("tablet"));
        assert_eq!(received.direction, "device-to-pc");
        assert_eq!(received.text, " https://example.com/\n");
        assert_eq!(manager.get_notes().unwrap(), [received]);
        assert_eq!(json_body(&notes_response(port, &token))["notes"][0], body["note"]);
        assert_eq!(json_body(&notes_response(port, &other_token))["notes"], serde_json::json!([]));
        manager.stop_server().unwrap();
    }

    #[test]
    fn send_note_starts_server_and_scopes_history_and_sse_by_device() {
        let dir = tempfile::tempdir().unwrap();
        let manager = ShareManager::new(dir.path());
        let token = add_test_device(&manager, "phone");
        let other_token = add_test_device(&manager, "tablet");
        assert!(manager.get_notes().unwrap().is_empty());
        assert!(manager.send_note(None, "é".repeat(MAX_NOTE_BYTES / 2 + 1)).is_err());
        assert!(!manager.get_status().unwrap().running);

        let first = manager.send_note(Some("phone".into()), "First".into()).unwrap();
        let port = manager.get_status().unwrap().port;
        assert_ne!(port, 0);
        assert!(manager.send_note(Some("unknown".into()), "Invalid".into()).is_err());
        assert!(notes_response(port, "bad").starts_with("HTTP/1.1 401"));

        let mut connection = TcpStream::connect(("127.0.0.1", port)).unwrap();
        connection.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        write!(connection, "GET /api/events?token={token} HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
        let mut reader = BufReader::new(connection);
        let mut line = String::new();
        assert!(reader.read_line(&mut line).unwrap() > 0);
        assert_eq!(line.trim(), "HTTP/1.1 200 OK");
        let mut read_note = || {
            loop {
                line.clear();
                assert!(reader.read_line(&mut line).unwrap() > 0, "SSE ended before the note");
                if line.trim() == "event: note" {
                    line.clear();
                    reader.read_line(&mut line).unwrap();
                    break serde_json::from_str::<SharedNote>(line.strip_prefix("data: ").unwrap()).unwrap();
                }
            }
        };
        assert_eq!(read_note(), first);
        let private = manager.send_note(Some("tablet".into()), "Private".into()).unwrap();
        let broadcast = manager.send_note(None, "https://example.com/\nSecond line".into()).unwrap();
        assert_eq!(broadcast.from_device, local_device_name());
        assert_eq!(broadcast.direction, "pc-to-device");
        assert_eq!(read_note(), broadcast);

        let phone = json_body(&notes_response(port, &token));
        let tablet = json_body(&notes_response(port, &other_token));
        assert_eq!(phone["notes"], serde_json::json!([broadcast, first]));
        assert_eq!(tablet["notes"], serde_json::json!([broadcast, private]));
        manager.stop_server().unwrap();
    }

    #[test]
    fn note_history_keeps_only_the_last_thirty_recent_entries() {
        let dir = tempfile::tempdir().unwrap();
        let manager = ShareManager::new(dir.path());
        let mut state = manager.inner.lock().unwrap();
        for index in 0..=MAX_NOTES {
            state.store_note(SharedNote {
                id: index.to_string(),
                text: format!("Nota {index}"),
                from_device: "PC".into(),
                device_id: None,
                direction: "pc-to-device".into(),
                created_at_ms: now_ms(),
            });
        }
        assert_eq!(state.notes.len(), MAX_NOTES);
        assert_eq!(state.notes.front().unwrap().id, "1");
        state.notes.front_mut().unwrap().created_at_ms = now_ms() - NOTE_TTL_MS - 1;
        drop(state);
        let notes = manager.get_notes().unwrap();
        assert_eq!(notes.len(), MAX_NOTES - 1);
        assert_eq!(notes[0].id, MAX_NOTES.to_string());
    }

    fn http_request(port: u16, raw: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        s.set_read_timeout(Some(Duration::from_secs(3))).ok();
        s.write_all(raw.as_bytes()).expect("write");
        let mut resp = String::new();
        let _ = s.read_to_string(&mut resp);
        resp
    }

    #[test]
    fn recepciones_concurrentes_conservan_todos_los_archivos() {
        let directory = tempfile::tempdir().unwrap();
        let name = sanitize_received_filename(&format!("{}.pdf", "é".repeat(150)));
        let stem = truncate_utf8(name.strip_suffix(".pdf").unwrap(), MAX_RECEIVED_NAME_BYTES - 4);
        let occupied = directory.path().join(format!("{stem}.pdf"));
        std::fs::write(&occupied, b"anterior").unwrap();
        let barrier = std::sync::Barrier::new(2);

        let stored = std::thread::scope(|scope| {
            let uploads: Vec<_> = [b"primero".as_slice(), b"segundo".as_slice()]
                .into_iter()
                .map(|contents| {
                    let directory = directory.path();
                    let name = &name;
                    let barrier = &barrier;
                    scope.spawn(move || {
                        let mut temporary = tempfile::NamedTempFile::new_in(directory).unwrap();
                        temporary.write_all(contents).unwrap();
                        barrier.wait();
                        (publish_received(temporary, directory, name).unwrap(), contents)
                    })
                })
                .collect();
            uploads.into_iter().map(|upload| upload.join().unwrap()).collect::<Vec<_>>()
        });

        assert_ne!(stored[0].0, stored[1].0);
        for (path, contents) in stored {
            assert_eq!(std::fs::read(&path).unwrap(), contents);
            assert!(path.file_name().unwrap().to_str().unwrap().len() <= MAX_RECEIVED_NAME_BYTES);
            assert_eq!(path.extension().unwrap(), "pdf");
        }
        assert_eq!(std::fs::read(occupied).unwrap(), b"anterior");
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 3);
    }

    #[cfg(unix)]
    #[test]
    fn dispositivos_privados_y_mutaciones_revertidas_si_falla_el_guardado() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().unwrap();
        let manager = ShareManager::new(directory.path());
        add_test_device(&manager, "tablet");
        manager.rename_device("tablet", "Guardado").unwrap();
        let path = directory.path().join("share-devices.json");
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);

        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(load_devices(&path).unwrap()[0].name, "Guardado");
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);

        let invalid_path = directory.path().join("es-directorio");
        std::fs::create_dir(&invalid_path).unwrap();
        manager.inner.lock().unwrap().devices_path = invalid_path;
        assert!(manager.rename_device("tablet", "No guardado").is_err());
        assert!(manager.remove_device("tablet").is_err());
        let state = manager.inner.lock().unwrap();
        assert_eq!(state.devices.len(), 1);
        assert_eq!(state.devices[0].name, "Guardado");
    }

    #[test]
    fn on_demand_pair_send_and_download_flow() {
        let dir = tempfile::tempdir().unwrap();
        let sample = dir.path().join("hola.txt");
        std::fs::write(&sample, b"contenido-de-prueba").unwrap();

        let mgr = ShareManager::new(dir.path());
        assert!(!mgr.get_status().unwrap().running);

        let st = mgr.start_pairing().unwrap();
        assert!(st.running);
        let pair_url = st.pair_url.unwrap();
        let pair_token = pair_url.split("pair=").nth(1).unwrap().to_string();

        let body = serde_json::json!({ "pairToken": pair_token, "deviceName": "Mi Tablet" }).to_string();
        let req = format!(
            "POST /api/pair HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        );
        let resp = http_request(st.port, &req);
        assert!(resp.starts_with("HTTP/1.1 200 OK"), "resp={resp}");
        let json_part = resp.split("\r\n\r\n").nth(1).unwrap();
        let paired: serde_json::Value = serde_json::from_str(json_part).unwrap();
        let device_id = paired["deviceId"].as_str().unwrap().to_string();
        let device_token = paired["token"].as_str().unwrap().to_string();

        // Enviar archivo
        let sent = mgr.send_file(&device_id, sample.to_str().unwrap()).unwrap();
        assert_eq!(sent.device_name, "Mi Tablet");

        // Descargar archivo con token válido
        let dl_req = format!(
            "GET /api/download/{}?token={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
            sent.transfer_id, device_token
        );
        let dl_resp = http_request(st.port, &dl_req);
        assert!(dl_resp.starts_with("HTTP/1.1 200 OK"), "dl_resp={dl_resp}");
        assert!(dl_resp.ends_with("contenido-de-prueba"));

        // Rechazar token inválido
        let bad_req = format!(
            "GET /api/download/{}?token=invalido HTTP/1.1\r\nHost: localhost\r\n\r\n",
            sent.transfer_id
        );
        let bad_resp = http_request(st.port, &bad_req);
        assert!(bad_resp.starts_with("HTTP/1.1 401"));

        // QR rápido
        let qr = mgr.create_quick_qr(sample.to_str().unwrap()).unwrap();
        let qpath = qr.url.split(&format!(":{}", st.port)).nth(1).unwrap();
        let q_resp = http_request(st.port, &format!("GET {qpath} HTTP/1.1\r\nHost: localhost\r\n\r\n"));
        assert!(q_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(q_resp.ends_with("contenido-de-prueba"));

        // Subida bidireccional (Móvil -> PC) con callback de apertura
        let received: Arc<Mutex<Option<(PathBuf, String)>>> = Arc::new(Mutex::new(None));
        let recv_clone = Arc::clone(&received);
        mgr.set_on_file_received(Arc::new(move |p, dev| {
            *recv_clone.lock().unwrap() = Some((p, dev));
        }));

        let up_body = "nota-desde-el-movil";
        let up_req = format!(
            "POST /api/upload?token={}&name=nota%20movil.txt HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n{}",
            device_token,
            up_body.len(),
            up_body
        );
        let up_resp = http_request(st.port, &up_req);
        assert!(up_resp.starts_with("HTTP/1.1 200 OK"), "up_resp={up_resp}");
        let (saved_path, from_dev) = received.lock().unwrap().clone().expect("callback fired");
        assert_eq!(from_dev, "Mi Tablet");
        assert_eq!(std::fs::read_to_string(&saved_path).unwrap(), up_body);

        // Rechazar subida sin token válido
        let bad_up = format!(
            "POST /api/upload?token=malo&name=x.txt HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n\r\nhi"
        );
        let bad_up_resp = http_request(st.port, &bad_up);
        assert!(bad_up_resp.starts_with("HTTP/1.1 401"));

        let stopped = mgr.stop_server().unwrap();
        assert!(!stopped.running);
    }
}
