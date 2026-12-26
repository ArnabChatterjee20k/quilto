{ const { Worker } = self; self.Worker = class extends Worker { constructor() { super(URL.createObjectURL(new Blob(["setInterval(() => {}, 50)"]))); } }; }
