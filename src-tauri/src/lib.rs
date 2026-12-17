use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;

// True if `text` looks like `pattern`, where each '0' in the pattern is a digit.
fn matches_pattern(text: &str, pattern: &str) -> bool {
    text.len() == pattern.len()
        && text.bytes().zip(pattern.bytes()).all(|(c, p)| {
            if p == b'0' {
                c.is_ascii_digit()
            } else {
                c == p
            }
        })
}

const STAMP: &str = "0000-00-00 00-00-00";

// True only for names the app itself writes, e.g.
// "2026-11-29 06-25-19 Auto backup.db" or "... Manual backup.db".
fn is_backup_name(name: &str) -> bool {
    ["Auto", "Manual"].iter().any(|kind| {
        name.strip_suffix(&format!(" {kind} backup.db"))
            .is_some_and(|stamp| matches_pattern(stamp, STAMP))
    })
}

// The date and time that lead a backup's name, which sorts oldest to newest.
fn backup_stamp(name: &str) -> &str {
    name.get(..STAMP.len()).unwrap_or(name)
}

// A backup that was still being made.
fn is_partial_name(name: &str) -> bool {
    name.strip_suffix(".partial").is_some_and(is_backup_name)
}

// The names of the ordinary files in a folder.
fn file_names(folder: &Path) -> Result<Vec<String>, String> {
    Ok(fs::read_dir(folder)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect())
}

// Each Project's folder name ends with this, so renaming a Project can't lose it.
fn folder_tag(id: &str) -> Result<String, String> {
    let short: String = id.chars().take(8).collect();
    if short.is_empty() || !short.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("unexpected Project ID".into());
    }
    Ok(format!(" [{short}]"))
}

fn project_folders(folder: &str, id: &str) -> Result<Vec<PathBuf>, String> {
    let tag = folder_tag(id)?;
    Ok(fs::read_dir(folder)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|entry| entry.file_name().to_string_lossy().ends_with(&tag))
        .map(|entry| entry.path())
        .collect())
}

// True for a folder the app made for a Project's backups: its name ends with
// a tag like " [1a2b3c4d]" and it holds at least one backup.
fn is_backup_folder(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned());
    let tagged = name.is_some_and(|n| {
        let tag: Vec<char> = n.chars().rev().take(11).collect();
        n.chars().count() > 11
            && tag[0] == ']'
            && tag[9] == '['
            && tag[10] == ' '
            && tag[1..9].iter().all(|c| c.is_ascii_alphanumeric() || *c == '-')
    });
    tagged
        && file_names(path)
            .is_ok_and(|names| names.iter().any(|n| is_backup_name(n) || is_partial_name(n)))
}

// If the chosen folder is a Project's backup folder, or inside one, gives the
// folder above the outermost of them instead, so backups never nest.
fn unnested(folder: &str) -> PathBuf {
    let chosen = Path::new(folder);
    let outermost = chosen.ancestors().filter(|p| is_backup_folder(p)).last();
    match outermost.and_then(|p| p.parent()) {
        Some(above) => above.to_path_buf(),
        None => chosen.to_path_buf(),
    }
}

// The folder that a chosen backup folder really means. See `unnested`.
#[tauri::command]
fn backup_root(folder: &str) -> String {
    unnested(folder).to_string_lossy().into_owned()
}

// Finds or makes the Project's backup folder, named after the Project.
#[tauri::command]
// A Project restored from a backup shares the folder of the Project it came
// from (its tag is given as `id`), and leaves its name alone (`rename` false).
fn project_folder(folder: &str, id: &str, name: &str, rename: Option<bool>) -> Result<String, String> {
    let root = unnested(folder);
    let folder = root.to_str().ok_or("unexpected folder name")?;
    // Swap out characters Windows won't allow in a folder name.
    let safe: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*%".contains(c) {
                ' '
            } else {
                c
            }
        })
        .take(60)
        .collect();
    let wanted = Path::new(folder).join(format!("{}{}", safe.trim(), folder_tag(id)?));
    let path = match project_folders(folder, id)?.into_iter().next() {
        // Follow a rename if possible; otherwise keep using the old folder.
        Some(old) if rename == Some(false) => old,
        Some(old) if old != wanted && fs::rename(&old, &wanted).is_err() => old,
        Some(_) => wanted,
        None => {
            fs::create_dir(&wanted).map_err(|e| e.to_string())?;
            wanted
        }
    };
    Ok(path.to_string_lossy().into_owned())
}

// The Project's own backup folder inside `folder`, if it has one yet.
#[tauri::command]
fn find_project_folder(folder: &str, id: &str) -> Result<Option<String>, String> {
    let root = unnested(folder);
    let folder = root.to_str().ok_or("unexpected folder name")?;
    Ok(project_folders(folder, id)?
        .into_iter()
        .next()
        .map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn finish_backup(folder: &str, name: &str) -> Result<(), String> {
    if !is_backup_name(name) {
        return Err("not a backup name".into());
    }
    let folder = Path::new(folder);
    fs::rename(folder.join(format!("{name}.partial")), folder.join(name)).map_err(|e| e.to_string())
}

// Deletes one Project's backups. Only files the app made are removed, and the
// folder goes only if that leaves it empty.
#[tauri::command]
fn delete_project_backups(folder: &str, id: &str) -> Result<(), String> {
    let root = unnested(folder);
    let folder = root.to_str().ok_or("unexpected folder name")?;
    for path in project_folders(folder, id)? {
        for name in file_names(&path)? {
            if is_backup_name(&name) || is_partial_name(&name) {
                fs::remove_file(path.join(name)).map_err(|e| e.to_string())?;
            }
        }
        let images = path.join("images");
        if images.is_dir() {
            for name in file_names(&images)? {
                if is_stored_name(name.strip_suffix(".partial").unwrap_or(&name)) {
                    fs::remove_file(images.join(name)).map_err(|e| e.to_string())?;
                }
            }
            let _ = fs::remove_dir(&images);
        }
        // Fails harmlessly if something else is in there.
        let _ = fs::remove_dir(&path);
    }
    Ok(())
}

// True for a backup made with "Create a backup".
fn is_manual_name(name: &str) -> bool {
    is_backup_name(name) && name.ends_with(" Manual backup.db")
}

// Removes all but the newest `keep` backups, and returns those kept. The newest
// manual backup is never removed, however many automatic ones come after it, so
// it is kept as well as the `keep`. Other files are left alone.
#[tauri::command]
fn prune_backups(folder: &str, keep: usize) -> Result<Vec<String>, String> {
    let all = file_names(Path::new(folder))?;
    for name in all.iter().filter(|name| is_partial_name(name)) {
        fs::remove_file(Path::new(folder).join(name)).map_err(|e| e.to_string())?;
    }
    let mut names: Vec<&String> = all.iter().filter(|name| is_backup_name(name)).collect();
    // Newest first, going by the date in the name, old style or new.
    names.sort_by(|a, b| backup_stamp(b).cmp(backup_stamp(a)));
    let keep = keep.max(1);
    let protected = names.iter().position(|name| is_manual_name(name));
    let mut kept = Vec::new();
    for (i, name) in names.iter().enumerate() {
        if i < keep || Some(i) == protected {
            kept.push((*name).clone());
        } else {
            fs::remove_file(Path::new(folder).join(name)).map_err(|e| e.to_string())?;
        }
    }
    Ok(kept)
}

// Removes the image copies in a Project's backup folder that aren't in `keep`.
// Only files the app named are touched.
#[tauri::command]
fn prune_backup_images(folder: &str, keep: Vec<String>) -> Result<(), String> {
    let images = Path::new(folder).join("images");
    if !images.is_dir() {
        return Ok(());
    }
    for name in file_names(&images)? {
        let stored = name.strip_suffix(".partial").unwrap_or(&name);
        // An unfinished copy goes even if its image is wanted.
        if is_stored_name(stored) && !keep.contains(&name) {
            fs::remove_file(images.join(&name)).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

// Letters, digits and hyphens only, so a name can't lead outside its folder.
fn is_plain(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

// What kind of image this is, going by its contents rather than its name.
fn image_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

fn is_image_name(name: &str) -> bool {
    name.split_once('.')
        .is_some_and(|(stem, kind)| is_plain(stem) && ["png", "jpg", "webp"].contains(&kind))
}

// Stricter, for deleting: the long ID the app names its copies with.
fn is_stored_name(name: &str) -> bool {
    is_image_name(name) && name.find('.') == Some(36)
}

// Copies the listed images from one folder to another, skipping any already
// there. Returns those that are in neither.
fn copy_images(from: &Path, to: &Path, files: &[String]) -> Result<Vec<String>, String> {
    let mut missing = Vec::new();
    for file in files {
        if !is_image_name(file) {
            return Err("unexpected image name".into());
        }
        let source = from.join(file);
        let target = to.join(file);
        let Ok(found) = fs::metadata(&source) else {
            if !target.is_file() {
                missing.push(file.clone());
            }
            continue;
        };
        if fs::metadata(&target).is_ok_and(|m| m.len() == found.len()) {
            continue;
        }
        fs::create_dir_all(to).map_err(|e| e.to_string())?;
        let partial = to.join(format!("{file}.partial"));
        fs::copy(&source, &partial).map_err(|e| e.to_string())?;
        fs::rename(&partial, &target).map_err(|e| e.to_string())?;
    }
    Ok(missing)
}

fn image_folder(app: &tauri::AppHandle, project: &str) -> Result<PathBuf, String> {
    if !is_plain(project) {
        return Err("unexpected Project ID".into());
    }
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("images").join(project))
}

// Saves an image into a folder and returns its name there. An identical file
// that's already there is used instead of making a second copy.
fn store_image(folder: &Path, bytes: &[u8], id: &str) -> Result<String, String> {
    if !is_plain(id) {
        return Err("unexpected image ID".into());
    }
    let kind = image_kind(bytes).ok_or("it isn't a PNG, JPEG or WebP image")?;
    fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    for name in file_names(folder)? {
        let path = folder.join(&name);
        // Sizes are compared first, so most files needn't be read.
        if !name.ends_with(".partial")
            && fs::metadata(&path).is_ok_and(|m| m.len() == bytes.len() as u64)
            && fs::read(&path).is_ok_and(|other| other == bytes)
        {
            return Ok(name);
        }
    }
    let name = format!("{id}.{kind}");
    // Renamed only once it's complete, so half a file is never used.
    let partial = folder.join(format!("{name}.partial"));
    fs::write(&partial, bytes).map_err(|e| e.to_string())?;
    fs::rename(&partial, folder.join(&name)).map_err(|e| e.to_string())?;
    Ok(name)
}

#[tauri::command]
async fn import_image(
    app: tauri::AppHandle,
    project: String,
    path: String,
    id: String,
) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    store_image(&image_folder(&app, &project)?, &bytes, &id)
}

// The same for a pasted image, whose contents are sent instead of a path.
#[tauri::command]
async fn paste_image(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let header = |name: &str| {
        let value = request.headers().get(name).and_then(|v| v.to_str().ok());
        value.ok_or_else(|| format!("no {name} given"))
    };
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the image didn't arrive".into());
    };
    store_image(
        &image_folder(&app, header("project")?)?,
        bytes,
        header("id")?,
    )
}

// "%41" back to "A": the file path arrives like this, as a header can't
// hold every letter.
fn unescape(text: &str) -> Result<String, String> {
    let raw = text.as_bytes();
    let mut bytes = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'%' && i + 2 < raw.len() {
            let hex = std::str::from_utf8(&raw[i + 1..i + 3]).map_err(|e| e.to_string())?;
            bytes.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            bytes.push(raw[i]);
            i += 1;
        }
    }
    String::from_utf8(bytes).map_err(|e| e.to_string())
}

// Opens a folder in File Explorer.
#[tauri::command]
fn open_folder(path: &str) -> Result<(), String> {
    if !Path::new(path).is_dir() {
        return Err("the folder can't be found".into());
    }
    std::process::Command::new("explorer")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Saves an exported picture where the user chose in the Save box.
#[tauri::command]
async fn save_picture(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .ok_or("no place to save it was given")?;
    let path = unescape(path)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture didn't arrive".into());
    };
    fs::write(path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_image(
    app: tauri::AppHandle,
    project: String,
    file: String,
) -> Result<tauri::ipc::Response, String> {
    if !is_image_name(&file) {
        return Err("unexpected image name".into());
    }
    let bytes = fs::read(image_folder(&app, &project)?.join(file)).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

// Copies a Project's images into its backup folder.
#[tauri::command]
async fn backup_images(
    app: tauri::AppHandle,
    project: String,
    folder: String,
    files: Vec<String>,
) -> Result<Vec<String>, String> {
    let to = Path::new(&folder).join("images");
    copy_images(&image_folder(&app, &project)?, &to, &files)
}

// Copies the images beside a backup file into a restored Project.
#[tauri::command]
async fn restore_images(
    app: tauri::AppHandle,
    file: String,
    project: String,
    files: Vec<String>,
) -> Result<Vec<String>, String> {
    let from = Path::new(&file)
        .parent()
        .ok_or("the backup has no folder")?
        .join("images");
    copy_images(&from, &image_folder(&app, &project)?, &files)
}

// Deletes one stored image, for "Delete forever".
#[tauri::command]
async fn delete_image(app: tauri::AppHandle, project: String, file: String) -> Result<(), String> {
    if !is_stored_name(&file) {
        return Err("unexpected image name".into());
    }
    let path = image_folder(&app, &project)?.join(file);
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn delete_project_images(app: tauri::AppHandle, project: String) -> Result<(), String> {
    let folder = image_folder(&app, &project)?;
    if folder.exists() {
        fs::remove_dir_all(folder).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // Remembers the window's size, position and maximised state.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            prune_backups,
            prune_backup_images,
            backup_root,
            find_project_folder,
            project_folder,
            finish_backup,
            delete_project_backups,
            import_image,
            paste_image,
            read_image,
            save_picture,
            open_folder,
            delete_project_images,
            delete_image,
            backup_images,
            restore_images
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}