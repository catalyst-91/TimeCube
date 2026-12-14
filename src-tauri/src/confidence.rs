use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::Cursor,
    net::SocketAddr,
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use tauri::State;
use tiny_http::{Header, Method, Response, Server, StatusCode};

const STALE_AFTER: Duration = Duration::from_millis(3500);

#[derive(Clone, Deserialize, Serialize)]
pub struct Snapshot {
    current: String,
    next: String,
    remaining: f64,
    running: bool,
    #[serde(default)]
    messages: BTreeMap<String, String>,
    #[serde(default)]
    outputs: BTreeMap<String, OutputProfile>,
}

#[derive(Clone, Deserialize, Serialize)]
struct OutputProfile {
    audience: String,
    layout: String,
    size: u16,
}

type Feed = Arc<Mutex<Option<(Snapshot, Instant)>>>;
type Replication = Arc<Mutex<Option<PublishedCheckpoint>>>;
const CHECKPOINT_LIMIT: usize = 8 * 1024 * 1024;

struct PublishedCheckpoint {
    key: String,
    checkpoint: Option<(String, Instant)>,
}

struct NetworkDisplay {
    server: Arc<Server>,
    worker: Option<JoinHandle<()>>,
    replication: Replication,
}

impl Drop for NetworkDisplay {
    fn drop(&mut self) {
        self.server.unblock();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[derive(Default)]
pub struct DisplayState(Mutex<Option<NetworkDisplay>>, Feed);

fn response(status: u16, mime: &str, body: Vec<u8>) -> Response<Cursor<Vec<u8>>> {
    Response::from_data(body)
        .with_status_code(StatusCode(status))
        .with_header(Header::from_bytes("Content-Type", mime).unwrap())
        .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
        .with_header(Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap())
        .with_header(
            Header::from_bytes(
                "Content-Security-Policy",
                "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            )
            .unwrap(),
        )
}

fn current_state(feed: &Feed) -> Vec<u8> {
    let Some((mut snapshot, received)) = feed.lock().ok().and_then(|value| value.clone()) else {
        return br#"{"status":"waiting"}"#.to_vec();
    };
    let age = received.elapsed();
    if snapshot.running {
        snapshot.remaining -= age.min(STALE_AFTER).as_secs_f64() * 1000.0;
    }
    let status = if age >= STALE_AFTER { "stale" } else { "live" };
    serde_json::to_vec(&serde_json::json!({
        "status": status,
        "current": snapshot.current,
        "next": snapshot.next,
        "running": snapshot.running,
        "messages": snapshot.messages,
        "outputs": snapshot.outputs,
        "remaining": snapshot.remaining,
    }))
    .unwrap_or_else(|_| br#"{"status":"waiting"}"#.to_vec())
}

fn route(method: &Method, path: &str, feed: &Feed) -> Response<Cursor<Vec<u8>>> {
    if method != &Method::Get {
        return response(405, "text/plain", b"Read-only display".to_vec());
    }
    match path {
        "/display" => response(
            200,
            "text/html; charset=utf-8",
            include_bytes!("../../ui/display.html").to_vec(),
        ),
        "/display.js" => response(
            200,
            "text/javascript; charset=utf-8",
            include_bytes!("../../ui/display.js").to_vec(),
        ),
        "/style.css" => response(
            200,
            "text/css; charset=utf-8",
            include_bytes!("../../ui/style.css").to_vec(),
        ),
        "/api/state" => response(200, "application/json", current_state(feed)),
        _ => response(404, "text/plain", b"Not found".to_vec()),
    }
}

#[tauri::command]
pub fn start_confidence(state: State<'_, DisplayState>, lan: bool) -> Result<String, String> {
    let mut active = state.0.lock().map_err(|error| error.to_string())?;
    if active.is_some() {
        return Err("Stop the current display before changing its network settings.".into());
    }
    let address = if lan { "0.0.0.0:3210" } else { "127.0.0.1:3210" };
    let server = Arc::new(Server::http(address).map_err(|error| error.to_string())?);
    let feed = Arc::clone(&state.1);
    let replication = Replication::default();
    let worker_server = Arc::clone(&server);
    let worker_feed = Arc::clone(&feed);
    let worker_replication = Arc::clone(&replication);
    let worker = thread::Builder::new()
        .name("confidence-display".into())
        .spawn(move || {
            while let Ok(request) = worker_server.recv() {
                let reply = if request.method() == &Method::Get && request.url() == "/api/checkpoint" {
                    let authorization = request.headers().iter()
                        .find(|header| header.field.equiv("Authorization"))
                        .map(|header| header.value.as_str());
                    checkpoint_response(&worker_replication, authorization)
                } else {
                    route(request.method(), request.url(), &worker_feed)
                };
                let _ = request.respond(reply);
            }
        })
        .map_err(|error| error.to_string())?;
    *active = Some(NetworkDisplay {
        server,
        worker: Some(worker),
        replication,
    });
    Ok("http://127.0.0.1:3210/display".into())
}

#[tauri::command]
pub fn stop_confidence(state: State<'_, DisplayState>) -> Result<(), String> {
    let display = state.0.lock().map_err(|error| error.to_string())?.take();
    drop(display);
    Ok(())
}

#[tauri::command]
pub fn publish_confidence(state: State<'_, DisplayState>, snapshot: Snapshot) -> Result<(), String> {
    if snapshot.current.len() > 1200 || snapshot.next.len() > 1200 || !snapshot.remaining.is_finite() {
        return Err("Invalid confidence snapshot".into());
    }
    if snapshot.messages.iter().any(|(target, message)| {
        !matches!(target.as_str(), "all" | "presenter" | "green-room" | "stage") || message.len() > 640
    }) {
        return Err("Invalid confidence message".into());
    }
    if snapshot.outputs.len() > 12 || snapshot.outputs.iter().any(|(id, profile)| {
        id.is_empty() || id.len() > 5 || !id.bytes().all(|byte| byte.is_ascii_digit()) ||
            !matches!(profile.audience.as_str(), "presenter" | "green-room" | "stage") ||
            !matches!(profile.layout.as_str(), "countdown" | "split" | "clock" | "analog" | "split-analog") ||
            !(60..=120).contains(&profile.size)
    }) {
        return Err("Invalid output profile".into());
    }
    *state.1.lock().map_err(|error| error.to_string())? = Some((snapshot, Instant::now()));
    Ok(())
}

#[tauri::command]
pub fn read_local_confidence(state: State<'_, DisplayState>) -> Result<serde_json::Value, String> {
    serde_json::from_slice(&current_state(&state.1)).map_err(|error| error.to_string())
}

fn checkpoint_response(replication: &Replication, authorization: Option<&str>) -> Response<Cursor<Vec<u8>>> {
    let published = replication.lock().ok();
    let Some(published) = published.as_ref().and_then(|item| item.as_ref()) else {
        return response(404, "text/plain", b"Replication is disabled".to_vec());
    };
    let supplied = authorization.and_then(|header| header.strip_prefix("Bearer "));
    if supplied != Some(published.key.as_str()) {
        return response(403, "text/plain", b"Invalid standby key".to_vec());
    }
    let Some((payload, timestamp)) = published.checkpoint.as_ref() else {
        return response(503, "text/plain", b"Waiting for a checkpoint".to_vec());
    };
    if timestamp.elapsed() > Duration::from_secs(6) {
        return response(503, "text/plain", b"Primary checkpoint is stale".to_vec());
    }
    response(200, "application/json", payload.as_bytes().to_vec())
}

#[tauri::command]
pub fn enable_replication(state: State<'_, DisplayState>) -> Result<String, String> {
    let display = state.0.lock().map_err(|error| error.to_string())?;
    let server = display.as_ref().ok_or("Start the confidence display feed first")?;
    let mut bytes = [0_u8; 24];
    OsRng.try_fill_bytes(&mut bytes).map_err(|error| error.to_string())?;
    let key: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    *server.replication.lock().map_err(|error| error.to_string())? =
        Some(PublishedCheckpoint { key: key.clone(), checkpoint: None });
    Ok(key)
}

#[tauri::command]
pub fn disable_replication(state: State<'_, DisplayState>) -> Result<(), String> {
    let display = state.0.lock().map_err(|error| error.to_string())?;
    if let Some(server) = display.as_ref() {
        *server.replication.lock().map_err(|error| error.to_string())? = None;
    }
    Ok(())
}

#[tauri::command]
pub fn publish_checkpoint(state: State<'_, DisplayState>, payload: String) -> Result<(), String> {
    if payload.len() > CHECKPOINT_LIMIT { return Err("Checkpoint exceeds the storage limit".into()); }
    let display = state.0.lock().map_err(|error| error.to_string())?;
    let display = display.as_ref().ok_or("Display feed is stopped")?;
    let mut replication = display.replication.lock().map_err(|error| error.to_string())?;
    let published = replication.as_mut().ok_or("Replication is disabled")?;
    published.checkpoint = Some((payload, Instant::now()));
    Ok(())
}

#[tauri::command]
pub async fn pull_checkpoint(address: String, key: String) -> Result<String, String> {
    let address: SocketAddr = address.parse().map_err(|_| "Enter the primary IP address and port")?;
    if !address.ip().is_loopback() && !matches!(address.ip(), std::net::IpAddr::V4(ip) if ip.is_private() || ip.is_link_local()) {
        return Err("Use a private IPv4 address for the primary".into());
    }
    if key.len() != 48 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Invalid standby key format".into());
    }
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|error| error.to_string())?;
    let mut response = client.get(format!("http://{address}/api/checkpoint"))
        .bearer_auth(key).send().await.map_err(|_| "Primary is unreachable or did not respond")?
        .error_for_status().map_err(|error| format!("Primary checkpoint unavailable. {}", error.status().map(|status| status.to_string()).unwrap_or_default()))?;
    let mut payload = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Could not read primary checkpoint")? {
        if payload.len() + chunk.len() > CHECKPOINT_LIMIT { return Err("Primary checkpoint is too large".into()); }
        payload.extend_from_slice(&chunk);
    }
    String::from_utf8(payload).map_err(|_| "Primary returned an invalid checkpoint".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkpoint_requires_the_standby_key_and_a_fresh_publish() {
        let replication = Replication::default();
        assert_eq!(checkpoint_response(&replication, None).status_code(), StatusCode(404));
        *replication.lock().unwrap() = Some(PublishedCheckpoint {
            key: "example".into(),
            checkpoint: Some(("{}".into(), Instant::now())),
        });
        assert_eq!(checkpoint_response(&replication, None).status_code(), StatusCode(403));
        assert_eq!(checkpoint_response(&replication, Some("Bearer example")).status_code(), StatusCode(200));
    }

    #[test]
    fn display_feed_is_read_only_and_reports_stale() {
        let feed = Feed::default();
        assert_eq!(route(&Method::Get, "/api/state", &feed).status_code(), StatusCode(200));
        assert_eq!(route(&Method::Post, "/api/state", &feed).status_code(), StatusCode(405));
        assert_eq!(route(&Method::Get, "/", &feed).status_code(), StatusCode(404));
        *feed.lock().unwrap() = Some((
            Snapshot { current: "Doors".into(), next: String::new(), remaining: 5000.0, running: true, messages: BTreeMap::new(), outputs: BTreeMap::new() },
            Instant::now() - Duration::from_secs(4),
        ));
        let stale: serde_json::Value = serde_json::from_slice(&current_state(&feed)).unwrap();
        assert_eq!(stale["status"], "stale");
        assert_eq!(stale["remaining"], 1500.0);
    }
}
