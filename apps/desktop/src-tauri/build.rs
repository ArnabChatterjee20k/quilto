fn main() {
    // Commands that aren't listed here would need no permission.
    let commands = &[
        "choose_picture_file",
        "choose_picture_folder",
        "open_in_folder",
        "write_picture",
        "finish_picture",
        "discard_picture",
        "take_collage_file",
        "read_collage_file",
        "room_to_keep",
        "read_small_copy",
        "keep_small_copy",
        "small_copies_size",
        "remove_small_copies",
        "page_is_shown", // Only on Linux.
    ];
    let app = tauri_build::AppManifest::new().commands(commands);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app))
        .expect("tauri.conf.json or a capability is wrong");
}
