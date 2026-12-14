use serde::Serialize;
use std::{
    net::{Ipv4Addr, UdpSocket},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::State;

// TimeMachines Locator Protocol API 2.3, sections 1.1.1 and 1.2.4–1.2.6.
const PORT: u16 = 7372;
const QUERY: [u8; 3] = [0xA1, 0x04, 0xB2];
const DOWN_MODE: u8 = 2;

#[derive(Default)]
pub struct ClockState(Arc<Mutex<Option<UdpSocket>>>);

#[derive(Debug, Serialize)]
pub struct ClockStatus {
    name: String,
    firmware: String,
    seconds: u32,
    running: bool,
    mode: u8,
}

fn device_status(bytes: &[u8]) -> Result<ClockStatus, String> {
    if bytes.len() != 40 || !(1..=3).contains(&bytes[0]) {
        return Err("Unrecognized TimeMachines clock reply".into());
    }
    let minimum = if bytes[0] == 2 { (3, 4) } else { (5, 4) };
    if (bytes[11], bytes[12]) < minimum {
        return Err("TimeMachines clock firmware is older than the documented API target".into());
    }
    let name_end = bytes[24..].iter().position(|&byte| byte == 0).unwrap_or(16);
    Ok(ClockStatus {
        name: String::from_utf8_lossy(&bytes[24..24 + name_end]).into_owned(),
        firmware: format!("{}.{}", bytes[11], bytes[12]),
        seconds: u32::from(bytes[15]) * 3600 + u32::from(bytes[16]) * 60 + u32::from(bytes[17]),
        running: bytes[19] & 0x40 != 0,
        mode: bytes[19] & 7,
    })
}

fn timer_packet(command: u8, seconds: u32) -> [u8; 10] {
    [
        command, 1, (seconds / 3600) as u8, (seconds / 60 % 60) as u8,
        (seconds % 60) as u8, 0, 0, 0, 0, 0,
    ]
}

fn exchange(socket: &UdpSocket, packet: &[u8]) -> Result<Vec<u8>, String> {
    socket.send(packet).map_err(|error| error.to_string())?;
    let mut buffer = [0; 80];
    let count = socket.recv(&mut buffer).map_err(|_| "No response from the TimeMachines clock")?;
    Ok(buffer[..count].to_vec())
}

fn acknowledge(socket: &UdpSocket, packet: &[u8]) -> Result<(), String> {
    if exchange(socket, packet)? == b"A" {
        Ok(())
    } else {
        Err("Clock command was not acknowledged".into())
    }
}

fn synchronize(socket: &UdpSocket, seconds: u32, running: bool) -> Result<ClockStatus, String> {
    let mut status = device_status(&exchange(socket, &QUERY)?)?;
    let running = running && seconds > 0;
    let tolerance = if running { 2 } else { 0 };
    if status.mode != DOWN_MODE || status.seconds.abs_diff(seconds) > tolerance {
        if status.mode == DOWN_MODE && status.running {
            acknowledge(socket, &[0xA6, 0, 0])?;
        }
        let command = if status.mode == DOWN_MODE { 0xA7 } else { 0xA5 };
        acknowledge(socket, &timer_packet(command, seconds))?;
        status = device_status(&exchange(socket, &QUERY)?)?;
    }
    if status.running != running {
        acknowledge(socket, &[0xA6, u8::from(running), 0])?;
        status = device_status(&exchange(socket, &QUERY)?)?;
    }
    if status.running != running || status.mode != DOWN_MODE || status.seconds.abs_diff(seconds) > tolerance + 1 {
        return Err("Clock did not confirm the requested countdown state".into());
    }
    Ok(status)
}

#[tauri::command]
pub async fn connect_hardware_clock(state: State<'_, ClockState>, address: String) -> Result<ClockStatus, String> {
    let address: Ipv4Addr = address.parse().map_err(|_| "Enter a TimeMachines clock IPv4 address")?;
    if !address.is_private() && !address.is_link_local() {
        return Err("Use a private address on the show network".into());
    }
    let shared = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut connection = shared.lock().map_err(|error| error.to_string())?;
        let socket = UdpSocket::bind("0.0.0.0:0").map_err(|error| error.to_string())?;
        socket.connect((address, PORT)).map_err(|error| error.to_string())?;
        let timeout = Some(Duration::from_millis(400));
        socket.set_read_timeout(timeout).map_err(|error| error.to_string())?;
        socket.set_write_timeout(timeout).map_err(|error| error.to_string())?;
        let status = device_status(&exchange(&socket, &QUERY)?)?;
        *connection = Some(socket);
        Ok(status)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn sync_hardware_clock(
    state: State<'_, ClockState>, remaining: f64, running: bool,
) -> Result<ClockStatus, String> {
    if !remaining.is_finite() { return Err("The countdown time is unavailable".into()); }
    let shared = Arc::clone(&state.0);
    let seconds = (remaining / 1000.0).ceil().clamp(0.0, 23.0 * 3600.0 + 3599.0) as u32;
    tauri::async_runtime::spawn_blocking(move || {
        let connection = shared.lock().map_err(|error| error.to_string())?;
        let socket = connection.as_ref().ok_or("Hardware output is disconnected")?;
        synchronize(socket, seconds, running)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn disconnect_hardware_clock(state: State<'_, ClockState>) -> Result<(), String> {
    let shared = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let socket = shared.lock().map_err(|error| error.to_string())?.take();
        if let Some(socket) = socket {
            let status = device_status(&exchange(&socket, &QUERY)?)?;
            if status.mode == DOWN_MODE && status.running {
                acknowledge(&socket, &[0xA6, 0, 0])?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn time_machine_format_matches_locator_and_down_timer_spec() {
        assert_eq!(timer_packet(0xA5, 3723), [0xA5, 1, 1, 2, 3, 0, 0, 0, 0, 0]);
        let mut packet = [0; 40];
        packet[0] = 1;
        packet[11] = 5;
        packet[12] = 4;
        packet[16] = 2;
        packet[17] = 30;
        packet[19] = 0x42;
        packet[24..28].copy_from_slice(b"Test");
        let result = device_status(&packet).unwrap();
        assert_eq!(result.seconds, 150);
        assert_eq!(result.name, "Test");
        assert_eq!(result.mode, DOWN_MODE);
        assert!(result.running);
        packet[0] = 5;
        assert!(device_status(&packet).is_err());
    }
}
