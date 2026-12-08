import createPlugin from '/dist/viewer.js';

const params = new URLSearchParams(location.search);
const book = params.get('book');
const fixture = (window.fixture = { status: [], notices: [], plugin: null });

fixture.plugin = createPlugin(document.querySelector('main'), {
  apiVersion: '1.0',
  pluginId: 'visor.epub',
  assetBaseUrl: '/dist/',
  filePath: `C:/libros/${book}`,
  fileName: book,
  theme: params.get('theme') === 'dark' ? 'dark' : 'light',
  async readFile() {
    const response = await fetch(`/fixture/${book}`);
    if (!response.ok) throw new Error('fixture no disponible');
    return new Uint8Array(await response.arrayBuffer());
  },
  setStatus: (items) => fixture.status.push(items),
  notify: (message, level) => fixture.notices.push([level, message]),
  setDirty() {},
  saveFile: async () => '',
  pickFile: async () => null,
  pickSavePath: async () => null,
  invokeBackend: async () => null
});
