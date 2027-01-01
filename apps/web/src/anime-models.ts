/**
 * The models of the AI styles. `npm run anime-models -w @quilto/web` puts them into `public/models`, and the website is published with them.
 * They aren't in the repository, because of their size. Who made them is in `public/licenses/anime-models.txt`.
 */
export interface ModelFile {
  /** Has the start of `sha256` in it, because a kept file is never asked for again. */
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly from: string;
}

const file = (name: string, bytes: number, sha256: string, from: string): ModelFile => ({ name: `${name}-${sha256.slice(0, 8)}.onnx`, bytes, sha256, from });
const animeGan = "https://github.com/TachibanaYoshino/AnimeGANv3/releases/download/v1.1.0";
const portraits = "https://github.com/TachibanaYoshino/AnimeGANv3_Portrait_Inference/releases/download/1.0";
const dctNet = (model: string, version: string) => `https://huggingface.co/alishba96/dctnet_${model}/resolve/${version}/dctnet_${model}.onnx`;

/** `head` draws each head again, larger and on its own. */
export const models = {
  storybook: { photo: file("storybook", 6_971_598, "ad950eabe2a556424b1cacf0f4b7847777ea44033482e673771da878054c1e37", `${portraits}/AnimeGANv3_large_Ghibli_c1_e299.onnx`) },
  meadow: { photo: file("meadow", 4_232_723, "95ba7b219073fd5b12f569bc38056ffd3019cf4caf15b1feb9f73d1286c9f69d", `${animeGan}/AnimeGANv3_Hayao_36.onnx`) },
  "clear-sky": { photo: file("clear-sky", 4_233_084, "8dc4d789c44db472447806583c56809e155280225b991bd79f9e2cb20793dcb9", `${animeGan}/AnimeGANv3_Shinkai_37.onnx`) },
  "cool-sky": { photo: file("cool-sky", 8_649_278, "4b57475c2bdc71348a52e6d495abc9e346242619fdb0e519a2957c7c7885c4bb", "https://raw.githubusercontent.com/TachibanaYoshino/AnimeGANv2/724b5ce75185c2e838d30c9077dbb967ab034254/pb_and_onnx_model/Shinkai_53.onnx") },
  ink: { photo: file("ink", 4_235_352, "86de643d216a387ae94d6881fc4197e3427e9dca31a030386a1526f8077c55d8", `${portraits}/AnimeGANv3_PortraitSketch_25.onnx`) },
  "big-eyes": {
    photo: file("big-eyes-photo", 5_887_319, "d02b55528d6d88275cce6248d3b54218251f3af09f4f40b98c375b5d7daa9591", dctNet("anime_bg", "0fa0a161ad6e96bf3369b6f04c2db953f3434fcb")),
    head: file("big-eyes-head", 5_887_371, "1fc0cb45b268d689c214d52808c97761fa79086d4f6eb9c95d958d903ab389e3", dctNet("anime_h", "35fc0ab4919a29248da21fd4b378ba67fc7d918d")),
  },
  "hand-drawn": {
    photo: file("hand-drawn-photo", 5_887_558, "0c506e2cb65f70cabf560b63d4e89d3911a3931a19c155254326a2deb803cefc", dctNet("handdrawn_bg", "80b30682fee8ccc2136325b0ff277a47f1ebf0fa")),
    head: file("hand-drawn-head", 5_887_660, "8884b16278bfc9b69ca2cb14bfc0bf81e92e21b42ee09670d2fa63604c3dfe25", dctNet("handdrawn_h", "939c2435e0f398a0e3b2538dd6a4cb1a96fdf5ef")),
  },
} as const satisfies Record<string, { readonly photo: ModelFile; readonly head?: ModelFile }>;

export type ModelStyle = keyof typeof models;

export const isModelStyle = (style: string): style is ModelStyle => style in models;
