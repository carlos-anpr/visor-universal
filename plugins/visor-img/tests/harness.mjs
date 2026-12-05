import createPlugin from '/dist/viewer.js';

const directory = '/samples/';
const paths = ['01-transparencia.png', '02-orbita.webp', '03-geometria.bmp'].map(name => directory + name);
const jpegPath = '/jpeg/prueba.jpeg';
const query = new URLSearchParams(location.search);
const filePath = query.has('jpeg') ? jpegPath : paths[0];
const state = window.fixture = { dirty: false, notices: [], writes: [], dialogs: [], nativeCopies: [], browserCopies: 0 };

if (query.has('effects')) {
  Object.defineProperty(navigator.clipboard, 'write', {
    value: async ([item]) => {
      const blob = await item.getType('image/png');
      const image = await createImageBitmap(blob);
      state.clipboard = [blob.type, image.width, image.height];
      state.browserCopies++;
      image.close();
    },
  });
  document.addEventListener('load', event => {
    const frame = event.target;
    if (!(frame instanceof HTMLIFrameElement)) return;
    const page = frame.contentWindow;
    page.print = () => {
      const doc = frame.contentDocument;
      const image = doc.querySelector('img');
      state.print = [doc.body.childElementCount, image.naturalWidth, image.naturalHeight,
        page.getComputedStyle(doc.body).placeItems];
      page.dispatchEvent(new Event('afterprint'));
    };
  }, true);
}

async function readFile(path) {
  const response = await fetch(path === jpegPath ? paths[0] : path);
  if (!response.ok) throw new Error('Archivo de prueba no disponible');
  let blob = await response.blob();
  if (path === jpegPath) {
    const source = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(source.width, source.height);
    canvas.getContext('2d').drawImage(source, 0, 0);
    blob = await canvas.convertToBlob({ type: 'image/jpeg' });
    source.close();
  }
  return new Uint8Array(await blob.arrayBuffer());
}

const plugin = createPlugin(document.querySelector('main'), {
  filePath, fileName: filePath.split('/').pop(), theme: 'light',
  readFile,
  ...(query.has('native-copy') ? {
    copyImage: async (bytes, options) => {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      state.nativeCopies.push({
        ...options,
        width: image.width,
        height: image.height,
        signature: [...bytes.slice(0, 8)],
        hash,
      });
      image.close();
    },
  } : {}),
  ...(query.has('legacy') ? {} : {
    listSiblingFiles: async extensions => {
      state.extensions = extensions;
      return query.has('jpeg') ? [jpegPath] : paths;
    },
  }),
  saveFile: async (bytes, target) => {
    const source = await createImageBitmap(new Blob([bytes]));
    const header = [...bytes.slice(0, 12)];
    state.writes.push({ target, width: source.width, height: source.height, header, size: bytes.length });
    source.close();
    return target;
  },
  pickSavePath: async (name, filters) => {
    state.dialogs.push({ name, filters });
    if (state.cancelSave) return null;
    return '/output/' + name;
  },
  setDirty: dirty => { state.dirty = dirty; },
  setStatus: items => { state.status = items; },
  notify: (message, level) => state.notices.push({ message, level }),
});

// The production shell owns these shortcuts and delegates to the instance.
window.addEventListener('keydown', event => {
  if (!event.ctrlKey) return;
  const key = event.key.toLowerCase();
  if (!['s', 'p', 'y', 'z'].includes(key)) return;
  event.preventDefault();
  if (key === 's') void (event.shiftKey ? plugin.saveAs() : plugin.save());
  else plugin.onCommand({ p: 'print', y: 'redo', z: 'undo' }[key]);
});
window.closeFixture = () => plugin.destroy();
