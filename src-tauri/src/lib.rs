use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{Manager, RunEvent};

struct BackendState {
    backend_url: Mutex<String>,
    db_path: PathBuf,
    data_dir: PathBuf,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    version: String,
    db_path: String,
    data_dir: String,
}

#[tauri::command]
fn get_backend_url(state: tauri::State<'_, BackendState>) -> Result<String, String> {
    let url = state
        .backend_url
        .lock()
        .map_err(|_| "Verrou interne backend inaccessible.".to_string())?
        .clone();
    if url.is_empty() {
        Err("Le serveur local SQLite n'est pas encore prêt.".to_string())
    } else {
        Ok(url)
    }
}

#[tauri::command]
fn get_desktop_info(app: tauri::AppHandle, state: tauri::State<'_, BackendState>) -> DesktopInfo {
    DesktopInfo {
        version: app.package_info().version.to_string(),
        db_path: state.db_path.to_string_lossy().to_string(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
    }
}

fn resolve_server_dir(resource_dir: &Path) -> Option<PathBuf> {
    let nested = resource_dir.join("resources").join("server");
    if nested.join("server.mjs").exists() {
        return Some(nested);
    }
    let direct = resource_dir.join("server");
    if direct.join("server.mjs").exists() {
        return Some(direct);
    }
    None
}

fn spawn_sqlite_backend(resource_dir: &Path, db_path: &Path) -> Result<(Child, String), String> {
    let server_dir = resolve_server_dir(resource_dir).ok_or_else(|| {
        format!(
            "Serveur embarqué introuvable dans {}",
            resource_dir.display()
        )
    })?;
    let entry = server_dir.join("server.mjs");

    let node_bin = if cfg!(target_os = "windows") {
        let bundled = server_dir.join("node.exe");
        if bundled.exists() {
            bundled
        } else {
            PathBuf::from("node.exe")
        }
    } else {
        let bundled = server_dir.join("node");
        if bundled.exists() {
            bundled
        } else {
            PathBuf::from("node")
        }
    };

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&entry)
        .current_dir(&server_dir)
        .env("NODE_ENV", "production")
        .env("PORT", "0")
        .env("ACADEMIA_TAURI_SIDECAR", "true")
        .env("ACADEMIA_DESKTOP_TAURI", "true")
        .env("LOCAL_SINGLE_PC_MODE", "true")
        .env("SQLITE_DB_PATH", db_path.to_string_lossy().to_string())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());

    let mut child = cmd.spawn().map_err(|err| {
        format!(
            "Impossible de démarrer le moteur Node.js ({}): {}",
            node_bin.display(),
            err
        )
    })?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Flux stdout du serveur local indisponible.".to_string())?;

    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if let Some(url) = line.strip_prefix("ACADEMIA_SERVER_READY=") {
                let _ = tx.send(url.trim().to_string());
            }
        }
    });

    match rx.recv_timeout(Duration::from_secs(15)) {
        Ok(url) if !url.is_empty() => Ok((child, url)),
        Ok(_) => {
            let _ = child.kill();
            let _ = child.wait();
            Err("URL du serveur local SQLite invalide.".to_string())
        }
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            Err("Délai d'attente dépassé lors du démarrage du serveur local SQLite.".to_string())
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Dossier de données introuvable: {e}"))?;
            std::fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("academia.db");

            if cfg!(debug_assertions) {
                app.manage(BackendState {
                    backend_url: Mutex::new("http://127.0.0.1:3000".to_string()),
                    db_path,
                    data_dir,
                    child: Mutex::new(None),
                });
            } else {
                let resource_dir = app
                    .path()
                    .resource_dir()
                    .map_err(|e| format!("Dossier ressources introuvable: {e}"))?;
                let (child, url) = spawn_sqlite_backend(&resource_dir, &db_path)?;
                app.manage(BackendState {
                    backend_url: Mutex::new(url),
                    db_path,
                    data_dir,
                    child: Mutex::new(Some(child)),
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_backend_url, get_desktop_info])
        .build(tauri::generate_context!())
        .expect("Erreur lors de l'initialisation de l'application Académia");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<BackendState>();
            if let Ok(mut guard) = state.child.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            };
        }
    });
}
