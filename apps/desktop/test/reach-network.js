// A worker for window.ts that tries to reach the address it is sent.
onmessage = ({ data }) => fetch(data, { mode: "no-cors" }).then(() => postMessage("reached"), () => postMessage("refused"));
