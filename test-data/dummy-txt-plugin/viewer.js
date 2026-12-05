/**
 * Visor TXT (Prueba) — plugin dummy de Visor Universal.
 *
 * Sirve únicamente para comprobar el flujo completo de plugins:
 * empaquetar con uv-pack, instalar en caliente desde la app y abrir un .txt.
 * No es un plugin oficial ni pretende serlo.
 */

const DECODIFICADOR = new TextDecoder('utf-8');
const CODIFICADOR = new TextEncoder();

export function createPlugin(container, host) {
  container.innerHTML = '';

  const raiz = document.createElement('div');
  raiz.className = 'uvtxt-root';

  const barra = document.createElement('div');
  barra.className = 'uvtxt-barra';

  const titulo = document.createElement('span');
  titulo.className = 'uvtxt-titulo';
  titulo.textContent = host.fileName || 'Documento de texto';

  const info = document.createElement('span');
  info.className = 'uvtxt-info';
  info.textContent = 'Plugin de prueba (TXT)';

  barra.append(titulo, info);

  const area = document.createElement('textarea');
  area.className = 'uvtxt-area';
  area.spellcheck = true;
  area.setAttribute('aria-label', 'Contenido del archivo de texto');
  area.placeholder = 'Escribe aquí el contenido del archivo…';

  raiz.append(barra, area);
  container.append(raiz);

  let destruido = false;

  const actualizarEstado = () => {
    const lineas = area.value.split('\n').length;
    const caracteres = area.value.length;
    host.setStatus({
      left: `${lineas} ${lineas === 1 ? 'línea' : 'líneas'} · ${caracteres} caracteres`,
      center: 'Visor TXT (Prueba)',
      right: host.fileName
    });
  };

  const alEditar = () => {
    host.setDirty(true);
    actualizarEstado();
  };

  area.addEventListener('input', alEditar);

  // Carga inicial del contenido del archivo.
  const carga = (async () => {
    try {
      const bytes = await host.readFile();
      if (destruido) {
        return;
      }
      area.value = DECODIFICADOR.decode(bytes);
      host.setDirty(false);
      actualizarEstado();
    } catch (error) {
      if (!destruido) {
        const mensaje = error instanceof Error ? error.message : String(error);
        host.notify(`No se pudo leer el archivo: ${mensaje}`, 'error');
      }
    }
  })();

  return {
    async save() {
      await carga;
      const bytes = CODIFICADOR.encode(area.value);
      const destino = await host.saveFile(bytes);
      host.setDirty(false);
      host.notify(`Guardado en «${destino}»`, 'success');
      return true;
    },

    async saveAs() {
      await carga;
      const ruta = await host.pickSavePath(host.fileName || 'documento.txt', [
        { name: 'Texto', extensions: ['txt'] }
      ]);
      if (!ruta) {
        return false;
      }
      const bytes = CODIFICADOR.encode(area.value);
      await host.saveFile(bytes, ruta);
      host.setDirty(false);
      host.notify(`Guardado como «${ruta}»`, 'success');
      return true;
    },

    onCommand(command) {
      if (command === 'undo') {
        area.focus();
        document.execCommand('undo');
      } else if (command === 'redo') {
        area.focus();
        document.execCommand('redo');
      }
    },

    onThemeChange() {
      // Los colores se heredan de las variables --uv-* del host.
    },

    destroy() {
      destruido = true;
      area.removeEventListener('input', alEditar);
      raiz.remove();
      container.innerHTML = '';
    }
  };
}

export default createPlugin;
