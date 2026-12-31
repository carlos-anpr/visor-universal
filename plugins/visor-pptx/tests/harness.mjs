import createPlugin from '/dist/viewer.js';

const files = new Map();
const packageName = new URL(location.href).searchParams.get('file') ?? 'muestra.pptx';
const extension = packageName.split('.').pop();
const source = new Uint8Array(await (await fetch('/'+(new URL(location.href).searchParams.get('deck') ?? 'fixture.'+extension))).arrayBuffer());
let instance;
let current = source;
let fileName = packageName;
const app = window.fixture = {
  files, notifications:[], status:{}, dirty:false, savePath:null, prints:[],
  async reopen(path) {
    instance?.destroy();
    current = files.get(path) ?? source;
    fileName = path;
    instance = await createPlugin(document.querySelector('#viewer'),host);
  },
  destroy() { instance.destroy(); },
};
const host = {
  apiVersion:'1.0',
  theme:'light',
  get fileName() { return fileName; },
  get filePath() { return fileName; },
  async readFile(path) { return path ? new Uint8Array(await (await fetch('/picture.png')).arrayBuffer()) : current; },
  async saveFile(bytes,path = fileName) { files.set(path,bytes); return path; },
  async pickSavePath(defaultName) { return app.savePath ?? defaultName; },
  async pickFile() { return 'insertada.png'; },
  setDirty(dirty) { app.dirty = dirty; },
  setStatus(items) { app.status = items; },
  notify(...args) { app.notifications.push(args); },
};
window.print = () => {
  const sheets = [...document.querySelectorAll('.uvppt-print-page')];
  app.prints.push(sheets.map(sheet => ({text:sheet.textContent, width:sheet.querySelector('.uvppt-print-frame').style.width})));
};
await app.reopen(packageName);
document.documentElement.dataset.ready = 'true';
