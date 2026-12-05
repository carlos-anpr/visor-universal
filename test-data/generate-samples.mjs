#!/usr/bin/env node
/**
 * Genera los PDFs de prueba de Visor Universal.
 *
 *   node generate-samples.mjs
 *
 * Salidas (en esta misma carpeta):
 *   - muestra-6-paginas.pdf  (6 páginas A4, contenido en español, formulario y
 *                             cabeceras de color distinto por página)
 *   - anexo-2-paginas.pdf    (2 páginas A4 para probar «Anexar otro PDF»)
 *
 * Todo el texto visible usa caracteres WinAnsi (áéíóúñÑü¿¡€) para que las
 * fuentes estándar de PDF y la extracción de texto de PDF.js funcionen siempre.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const OUT_DIR = path.dirname(fileURLToPath(import.meta.url));

/** A4 en puntos PostScript (72 ppp). */
const A4 = { width: 595.28, height: 841.89 };

const MARGEN_X = 48;
const ANCHO_TEXTO = A4.width - MARGEN_X * 2;

const COLORES_CABECERA = [
  rgb(0.15, 0.39, 0.92), // azul
  rgb(0.09, 0.6, 0.4), // verde
  rgb(0.9, 0.45, 0.05), // naranja
  rgb(0.45, 0.29, 0.85), // violeta
  rgb(0.78, 0.16, 0.22), // rojo
  rgb(0.05, 0.52, 0.6) // turquesa
];

const TINTA = rgb(0.12, 0.16, 0.23);
const TINTA_SUAVE = rgb(0.35, 0.4, 0.48);
const ACENTO = rgb(0.15, 0.39, 0.92);
const PAPEL_FORMULARIO = rgb(0.97, 0.98, 1);

// ---------------------------------------------------------------------------
// Utilidades de dibujo (las fuentes se pasan siempre de forma explícita)
// ---------------------------------------------------------------------------

/** Divide un texto en líneas que caben en `ancho` puntos. */
function envolverTexto(texto, fuente, tamano, ancho) {
  const palabras = String(texto).split(/\s+/).filter(Boolean);
  const lineas = [];
  let actual = '';

  for (const palabra of palabras) {
    const candidata = actual ? `${actual} ${palabra}` : palabra;
    if (fuente.widthOfTextAtSize(candidata, tamano) <= ancho) {
      actual = candidata;
      continue;
    }
    if (actual) {
      lineas.push(actual);
    }
    // Una palabra más ancha que la caja se parte por caracteres.
    if (fuente.widthOfTextAtSize(palabra, tamano) > ancho) {
      let trozo = '';
      for (const caracter of palabra) {
        if (fuente.widthOfTextAtSize(trozo + caracter, tamano) > ancho && trozo) {
          lineas.push(trozo);
          trozo = caracter;
        } else {
          trozo += caracter;
        }
      }
      actual = trozo;
    } else {
      actual = palabra;
    }
  }

  if (actual) {
    lineas.push(actual);
  }
  return lineas;
}

/**
 * Dibuja texto con salto de línea automático y devuelve la coordenada Y
 * de la próxima línea (ya con el interlineado aplicado).
 */
function dibujarParrafo(page, texto, opciones) {
  const {
    x = MARGEN_X,
    y,
    ancho = ANCHO_TEXTO,
    fuente,
    tamano = 12,
    color = TINTA,
    interlineado = 1.45,
    espaciadoParrafo = 0
  } = opciones;

  const paso = tamano * interlineado;
  let cursorY = y;

  for (const linea of envolverTexto(texto, fuente, tamano, ancho)) {
    page.drawText(linea, { x, y: cursorY, size: tamano, font: fuente, color });
    cursorY -= paso;
  }

  return cursorY - espaciadoParrafo;
}

/** Cabecera de página con color propio y número grande y visible. */
function dibujarCabecera(page, indice, total, etiqueta, color, fuentes) {
  const { width, height } = page.getSize();
  const alto = 118;

  page.drawRectangle({
    x: 0,
    y: height - alto,
    width,
    height: alto,
    color
  });

  // Franja inferior más oscura para dar profundidad.
  page.drawRectangle({
    x: 0,
    y: height - alto,
    width,
    height: 8,
    color: rgb(0, 0, 0),
    opacity: 0.18
  });

  page.drawText(etiqueta, {
    x: 40,
    y: height - 82,
    size: 40,
    font: fuentes.cabecera,
    color: rgb(1, 1, 1)
  });

  page.drawText('Visor Universal', {
    x: 42,
    y: height - 106,
    size: 12,
    font: fuentes.cuerpo,
    color: rgb(1, 1, 1),
    opacity: 0.9
  });

  const contador = `Página ${indice} de ${total}`;
  const anchoContador = fuentes.cuerpo.widthOfTextAtSize(contador, 12);
  page.drawText(contador, {
    x: width - 40 - anchoContador,
    y: height - 46,
    size: 12,
    font: fuentes.cuerpo,
    color: rgb(1, 1, 1),
    opacity: 0.92
  });
}

/** Pie de página común. */
function dibujarPie(page, indice, total, documento, fuentes) {
  const { width } = page.getSize();
  page.drawLine({
    start: { x: 40, y: 52 },
    end: { x: width - 40, y: 52 },
    thickness: 0.6,
    color: rgb(0.8, 0.84, 0.9)
  });
  page.drawText(`${documento} · Página ${indice} de ${total}`, {
    x: 40,
    y: 36,
    size: 9,
    font: fuentes.cuerpo,
    color: TINTA_SUAVE
  });
  page.drawText('Documento de prueba', {
    x: width - 40 - fuentes.cuerpo.widthOfTextAtSize('Documento de prueba', 9),
    y: 36,
    size: 9,
    font: fuentes.cuerpo,
    color: TINTA_SUAVE
  });
}

/** Caja con borde para el formulario y la zona de firma. */
function dibujarCaja(page, { x, y, width, height, color = rgb(0.78, 0.83, 0.92) }) {
  page.drawRectangle({
    x,
    y,
    width,
    height,
    borderColor: color,
    borderWidth: 0.8,
    color: PAPEL_FORMULARIO
  });
}

/** Bloque de viñetas. */
function dibujarVineta(page, texto, y, fuentes, opciones = {}) {
  return dibujarParrafo(page, `•  ${texto}`, {
    x: MARGEN_X + (opciones.sangria ?? 6),
    y,
    ancho: ANCHO_TEXTO - (opciones.sangria ?? 6),
    fuente: fuentes.cuerpo,
    tamano: opciones.tamano ?? 11.5,
    color: opciones.color ?? TINTA,
    interlineado: 1.5
  });
}

// ---------------------------------------------------------------------------
// Documento principal: 6 páginas
// ---------------------------------------------------------------------------

async function crearMuestra6Paginas() {
  const doc = await PDFDocument.create();
  doc.setTitle('Documento de muestra — Visor Universal');
  doc.setAuthor('Visor Universal');
  doc.setSubject('PDF de prueba de 6 páginas para el Visor Universal');
  doc.setKeywords([
    'Visor Universal',
    'prueba',
    '6 páginas',
    'Arquitectura de plugins',
    'formulario'
  ]);
  doc.setCreator('Visor Universal · generate-samples.mjs');
  doc.setProducer('pdf-lib (Visor Universal)');

  const fuentes = {
    cabecera: await doc.embedFont(StandardFonts.HelveticaBold),
    cuerpo: await doc.embedFont(StandardFonts.Helvetica),
    negrita: await doc.embedFont(StandardFonts.HelveticaBold)
  };

  const total = 6;

  for (let indice = 1; indice <= total; indice += 1) {
    const page = doc.addPage([A4.width, A4.height]);
    dibujarCabecera(page, indice, total, `PÁGINA ${indice}`, COLORES_CABECERA[indice - 1], fuentes);
    dibujarPie(page, indice, total, 'Documento de muestra', fuentes);

    let y = A4.height - 164;

    // Cada página incluye siempre el nombre de la aplicación (buscable).
    y = dibujarParrafo(page, 'Visor Universal', {
      y,
      fuente: fuentes.negrita,
      tamano: 17,
      color: ACENTO,
      espaciadoParrafo: 6
    });

    if (indice === 1) {
      y = dibujarParrafo(
        page,
        'Bienvenido al documento de prueba del Visor Universal. Este archivo tiene exactamente seis páginas A4 pensadas para comprobar de un vistazo la navegación, la búsqueda, el zoom y los modos de vista a una y a dos páginas.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 10 }
      );

      y = dibujarParrafo(page, 'Arquitectura de plugins', {
        y,
        fuente: fuentes.negrita,
        tamano: 14,
        espaciadoParrafo: 8
      });

      y = dibujarParrafo(
        page,
        'Cada tipo de documento se muestra mediante un plugin instalable en caliente. El plugin oficial Visor PDF implementa lectura, búsqueda, edición básica y guardado, y se puede desactivar o reinstalar sin cerrar la aplicación.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 12 }
      );

      const pistas = [
        'Use el buscador (Ctrl+F) y escriba «Visor Universal»: el contador debe avanzar de «1 de 6» a «6 de 6».',
        'Alterne entre «1 página», «2 páginas» y «2 páginas (al revés)» para comprobar el orden [1 | 2] y [2 | 1].',
        'Pruebe el zoom, las miniaturas, el índice lateral y el cambio de tema claro/oscuro.',
        'Pulse «Editar» para añadir texto, tapar una errata con el corrector o firmar a mano alzada.'
      ];
      for (const pista of pistas) {
        y = dibujarVineta(page, pista, y, fuentes);
      }
    }

    if (indice === 2) {
      y = dibujarParrafo(page, 'Caracteres especiales: áéíóú ñ Ñ ¿¡ €', {
        y,
        fuente: fuentes.negrita,
        tamano: 20,
        color: rgb(0.09, 0.6, 0.4),
        espaciadoParrafo: 14
      });

      y = dibujarParrafo(
        page,
        'Esta página comprueba que la capa de texto conserva los acentos y los signos propios del español. Seleccione este párrafo y cópielo: debería conservar «canción», «pingüino», «niñez», «¿Quién?», «¡Atención!» y el símbolo del euro (€).',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 12 }
      );

      y = dibujarParrafo(
        page,
        'También sirve para verificar que la búsqueda encuentra palabras con tilde y que el resaltado cae exactamente sobre la coincidencia, sin desplazarse de línea.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 16 }
      );

      dibujarCaja(page, { x: MARGEN_X, y: y - 104, width: ANCHO_TEXTO, height: 92 });
      page.drawText('Ejemplo de bloque de texto', {
        x: MARGEN_X + 16,
        y: y - 40,
        size: 12,
        font: fuentes.negrita,
        color: TINTA
      });
      page.drawText('Párrafo de apoyo con áéíóú, ñ, Ñ, ¿¡ y € dentro de una caja.', {
        x: MARGEN_X + 16,
        y: y - 60,
        size: 11,
        font: fuentes.cuerpo,
        color: TINTA_SUAVE
      });
      y -= 128;
    }

    if (indice === 3) {
      y = dibujarParrafo(page, 'Arquitectura de plugins', {
        y,
        fuente: fuentes.negrita,
        tamano: 16,
        color: rgb(0.9, 0.45, 0.05),
        espaciadoParrafo: 10
      });

      y = dibujarParrafo(
        page,
        'Un plugin es un archivo .uvplugin (un ZIP estándar) con un manifest.json en la raíz. El manifiesto declara el identificador, el nombre, la versión, las extensiones que atiende, el módulo de entrada, las hojas de estilo y las capacidades permitidas.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 10 }
      );

      y = dibujarParrafo(
        page,
        'El host en Rust valida el manifiesto, copia el paquete al directorio de plugins del usuario y lo sirve a la interfaz mediante el protocolo uvplugin://. Así, un plugin instalado en caliente aparece al instante en el Gestor de Plugins y abre sus documentos sin reiniciar.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 14 }
      );

      dibujarCaja(page, { x: MARGEN_X, y: y - 118, width: ANCHO_TEXTO, height: 104 });
      const lineasCodigo = [
        'manifest.json  ->  id, extensions, entry, styles',
        'viewer.js      ->  export function createPlugin(container, host)',
        'viewer.css     ->  estilos con variables --uv-*'
      ];
      lineasCodigo.forEach((linea, i) => {
        page.drawText(linea, {
          x: MARGEN_X + 16,
          y: y - 40 - i * 24,
          size: 11,
          font: fuentes.cuerpo,
          color: TINTA
        });
      });
      y -= 142;
    }

    if (indice === 4) {
      y = dibujarParrafo(page, 'Formulario rápido de prueba', {
        y,
        fuente: fuentes.negrita,
        tamano: 18,
        color: rgb(0.45, 0.29, 0.85),
        espaciadoParrafo: 8
      });

      y = dibujarParrafo(
        page,
        'Use esta página para probar la edición: añada texto encima de las líneas, tape un error con el corrector, resalte una frase y firme a mano alzada dentro del recuadro. Después guarde con Ctrl+S y vuelva a abrir el archivo.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 18 }
      );

      const campos = [
        'Nombre: ______________________________________',
        'Fecha: _______________________________________',
        'Firma:'
      ];
      for (const campo of campos) {
        y = dibujarParrafo(page, campo, {
          y,
          fuente: fuentes.cuerpo,
          tamano: 13,
          interlineado: 1.6,
          espaciadoParrafo: 10
        });
      }

      dibujarCaja(page, {
        x: MARGEN_X,
        y: y - 132,
        width: ANCHO_TEXTO,
        height: 122,
        color: rgb(0.7, 0.76, 0.88)
      });
      page.drawText('Zona de firma manuscrita', {
        x: MARGEN_X + 14,
        y: y - 30,
        size: 10,
        font: fuentes.cuerpo,
        color: TINTA_SUAVE
      });
      y -= 156;

      dibujarParrafo(
        page,
        'Sugerencia: escriba «Visor Universal» dentro del recuadro con la herramienta de texto y compruebe que la búsqueda también encuentra el texto añadido después de guardar.',
        { y, fuente: fuentes.cuerpo, tamano: 11, color: TINTA_SUAVE }
      );
    }

    if (indice === 5) {
      y = dibujarParrafo(page, 'Arquitectura de plugins', {
        y,
        fuente: fuentes.negrita,
        tamano: 16,
        color: rgb(0.78, 0.16, 0.22),
        espaciadoParrafo: 10
      });

      y = dibujarParrafo(
        page,
        'Los plugins se empaquetan con la herramienta uv-pack, que valida el manifiesto y comprueba que existen el módulo de entrada, las hojas de estilo y el backend opcional antes de crear el ZIP.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 10 }
      );

      y = dibujarParrafo(
        page,
        'La instalación puede hacerse desde el Gestor de Plugins o arrastrando un archivo .uvplugin sobre la ventana. El host guarda el estado (activado o desactivado) y resuelve qué plugin corresponde a cada extensión al abrir un documento.',
        { y, fuente: fuentes.cuerpo, espaciadoParrafo: 16 }
      );

      const filas = [
        ['Extensión', 'Plugin', 'Estado'],
        ['pdf', 'visor.pdf', 'Incluido'],
        ['txt', 'test.txt', 'Plugin de prueba']
      ];
      const anchosColumna = [150, 170, ANCHO_TEXTO - 320];
      let filaY = y;
      filas.forEach((fila, i) => {
        const esCabecera = i === 0;
        if (esCabecera) {
          page.drawRectangle({
            x: MARGEN_X,
            y: filaY - 6,
            width: ANCHO_TEXTO,
            height: 26,
            color: rgb(0.93, 0.95, 0.99)
          });
        }
        let x = MARGEN_X + 8;
        fila.forEach((celda, j) => {
          page.drawText(celda, {
            x,
            y: filaY,
            size: 11,
            font: esCabecera ? fuentes.negrita : fuentes.cuerpo,
            color: TINTA
          });
          x += anchosColumna[j];
        });
        filaY -= 28;
      });
      y = filaY - 16;
    }

    if (indice === 6) {
      y = dibujarParrafo(page, 'Fin del documento: lista de comprobación', {
        y,
        fuente: fuentes.negrita,
        tamano: 16,
        color: rgb(0.05, 0.52, 0.6),
        espaciadoParrafo: 12
      });

      const comprobaciones = [
        'La búsqueda de «Visor Universal» recorre las seis páginas y muestra «6 de 6».',
        'El modo «2 páginas (al revés)» ordena las parejas como [2 | 1], [4 | 3] y [6 | 5].',
        'El modo «2 páginas (portada)» deja la página 1 sola y empareja [2 | 3] y [4 | 5].',
        'Las miniaturas permiten rotar, reordenar, eliminar y anexar otro PDF.',
        'El texto añadido, el corrector, el resaltado y la firma se guardan de verdad en el archivo.',
        'El índice lateral muestra «Este documento no contiene índice» si no hay marcadores.'
      ];
      for (const item of comprobaciones) {
        y = dibujarParrafo(page, `[ ]  ${item}`, {
          x: MARGEN_X + 4,
          y,
          ancho: ANCHO_TEXTO - 4,
          fuente: fuentes.cuerpo,
          tamano: 11.5,
          interlineado: 1.55
        });
      }

      y -= 10;
      dibujarParrafo(
        page,
        'Gracias por probar el Visor Universal. Este PDF se genera automáticamente con test-data/generate-samples.mjs.',
        { y, fuente: fuentes.cuerpo, tamano: 11, color: TINTA_SUAVE }
      );
    }
  }

  return doc.save();
}

// ---------------------------------------------------------------------------
// Anexo: 2 páginas
// ---------------------------------------------------------------------------

async function crearAnexo2Paginas() {
  const doc = await PDFDocument.create();
  doc.setTitle('Anexo de prueba — Visor Universal');
  doc.setAuthor('Visor Universal');
  doc.setSubject('PDF de 2 páginas para probar «Anexar otro PDF»');
  doc.setKeywords(['Visor Universal', 'anexo', '2 páginas', 'prueba']);

  const fuentes = {
    cabecera: await doc.embedFont(StandardFonts.HelveticaBold),
    cuerpo: await doc.embedFont(StandardFonts.Helvetica),
    negrita: await doc.embedFont(StandardFonts.HelveticaBold)
  };

  const total = 2;
  const etiquetas = ['ANEXO A', 'ANEXO B'];
  const colores = [rgb(0.16, 0.36, 0.6), rgb(0.36, 0.28, 0.55)];

  for (let indice = 1; indice <= total; indice += 1) {
    const page = doc.addPage([A4.width, A4.height]);
    dibujarCabecera(page, indice, total, etiquetas[indice - 1], colores[indice - 1], fuentes);
    dibujarPie(page, indice, total, 'Anexo de prueba', fuentes);

    let y = A4.height - 170;
    y = dibujarParrafo(page, `Anexo ${indice === 1 ? 'A' : 'B'}`, {
      y,
      fuente: fuentes.negrita,
      tamano: 24,
      color: ACENTO,
      espaciadoParrafo: 6
    });

    y = dibujarParrafo(page, 'Visor Universal', {
      y,
      fuente: fuentes.negrita,
      tamano: 13,
      color: TINTA_SUAVE,
      espaciadoParrafo: 14
    });

    y = dibujarParrafo(
      page,
      indice === 1
        ? 'Este anexo de dos páginas sirve para probar la acción «Anexar otro PDF» del plugin Visor PDF. Abra el documento principal de seis páginas, despliegue el panel de miniaturas y elija «+ Anexar otro PDF»; seleccione este archivo y compruebe que se añaden dos páginas nuevas al final.'
        : 'Segunda página del anexo. Después de anexar, guarde el documento como una copia y vuelva a abrirlo: las ocho páginas resultantes deben conservar su orden, su rotación y su contenido. También puede combinar esta prueba con el reordenamiento y el borrado de páginas.',
      { y, fuente: fuentes.cuerpo, espaciadoParrafo: 14 }
    );

    dibujarCaja(page, { x: MARGEN_X, y: y - 150, width: ANCHO_TEXTO, height: 138 });
    page.drawText('Comprobaciones de esta página', {
      x: MARGEN_X + 16,
      y: y - 34,
      size: 12,
      font: fuentes.negrita,
      color: TINTA
    });
    const items =
      indice === 1
        ? [
            'El anexo se añade al final del documento.',
            'El número total de páginas aumenta en dos.',
            'El documento queda marcado como modificado hasta guardar.'
          ]
        : [
            'El orden de las páginas se mantiene tras guardar.',
            'La rotación de cada página se conserva.',
            'La búsqueda encuentra «Visor Universal» en el anexo.'
          ];
    items.forEach((item, i) => {
      page.drawText(`•  ${item}`, {
        x: MARGEN_X + 16,
        y: y - 62 - i * 24,
        size: 11,
        font: fuentes.cuerpo,
        color: TINTA_SUAVE
      });
    });
  }

  return doc.save();
}

// ---------------------------------------------------------------------------

async function main() {
  const salidas = [
    { nombre: 'muestra-6-paginas.pdf', bytes: await crearMuestra6Paginas() },
    { nombre: 'anexo-2-paginas.pdf', bytes: await crearAnexo2Paginas() }
  ];

  for (const { nombre, bytes } of salidas) {
    const destino = path.join(OUT_DIR, nombre);
    await fs.writeFile(destino, bytes);
    const kb = (bytes.length / 1024).toFixed(1).replace('.', ',');
    console.log(`✔ ${nombre} — ${kb} KB`);
  }
}

main().catch((error) => {
  console.error('No se pudieron generar los PDFs de prueba:', error);
  process.exitCode = 1;
});
