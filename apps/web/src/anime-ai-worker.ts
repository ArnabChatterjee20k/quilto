import { loadAnimeModel, type AnimeModel } from "./anime-model.ts";
import type { ModelStyle } from "./anime-models.ts";
import { answerWith, type ModelProgress } from "./anime-photos.ts";

/** Apart from `anime-worker.ts`, because it is large and only comes when somebody chooses a style that needs it. It draws one style. */
let model: Promise<AnimeModel> | undefined;

answerWith(async (style) => {
  model ??= loadAnimeModel(style as ModelStyle, (downloaded) => postMessage({ downloaded } satisfies ModelProgress));
  const ready = await model.catch((error: unknown) => void console.warn("No model:", error));
  return !ready ? undefined : ((canvas, _, faces) => ready.paint(canvas, faces));
});
