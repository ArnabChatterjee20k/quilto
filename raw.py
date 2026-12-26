p='apps/web/bench/run.ts'; s=open(p).read()
a='    const times = summary(wallMs);\n'; assert s.count(a)==1
s=s.replace(a,a+'    if (layout.includes("Graffiti")) console.log(`RAW ${layout}: ${wallMs.map((ms, i) => `${Math.round(ms)}/${Math.round(processorMs[i]!)}`).join(" ")}`);\n'); open(p,'w').write(s)
