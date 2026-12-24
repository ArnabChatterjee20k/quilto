// Compiles a crate for browsers into its web folder. The result is kept in the repo.
// Usage: npm run build:imaging or npm run build:faces
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const name = process.argv[2]!;
const root = resolve(import.meta.dirname, "..");
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), ".cargo");
const target = "wasm32-unknown-unknown";
// Panic messages contain file names. Without the folders of this machine, everyone gets the same bytes.
const flags = [`--remap-path-prefix=${cargoHome}=/cargo`, `--remap-path-prefix=${root}=/quilto`];
// Makes finding faces about three times as fast. Every browser with WebGL 2 in workers has it.
if (name === "faces") flags.push("-Ctarget-feature=+simd128");
execFileSync("cargo", ["build", "--locked", "--release", "--target", target, "--package", `quilto-${name}`, "--target-dir", join(root, "target/repeatable")], {
  cwd: root, stdio: "inherit", env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
});
copyFileSync(join(root, "target/repeatable", target, `release/quilto_${name}.wasm`), join(import.meta.dirname, name, `web/quilto_${name}.wasm`));
