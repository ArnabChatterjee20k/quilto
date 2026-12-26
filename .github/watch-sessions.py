import glob
p=[f for f in glob.glob('node_modules/playwright-core/lib/coreBundle.js')][0]
s=open(p).read()
def sub(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
sub('''        const cachePromise = info.session.send("Network.setCacheDisabled", { cacheDisabled: enabled });''','''        const cachePromise = info.session.send("Network.setCacheDisabled", { cacheDisabled: enabled });
        if (!enabled) {
          const id = info.session._sessionId, isNested = info.session._parentSession?._parentSession?._parentSession !== undefined;
          let isAnswered = false;
          cachePromise.then(() => (isAnswered = true), () => (isAnswered = true));
          const about = () => `SESSION ${id} main=${info.isMain} url=${info.session.workerUrl} parent=${info.session._parentSession?._sessionId} (${info.session._parentSession?.workerUrl}, closed ${info.session._parentSession?._closed})`;
          setTimeout(() => isAnswered || console.log(`${about()} has not answered in 5 s; its events: ${JSON.stringify((globalThis.sessionNews ?? []).filter((line) => line.includes(id) || line.includes(info.session._parentSession?._sessionId)))}`), 5000);
          setTimeout(() => isAnswered || info.session._parentSession._parentSession && 0, 1);
        }''')
sub('''        this._workerSessions.set(event.sessionId, session2);
''','''        this._workerSessions.set(event.sessionId, session2);
        session2.workerUrl = url3;
        (globalThis.sessionNews ??= []).push(`${Date.now()} attached ${event.sessionId} ${url3.split("/").at(-1)}`);
''')
sub('''      _onDetachedFromTarget(event) {
        if (this._removeWorkerSession''','''      _onDetachedFromTarget(event) {
        (globalThis.sessionNews ??= []).push(`${Date.now()} detached ${event.sessionId}`);
        if (this._removeWorkerSession''')
open(p,'w').write(s)
