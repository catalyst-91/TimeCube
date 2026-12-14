use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::Cursor,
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
}

type Feed = Arc<Mutex<Option<(Snapshot, Instant)>>>;

struct NetworkDisplay {
    server: Arc<Server>,
    worker: Option<JoinHandle<()>>,
    feed: Feed,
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
pub struct DisplayState(Mutex<Option<NetworkDisplay>>);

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
    let feed = Feed::default();
    let worker_server = Arc::clone(&server);
    let worker_feed = Arc::clone(&feed);
    let worker = thread::Builder::new()
        .name("confidence-display".into())
        .spawn(move || {
            while let Ok(request) = worker_server.recv() {
                let reply = route(request.method(), request.url(), &worker_feed);
                let _ = request.respond(reply);
            }
        })
        .map_err(|error| error.to_string())?;
    *active = Some(NetworkDisplay {
        server,
        worker: Some(worker),
        feed,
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
    let active = state.0.lock().map_err(|error| error.to_string())?;
    if let Some(display) = active.as_ref() {
        *display.feed.lock().map_err(|error| error.to_string())? = Some((snapshot, Instant::now()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_feed_is_read_only_and_reports_stale() {
        let feed = Feed::default();
        assert_eq!(route(&Method::Get, "/api/state", &feed).status_code(), StatusCode(200));
        assert_eq!(route(&Method::Post, "/api/state", &feed).status_code(), StatusCode(405));
        assert_eq!(route(&Method::Get, "/", &feed).status_code(), StatusCode(404));
        *feed.lock().unwrap() = Some((
            Snapshot { current: "Doors".into(), next: String::new(), remaining: 5000.0, running: true, messages: BTreeMap::new() },
            Instant::now() - Duration::from_secs(4),
        ));
        let stale: serde_json::Value = serde_json::from_slice(&current_state(&feed)).unwrap();
        assert_eq!(stale["status"], "stale");
        assert_eq!(stale["remaining"], 1500.0);
    }
}
