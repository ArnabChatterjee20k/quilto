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
B='packages/renderer/src/background-shaders.ts'
if 'leanbackground' in name: patch(B,[('return over(shapeColor * patternCoverage(point), color);','return color;')])
if 'leanshadow' in name:
    patch(R,[('...(drawsPhotos ? photos.map((photo) => ({ photo, part: "tile" as const })) : []),','')])
    s=open(S).read(); i=s.index('  float outsidePhotoPx = hasFrame ? outsideOf(tilePointPx'); j=s.index('void main() {\n  drawPhoto();')
    body=s[i:j]
    # Between them stand "#ifdef STYLED ... #else ... #endif" of which the first part is open here.
    s=s[:i]+'''#else
  color = isWhole || coverage > 0.0 ? photoColor() * coverage : vec4(0);
#endif
}

'''+s[j:]
    open(S,'w').write(s)
if 'noloop' in name:
    patch(S,[('  float straight = isHexagon ? halfSize.y','  if (radius >= 0.0) return 1.0;\n#ifdef NEVER\n  float straight = isHexagon ? halfSize.y'),('''  return shade;
}

/** How far a place''','''  return shade;
#else
  return 1.0;
#endif
}

/** How far a place''')])
