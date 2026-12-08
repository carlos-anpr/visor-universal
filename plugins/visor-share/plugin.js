/**
 * Extensión oficial de Visor Universal: Compartir con dispositivos (LAN + QR).
 * El shell activa el botón «Dispositivos» y las opciones «Enviar a…» del menú
 * contextual de pestañas únicamente mientras este plugin esté habilitado.
 */
export const extensionId = 'visor-share';

export default function createPlugin() {
  return {
    destroy() {}
  };
}
