import type { VideoNews, VideoRequest } from "./video-worker.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const params = new URLSearchParams(location.search);

element("photos").addEventListener("change", ({ target }) => {
  const files = [...(target as HTMLInputElement).files!];
  const worker = new Worker(new URL("./video-worker.ts", import.meta.url), { type: "module" });
  const finish = (result: unknown) => {
    worker.terminate();
    Object.assign(window, { result });
  };
  worker.onmessage = ({ data }: MessageEvent<VideoNews>) => {
    if ("progress" in data) {
      element("news").textContent = `${data.what} ${Math.round(data.progress * 100)}%`;
      Object.assign(window, { progress: data.progress });
      return;
    }
    if ("problem" in data) element("news").textContent = data.problem;
    else {
      element<HTMLVideoElement>("video").src = URL.createObjectURL(data.file);
      element("news").textContent = `${(data.file.size / 1e6).toFixed(1)} MB in ${(data.times.all! / 1000).toFixed(1)} s\n${JSON.stringify(data.times, (_, value) => (typeof value === "number" ? Math.round(value) : value), 1)}\n${data.codec}\n${data.gpuName}`;
    }
    finish(data);
  };
  worker.onerror = ({ message }) => finish({ problem: message });
  worker.postMessage({
    files, presetId: params.get("preset") ?? "classic", title: params.get("title") ?? "", seconds: Number(params.get("seconds") ?? 8), picturesPerSecond: 30, bitsPerSecond: Number(params.get("mbit") ?? 8) * 1e6, width: 1080, height: 1920,
  } satisfies VideoRequest);
});
