// Published as offline-worker.js, this turns opening without a connection off for everybody (see `KEEPS_FILES` in vite.config.ts): the browser
// fetches it at the next visit, and it removes the kept files and itself. Collages and photos are stored elsewhere and stay.
addEventListener("install", () => skipWaiting());
const leave = (event) => event.waitUntil(caches.delete("quilto-files").then(() => registration.unregister()));
addEventListener("activate", leave);
addEventListener("message", leave); // A page that asks for it while it leaves brings it back, without starting it anew.
