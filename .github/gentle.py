def sub(p,a,b):
    s=open(p).read(); assert s.count(a)==1,(p,a); open(p,'w').write(s.replace(a,b))
W='apps/web/src/'
sub(W+'photo-adjusting.ts','  let workers: AdjustingWorker[] | undefined;\n  return {','  let workers: AdjustingWorker[] | undefined;\n  addEventListener("message", ({ data }) => data === "stop" && (workers?.forEach((worker) => worker.stop()), close()));\n  return {')
sub(W+'save-picture.ts','''      stopping.abort();
      stopWorker();
      void removePicture(fileName);
    },''','''      stopping.abort();
      if (progress === undefined) stopWorker();
      else {
        worker.postMessage("stop");
        setTimeout(stopWorker, 1000);
      }
      void removePicture(fileName);
    },''')
