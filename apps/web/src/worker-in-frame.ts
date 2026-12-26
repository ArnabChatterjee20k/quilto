/** What is used of a worker. */
export type WorkerLike = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror">;

/**
 * Runs the script of a worker in a hidden frame of the page, for WebKit: a worker that a reload ends while it writes a file can
 * leave the database without an answer until the browser is started anew (#767). A frame ends together with the page, and
 * the database notices.
 */
export function runInFrame(url: string): WorkerLike {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  document.body.append(frame);
  const inside = frame.contentWindow as Window & typeof globalThis;
  // What arrives belongs to the window that made the channel, so files are files there.
  const requests = new inside.MessageChannel();
  const answers = new MessageChannel();
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) => requests.port1.postMessage(message, transfer as StructuredSerializeOptions),
    terminate() {
      answers.port1.close();
      frame.remove();
    },
  };
  const asWorker = worker as Worker;
  answers.port1.onmessage = (event) => asWorker.onmessage?.(event);
  inside.postMessage = (message: unknown, options?: unknown) => answers.port2.postMessage(message, options as StructuredSerializeOptions);
  inside.addEventListener("error", (event) => asWorker.onerror?.(event as ErrorEvent));

  // The frame takes requests from its own page only: the script's listener is never one of the window's.
  const listeners: ((event: MessageEvent) => void)[] = [];
  const listenForEvents = inside.addEventListener.bind(inside);
  inside.addEventListener = ((type: string, listener: (event: Event) => void) => {
    if (type === "message") listeners.push(listener);
    else listenForEvents(type, listener);
  }) as typeof addEventListener;

  const script = inside.document.createElement("script");
  script.type = "module";
  script.src = url;
  // Before, nobody listens there.
  script.onload = () => {
    if (listeners.length === 0) return void asWorker.onerror?.(new ErrorEvent("error"));
    requests.port2.onmessage = (event) => listeners.forEach((listener) => listener(event));
  };
  script.onerror = () => asWorker.onerror?.(new Event("error") as ErrorEvent); // It didn't arrive. A worker tells that in the same way.
  inside.document.head.append(script);
  return worker;
}
