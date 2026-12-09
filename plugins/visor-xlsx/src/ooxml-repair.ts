/**
 * Reparaciones de paquetes OOXML válidos que `exceljs` 4.4 no sabe leer.
 *
 * Algunos generadores escriben los dibujos (`xl/drawings/*.xml`) con el espacio de nombres
 * `spreadsheetDrawing` como predeterminado (`<wsDr xmlns="…">`) en lugar de con el prefijo
 * `xdr:`. Es XML correcto y Excel lo abre, pero `exceljs` solo reconoce `xdr:wsDr` y falla
 * con «Cannot read properties of undefined (reading 'anchors')».
 */
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';

/** Añade el prefijo `xdr:` a un dibujo cuyo espacio de nombres predeterminado es el de
 *  dibujo de hoja; devuelve `undefined` si no hace falta (o si no es seguro hacerlo). */
export function prefixDrawingXml(xml: string): string | undefined {
  if (!xml.includes(`xmlns="${DRAWING_NS}"`)) return undefined;
  // Con más de un espacio de nombres predeterminado no se puede reescribir a ciegas.
  if ((xml.match(/\sxmlns="/g) ?? []).length !== 1) return undefined;
  return xml
    .replace(/<(\/?)([A-Za-z_][\w.-]*)(?=[\s/>])/g, '<$1xdr:$2')
    .replace(`xmlns="${DRAWING_NS}"`, `xmlns:xdr="${DRAWING_NS}"`);
}

/** Devuelve el paquete con los dibujos normalizados, o `undefined` si no había nada que reparar.
 *  Usa el ZIP de SheetJS (ya incluido y sin `eval`, compatible con la CSP del plugin). */
export async function repairWorkbookPackage(bytes: Uint8Array): Promise<Uint8Array | undefined> {
  const { CFB } = await import('xlsx');
  const zip = CFB.read(bytes, { type: 'array' });
  let changed = false;
  zip.FullPaths.forEach((path: string, index: number) => {
    if (!/\/xl\/drawings\/[^/]+\.xml$/i.test(path)) return;
    const entry = zip.FileIndex[index];
    const fixed = prefixDrawingXml(new TextDecoder().decode(entry.content));
    if (fixed === undefined) return;
    entry.content = new TextEncoder().encode(fixed);
    entry.size = entry.content.length;
    changed = true;
  });
  return changed ? new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true })) : undefined;
}
