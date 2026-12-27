# Adds times to the video worker of the checkout in the current folder.
def patch(path, pairs):
    s=open(path).read()
    for a,b in pairs:
        assert s.count(a)==1,(path,s.count(a),a); s=s.replace(a,b)
    open(path,'w').write(s)
patch('apps/web/src/video-worker.ts',[
 ('const tell = (news','const T: Record<string, number> = (globalThis as any).T = {};\nconst t = (name: string, from: number) => { const now = performance.now(); T[name] = (T[name] ?? 0) + now - from; return now; };\nconst tell = (news'),
 ('  await openPictureParts(picture, parts);','  const begun = performance.now(); let at0 = begun;\n  await openPictureParts(picture, parts); at0 = t("parts", at0);'),
 ('at(CLOSEST_AT).zoom);\n','at(CLOSEST_AT).zoom); at0 = t("reading photos", at0);\n'),
 ('      if (video) return video;','      if (video) { t("ALL", begun); console.log("TIMES " + JSON.stringify({ ...T, pictures: seconds * kind.picturesPerSecond, size: `${kind.width}x${kind.height}` })); return video; }\n      console.log("TIMES smaller " + JSON.stringify(T)); at0 = performance.now();'),
 ('  await drawing.resize(kind);','  let r = performance.now(); await drawing.resize(kind); r = t("first and layers", r);\n  for (const name of Object.keys(T)) if (/^[a-e]/.test(name)) delete T[name];'),
 ('    const file = await encoding.finish();','    r = performance.now(); const file = await encoding.finish(); t("e flush", r);'),
 ('    renderer.setView(viewFor(collage, now, still ??','    let a = performance.now();\n    renderer.setView(viewFor(collage, now, still ??'),
 ('    renderer.draw();\n    return (onto: { drawImage(image: OffscreenCanvas, x: number, y: number): void }) => onto.drawImage(element, 0, 0);',
  '''    a = t("a1 setCollage, copies", a);
    renderer.draw(); a = t("a2 giving the draw calls", a);
    { const gl = element.getContext("webgl2")!; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } a = t("a3 graphics", a);
    return (onto: any) => { let a = performance.now(); (globalThis as any).flush(onto, "b4 white and frame's back"); a = performance.now(); onto.drawImage(element, 0, 0); (globalThis as any).flush(onto, ""); t("b1 graphics to canvas", a); (globalThis as any).S = performance.now(); };'''),
 ('      return context.getImageData(0, 0, now.width, now.height).data;','      (globalThis as any).flush(context, "b3 light, whole"); const a = performance.now(); const { data } = context.getImageData(0, 0, now.width, now.height); t("c1 reading back", a); return data;'),
])
patch('apps/web/src/video-frame.ts',[
 ('export interface VideoPictures {','''const G = globalThis as any;
G.flush = (onto: any, name: string) => { onto.getImageData(0, 0, 1, 1); const now = performance.now(); if (name && G.T && G.S) G.T[name] = (G.T[name] ?? 0) + now - G.S; G.S = now; };

export interface VideoPictures {'''),
 ('    context.fillStyle = "white"; // Below a see-through background, as in a JPEG.','    G.S = performance.now(); context.fillStyle = "white";'),
 ('    if (frame) context.drawImage(frame, 0, 0);\n','    if (frame) context.drawImage(frame, 0, 0);\n    G.flush(context, "b2 texts, captions, stickers, frame");\n'),
 ('    async draw(still) {','    async draw(still) {\n      G.S = performance.now();'),
])
patch('apps/web/src/video-encoding.ts',[
 ('      videoColors(rgba','      let a = performance.now(); const t = (name: string) => { const T = (globalThis as any).T, now = performance.now(); T[name] = (T[name] ?? 0) + now - a; a = now; };\n      videoColors(rgba'),
 ('height }, bytes);\n      const frame','height }, bytes); t("d1 video colors");\n      const frame'),
 ('      frame.close();\n','      frame.close(); t("d2 giving to the encoder");\n'),
 ('200); // An encoder that failed takes nothing more.\n      });','200); // An encoder that failed takes nothing more.\n      }); t("e waiting for the encoder");'),
])
