//! How much of the disk the page may fill with photos. WebKit on Linux gives it a number that has nothing to do with it.

use std::io;
use std::path::Path;

use tauri::{AppHandle, Manager};

/// A twentieth of the disk is left free, within these limits. Often it is the disk of the whole system.
const LEAST_LEFT_FREE: u64 = 2_000_000_000;
const MOST_LEFT_FREE: u64 = 10_000_000_000;

/// In bytes, for the disk with the app's data.
#[tauri::command(async)]
pub fn room_to_keep(app: AppHandle) -> Result<u64, String> {
    let folder = app.path().app_local_data_dir().map_err(|error| error.to_string())?;
    room_in(&folder).map_err(|error| error.to_string())
}

pub fn room_in(folder: &Path) -> io::Result<u64> {
    // The folder itself may not be there yet.
    let folder = folder
        .ancestors()
        .find(|path| path.exists())
        .ok_or(io::ErrorKind::NotFound)?;
    Ok(room(fs4::available_space(folder)?, fs4::total_space(folder)?))
}

fn room(free: u64, total: u64) -> u64 {
    free.saturating_sub((total / 20).clamp(LEAST_LEFT_FREE, MOST_LEFT_FREE))
}

#[cfg(test)]
mod tests {
    use super::*;

    const GB: u64 = 1_000_000_000;

    #[test]
    fn leaves_a_twentieth_free_but_two_to_ten_gigabytes() {
        assert_eq!(room(10 * GB, 20 * GB), 8 * GB);
        assert_eq!(room(50 * GB, 100 * GB), 45 * GB);
        assert_eq!(room(40 * GB, 1000 * GB), 30 * GB);
        assert_eq!(room(9 * GB, 1000 * GB), 0);
        assert_eq!(room(2 * GB, 20 * GB), 0);
        assert_eq!(room(0, 20 * GB), 0);
    }

    #[test]
    fn asks_the_disk_also_before_the_folder_is_there() {
        let folder = std::env::temp_dir();
        let missing = folder.join("quilto-not-there").join("deeper");
        assert!(room_in(&missing).unwrap() <= fs4::total_space(&folder).unwrap());
        assert!(room_in(Path::new("quilto-not-there")).is_err());
    }
}
