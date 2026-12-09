import type {
  InstalledPluginInfo,
  PluginFactory,
  PluginHostContext,
  PluginInstance
} from './types.js';
import { errorMessage } from './ipc.js';

/**
 * Plataforma del host. Arranca con la detección por userAgent, que queda solo
 * como respaldo, y se sobreescribe con la que informa el host mediante
 * `setHostPlatform()` antes de instanciar plugins.
 */
let hostIsWindows =
  typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
let hostIsLinux =
  typeof navigator !== 'undefined' && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);

/** ¿Corre el host en Linux? (servicios nativos que solo existen allí, como Poppler). */
export function isLinuxHost(): boolean {
  return hostIsLinux;
}

/**
 * Fija la plataforma del host ("linux" | "windows" | "macos").
 * Cualquier otro valor se ignora y se conserva la detección por userAgent.
 */
export function setHostPlatform(os: string): void {
  const value = typeof os === 'string' ? os.trim().toLowerCase() : '';
  if (value === 'windows' || value === 'linux' || value === 'macos') {
    hostIsWindows = value === 'windows';
    hostIsLinux = value === 'linux';
  }
}

/**
 * Construye la URL de un recurso de plugin.
 * En Windows/Tauri v2 los esquemas personalizados se exponen como
 * http://uvplugin.localhost/<plugin-id>/<ruta>; en Linux y macOS, como
 * uvplugin://localhost/<plugin-id>/<ruta>.
 */
export function pluginAssetUrl(pluginId: string, relPath: string): string {
  const encodedId = encodeURIComponent(pluginId);
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const encodedPath = clean
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const suffix = encodedPath ? `/${encodedPath}` : '/';
  return hostIsWindows
    ? `http://uvplugin.localhost/${encodedId}${suffix}`
    : `uvplugin://localhost/${encodedId}${suffix}`;
}

const cacheEpochs = new Map<string, number>();

/** Invalida la caché de un plugin tras instalarlo, actualizarlo o desinstalarlo. */
export function invalidatePluginCache(pluginId?: string): void {
  const now = Date.now();
  if (pluginId) {
    cacheEpochs.set(pluginId, now);
    return;
  }
  for (const id of cacheEpochs.keys()) {
    cacheEpochs.set(id, now);
  }
}

function epochFor(pluginId: string): number {
  return cacheEpochs.get(pluginId) ?? 0;
}

/**
 * Carga los módulos ES y las hojas de estilo de los plugins desde el
 * protocolo uvplugin://, con caché por plugin y cache-busting al reinstalar.
 */
export class PluginLoader {
  private factories = new Map<string, PluginFactory>();
  private factoryPromises = new Map<string, Promise<PluginFactory>>();
  private styleSignatures = new Map<string, string>();
  private stylePromises = new Map<string, Promise<void>>();

  async instantiate(
    info: InstalledPluginInfo,
    container: HTMLElement,
    host: PluginHostContext
  ): Promise<PluginInstance> {
    const manifest = info.manifest;
    // CSS y módulo ES se descargan/compilan en paralelo: antes se esperaba
    // primero la hoja de estilos y después el import(), sumando latencias.
    const [, factory] = await Promise.all([
      this.ensureStyles(info),
      this.loadFactory(info)
    ]);
    let instance: PluginInstance;
    try {
      instance = await factory(container, host);
    } catch (error) {
      throw new Error(
        `El plugin «${manifest.name}» falló al iniciarse: ${errorMessage(error)}`
      );
    }

    if (!instance || typeof instance !== 'object') {
      throw new Error(
        `El plugin «${manifest.name}» no devolvió una instancia válida desde createPlugin().`
      );
    }

    if (typeof instance.destroy !== 'function') {
      console.warn(
        `El plugin «${manifest.name}» no implementa destroy(); se usará una limpieza vacía.`
      );
      try {
        instance.destroy = () => {};
      } catch {
        // Si la instancia está congelada, el shell usa optional chaining al destruir.
      }
    }

    return instance;
  }

  /**
   * Precarga especulativa: deja el CSS inyectado y el módulo ES compilado en
   * memoria, sin crear contenedor ni llamar a createPlugin(). Nunca lanza.
   */
  async preload(info: InstalledPluginInfo): Promise<void> {
    try {
      await Promise.all([this.ensureStyles(info), this.loadFactory(info)]);
    } catch {
      // Es una precarga oportunista (hover/idle): no debe molestar al usuario.
    }
  }

  /** Invalida época, fábricas y estilos en memoria de un plugin (o de todos). */
  invalidate(pluginId?: string): void {
    invalidatePluginCache(pluginId);
    if (pluginId) {
      this.forgetPlugin(pluginId);
      return;
    }
    this.factories.clear();
    this.factoryPromises.clear();
    this.styleSignatures.clear();
    this.stylePromises.clear();
  }

  private forgetPlugin(pluginId: string): void {
    const prefix = `${pluginId}@`;
    for (const key of Array.from(this.factories.keys())) {
      if (key.startsWith(prefix)) {
        this.factories.delete(key);
      }
    }
    for (const key of Array.from(this.factoryPromises.keys())) {
      if (key.startsWith(prefix)) {
        this.factoryPromises.delete(key);
      }
    }
    this.styleSignatures.delete(pluginId);
    this.stylePromises.delete(pluginId);
  }

  private loadFactory(info: InstalledPluginInfo): Promise<PluginFactory> {
    const { id, version } = info.manifest;
    const epoch = epochFor(id);
    const cacheKey = `${id}@${version}@${epoch}`;
    const cached = this.factories.get(cacheKey);
    if (cached) {
      return Promise.resolve(cached);
    }

    const pending = this.factoryPromises.get(cacheKey);
    if (pending) {
      return pending;
    }

    const task = this.importFactory(info, cacheKey, epoch);
    this.factoryPromises.set(cacheKey, task);
    const cleanup = (): void => {
      if (this.factoryPromises.get(cacheKey) === task) {
        this.factoryPromises.delete(cacheKey);
      }
    };
    // then(ok, error) evita una promesa rechazada sin manejar.
    task.then(cleanup, cleanup);
    return task;
  }

  private async importFactory(
    info: InstalledPluginInfo,
    cacheKey: string,
    epoch: number
  ): Promise<PluginFactory> {
    const { id, name, version, entry } = info.manifest;
    const entryUrl = pluginAssetUrl(id, entry);
    const url = `${entryUrl}?v=${encodeURIComponent(version)}&t=${epoch}`;

    interface PluginModule {
      createPlugin?: unknown;
      default?: unknown;
    }

    let module: PluginModule;
    try {
      // El módulo se resuelve en tiempo de ejecución desde uvplugin://.
      module = (await import(/* @vite-ignore */ url)) as PluginModule;
    } catch (error) {
      throw new Error(
        `No se pudo cargar el módulo del plugin «${name}» (${entry}): ${errorMessage(error)}`
      );
    }

    const factory = (module.createPlugin ?? module.default) as PluginFactory | undefined;
    if (typeof factory !== 'function') {
      throw new Error(
        `El plugin «${name}» no exporta createPlugin ni una exportación por defecto válida.`
      );
    }

    if (epochFor(id) === epoch) {
      this.factories.set(cacheKey, factory);
    }
    return factory;
  }

  private async ensureStyles(info: InstalledPluginInfo): Promise<void> {
    const { id, version, styles } = info.manifest;
    if (styles.length === 0) {
      this.removeStyleLinks(id);
      this.styleSignatures.delete(id);
      return;
    }

    const epoch = epochFor(id);
    const hrefs = styles.map(
      (style) => `${pluginAssetUrl(id, style)}?v=${encodeURIComponent(version)}&t=${epoch}`
    );
    const signature = hrefs.join('|');

    if (this.styleSignatures.get(id) === signature) {
      return;
    }

    const pending = this.stylePromises.get(id);
    if (pending) {
      await pending;
      if (this.styleSignatures.get(id) === signature) {
        return;
      }
    }

    const task = this.injectStyles(id, hrefs, signature);
    this.stylePromises.set(id, task);
    try {
      await task;
    } finally {
      if (this.stylePromises.get(id) === task) {
        this.stylePromises.delete(id);
      }
    }
  }

  private async injectStyles(
    pluginId: string,
    hrefs: string[],
    signature: string
  ): Promise<void> {
    this.removeStyleLinks(pluginId);
    const pending: Array<Promise<void>> = [];
    for (const href of hrefs) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.uvPlugin = pluginId;
      pending.push(
        new Promise<void>((resolve) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener(
            'error',
            () => {
              console.warn(`No se pudo cargar la hoja de estilos del plugin «${pluginId}»: ${href}`);
              resolve();
            },
            { once: true }
          );
        })
      );
      document.head.appendChild(link);
    }
    await Promise.all(pending);
    this.styleSignatures.set(pluginId, signature);
  }

  private removeStyleLinks(pluginId: string): void {
    document.querySelectorAll<HTMLLinkElement>('link[data-uv-plugin]').forEach((link) => {
      if (link.dataset.uvPlugin === pluginId) {
        link.remove();
      }
    });
  }
}
