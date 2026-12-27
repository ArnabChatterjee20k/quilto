import sys
name=sys.argv[1]
def patch(path, pairs):
    s=open(path).read()
    for a,b in pairs:
        assert s.count(a)==1,(path,s.count(a),a); s=s.replace(a,b)
    open(path,'w').write(s)
R='packages/renderer/src/renderer.ts'; S='packages/renderer/src/shaders.ts'
if name=='noshadow': patch(R,[('...(shadow ? photos.map((photo) => ({ photo, part: "shadow" as const })) : []),','')])
if name=='flat': patch(S,[('float shadowAt(vec2 point, vec2 halfSize, float radius, float deviation) {','float shadowAt(vec2 point, vec2 halfSize, float radius, float deviation) {\n  if (deviation > 0.0) return 0.5;')])
if name=='nophotos': patch(R,[('...(drawsPhotos ? photos.map((photo) => ({ photo, part: "tile" as const })) : []),','')])
