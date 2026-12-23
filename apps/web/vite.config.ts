import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";

const root = `${import.meta.dirname}/../..`;

export default defineConfig({
  plugins: [{
    name: "build-imaging",
    // Every way to start the app needs the wasm that writes pictures. When nothing changed this takes 0.1 s.
    config() {
      try {
        execFileSync("cargo", ["build", "--quiet", "--locked", "--release", "--target", "wasm32-unknown-unknown", "--package", "quilto-imaging"], { cwd: root, stdio: "inherit" });
      } catch (error) {
        throw new Error("Could not build crates/imaging. Install Rust from https://rustup.rs, then run: rustup target add wasm32-unknown-unknown", { cause: error });
      }
    },
  }],
});
