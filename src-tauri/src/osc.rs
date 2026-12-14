use rosc::{decoder, encoder, OscBundle, OscMessage, OscPacket, OscType};
use std::{
    io::ErrorKind,
    net::{SocketAddr, UdpSocket},
    sync::Mutex,
};
use tauri::State;

struct Connection {
    socket: UdpSocket,
    feedback: SocketAddr,
}

#[derive(Default)]
pub struct OscState(Mutex<Option<Connection>>);

fn transport(packet: &[u8]) -> Option<&'static str> {
    let (remaining, OscPacket::Message(message)) = decoder::decode_udp(packet).ok()? else {
        return None;
    };
    if !remaining.is_empty() {
        return None;
    }
    if !matches!(message.args.as_slice(), [] | [OscType::Int(1)] | [OscType::Bool(true)]) {
        return None;
    }
    match message.addr.as_str() {
        "/timecube/start" => Some("start"),
        "/timecube/hold" => Some("hold"),
        "/timecube/finish" => Some("next"),
        _ => None,
    }
}

#[tauri::command]
pub fn start_osc(
    state: State<'_, OscState>,
    listen: String,
    feedback: String,
) -> Result<(), String> {
    let listen: SocketAddr = listen.parse().map_err(|_| "Invalid listen IP address or port")?;
    let feedback: SocketAddr = feedback.parse().map_err(|_| "Invalid feedback IP address or port")?;
    if listen.port() == 0 || feedback.port() == 0 ||
        feedback.ip().is_unspecified() || feedback.ip().is_multicast() ||
        listen.is_ipv4() != feedback.is_ipv4() {
        return Err("Use a nonzero port and a unicast feedback address of the same IP family".into());
    }
    let mut osc = state.0.lock().map_err(|error| error.to_string())?;
    if osc.is_some() {
        return Err("Stop OSC before changing its connection settings".into());
    }
    let socket = UdpSocket::bind(listen).map_err(|error| error.to_string())?;
    socket.set_nonblocking(true).map_err(|error| error.to_string())?;
    *osc = Some(Connection { socket, feedback });
    Ok(())
}

#[tauri::command]
pub fn stop_osc(state: State<'_, OscState>) -> Result<(), String> {
    state.0.lock().map_err(|error| error.to_string())?.take();
    Ok(())
}

#[tauri::command]
pub fn poll_osc(
    state: State<'_, OscState>,
    remaining: f64,
    running: bool,
    cue: String,
) -> Result<Vec<&'static str>, String> {
    let osc = state.0.lock().map_err(|error| error.to_string())?;
    let Some(connection) = osc.as_ref() else { return Ok(Vec::new()) };
    let mut commands = Vec::new();
    let mut buffer = [0; 1536];
    for _ in 0..64 {
        match connection.socket.recv_from(&mut buffer) {
            Ok((length, sender)) if sender.ip() == connection.feedback.ip() && length < buffer.len() => {
                if let Some(command) = transport(&buffer[..length]) {
                    commands.push(command);
                }
            }
            Ok(_) => {}
            Err(error) if error.kind() == ErrorKind::WouldBlock => break,
            Err(error) if error.kind() == ErrorKind::ConnectionReset => break,
            Err(error) => return Err(error.to_string()),
        }
    }
    let message = |address: &str, value| OscPacket::Message(OscMessage {
        addr: format!("/timecube/status/{address}"),
        args: vec![value],
    });
    let packet = OscPacket::Bundle(OscBundle {
        timetag: (0, 1).into(),
        content: vec![
            message("remaining_ms", OscType::Int(remaining.round() as i32)),
            message("running", OscType::Int(i32::from(running))),
            message("cue", OscType::String(cue.chars().take(120).collect())),
        ],
    });
    let bytes = encoder::encode(&packet).map_err(|error| error.to_string())?;
    // Feedback is best-effort UDP. A missing receiver must not block live commands.
    let _ = connection.socket.send_to(&bytes, connection.feedback);
    Ok(commands)
}

#[tauri::command]
pub fn send_osc_cue(state: State<'_, OscState>, address: String) -> Result<(), String> {
    let suffix = address.strip_prefix('/').ok_or("OSC address must start with /")?;
    if suffix.is_empty() || suffix.len() > 95 || !suffix.bytes().all(|byte|
        byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'/' | b'-')) {
        return Err("Invalid OSC cue address".into());
    }
    let osc = state.0.lock().map_err(|error| error.to_string())?;
    let connection = osc.as_ref().ok_or("OSC is stopped")?;
    let packet = OscPacket::Message(OscMessage { addr: address, args: Vec::new() });
    let bytes = encoder::encode(&packet).map_err(|error| error.to_string())?;
    connection.socket.send_to(&bytes, connection.feedback).map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_supported_press_commands() {
        let encode = |addr: &str, args| encoder::encode(&OscPacket::Message(OscMessage {
            addr: addr.into(),
            args,
        })).unwrap();
        assert_eq!(transport(&encode("/timecube/start", vec![])), Some("start"));
        assert_eq!(transport(&encode("/timecube/hold", vec![OscType::Int(1)])), Some("hold"));
        assert_eq!(transport(&encode("/timecube/finish", vec![OscType::Int(0)])), None);
        assert_eq!(transport(&encode("/other/finish", vec![])), None);
        assert_eq!(transport(b"/timecube/finish"), None);
    }
}
