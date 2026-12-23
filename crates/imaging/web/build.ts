// Compiles this crate for browsers into quilto_imaging.wasm, which is kept in the repo. Usage: npm run build:imaging
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), ".cargo");
const target = "wasm32-unknown-unknown";
// Panic messages contain file names. Without the folders of this machine, everyone gets the same bytes.
const flags = [`--remap-path-prefix=${cargoHome}=/cargo`, `--remap-path-prefix=${root}=/quilto`];
execFileSync("cargo", ["build", "--locked", "--release", "--target", target, "--package", "quilto-imaging", "--target-dir", join(root, "target/repeatable")], {
  cwd: root, stdio: "inherit", env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
});
copyFileSync(join(root, "target/repeatable", target, "release/quilto_imaging.wasm"), join(import.meta.dirname, "quilto_imaging.wasm"));
