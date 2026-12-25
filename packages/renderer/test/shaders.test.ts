import { expect, test } from "vitest";
import { fragmentShader } from "../src/shaders.ts";

test("the photo's textures are looked up in one place of each shader, because every further one makes compiling much slower", () => {
  for (const isStyled of [false, true])
    for (const [isAdjusted, isTinted] of [[false, false], [true, false], [false, true], [true, true]] as const) {
      const code = fragmentShader({ isStyled, isAdjusted, isTinted }).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
      for (const name of ["thumbnailColor", "photoColor"]) {
        expect(code.match(new RegExp(`\\b${name}\\(`, "g")), name).toHaveLength(2); // The function and its call.
      }
    }
});
