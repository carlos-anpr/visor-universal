/**
 * Generador estándar de códigos QR (ISO/IEC 18004, Modelo 2, modo Byte, ECC M).
 * Sin dependencias externas; devuelve una matriz booleana o un SVG nítido.
 */

interface VersionSpec {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocksGroup1: number;
  dataGroup1: number;
  blocksGroup2: number;
  dataGroup2: number;
  alignment: readonly number[];
}

// Tablas oficiales ISO/IEC 18004 para nivel de corrección M (versiones 1..10, hasta 213 bytes).
const VERSIONS_M: readonly VersionSpec[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 10, blocksGroup1: 1, dataGroup1: 16, blocksGroup2: 0, dataGroup2: 0, alignment: [] },
  { version: 2, totalCodewords: 44, ecPerBlock: 16, blocksGroup1: 1, dataGroup1: 28, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 18] },
  { version: 3, totalCodewords: 70, ecPerBlock: 26, blocksGroup1: 1, dataGroup1: 44, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 22] },
  { version: 4, totalCodewords: 100, ecPerBlock: 18, blocksGroup1: 2, dataGroup1: 32, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 26] },
  { version: 5, totalCodewords: 134, ecPerBlock: 24, blocksGroup1: 2, dataGroup1: 43, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 30] },
  { version: 6, totalCodewords: 172, ecPerBlock: 16, blocksGroup1: 4, dataGroup1: 27, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 34] },
  { version: 7, totalCodewords: 196, ecPerBlock: 18, blocksGroup1: 4, dataGroup1: 31, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecPerBlock: 22, blocksGroup1: 2, dataGroup1: 38, blocksGroup2: 2, dataGroup2: 39, alignment: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecPerBlock: 22, blocksGroup1: 3, dataGroup1: 36, blocksGroup2: 2, dataGroup2: 37, alignment: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecPerBlock: 26, blocksGroup1: 4, dataGroup1: 43, blocksGroup2: 1, dataGroup2: 44, alignment: [6, 28, 50] }
];

// Aritmética GF(256) con polinomio primitivo 0x11d.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]!;
      next[j + 1] ^= gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function pushBits(bits: number[], value: number, count: number): void {
  for (let i = count - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
}

function pickVersion(byteLength: number): VersionSpec {
  for (const spec of VERSIONS_M) {
    const capacity = spec.blocksGroup1 * spec.dataGroup1 + spec.blocksGroup2 * spec.dataGroup2;
    const countBits = spec.version <= 9 ? 8 : 16;
    const totalBits = 4 + countBits + byteLength * 8;
    if (totalBits <= capacity * 8) {
      return spec;
    }
  }
  throw new Error('Contenido demasiado largo para el código QR.');
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const capacity = spec.blocksGroup1 * spec.dataGroup1 + spec.blocksGroup2 * spec.dataGroup2;
  const bits: number[] = [];
  // Modo Byte (0100)
  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bits, bytes[i]!, 8);
  }
  // Terminador (hasta 4 ceros)
  const maxBits = capacity * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminator; i += 1) {
    bits.push(0);
  }
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  const codewords = new Uint8Array(capacity);
  let byteIndex = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | bits[i + b]!;
    }
    codewords[byteIndex++] = val;
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (byteIndex < capacity) {
    codewords[byteIndex++] = pads[p++ & 1]!;
  }
  return codewords;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.blocksGroup1; i += 1) {
    const slice = data.subarray(offset, offset + spec.dataGroup1);
    offset += spec.dataGroup1;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.blocksGroup2; i += 1) {
    const slice = data.subarray(offset, offset + spec.dataGroup2);
    offset += spec.dataGroup2;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const maxDataLen = Math.max(spec.dataGroup1, spec.dataGroup2);
  const out = new Uint8Array(spec.totalCodewords);
  let k = 0;
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        out[k++] = block[i]!;
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      out[k++] = ec[i]!;
    }
  }
  return out;
}

function formatBitsM(mask: number): number {
  // ECC M = 00
  const data = (0b00 << 3) | (mask & 7);
  let rem = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = pickVersion(bytes.length);
  const size = spec.version * 4 + 17;
  const codewords = interleaveCodewords(encodeDataCodewords(bytes, spec), spec);

  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean): void => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r]![c] = dark;
      isFunc[r]![c] = true;
    }
  };

  // Patrones de búsqueda (finders) + separadores
  const drawFinder = (top: number, left: number): void => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(top + dr, left + dc, inOuter && (onBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Patrones de alineamiento
  for (const r of spec.alignment) {
    for (const c of spec.alignment) {
      if (isFunc[r]![c]) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Patrones de temporización
  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunc[6]![i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i]![6]) setFunc(i, 6, i % 2 === 0);
  }

  // Reservar formato + módulo oscuro fijo
  for (let i = 0; i <= 8; i += 1) {
    if (!isFunc[8]![i]) setFunc(8, i, false);
    if (!isFunc[i]![8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i += 1) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Información de versión (versiones >= 7)
  if (spec.version >= 7) {
    const vbits = versionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vbits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Colocar bits de datos en zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right = 5;
    }
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (!isFunc[r]![c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx += 1;
          }
          modules[r]![c] = dark;
        }
      }
    }
  }

  // Elegir la mejor máscara (0..7) minimizando penalización de rachas y balance
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const penalty = evaluateMask(modules, isFunc, mask);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunc[r]![c] && maskCondition(bestMask, r, c)) {
        modules[r]![c] = !modules[r]![c];
      }
    }
  }

  // Escribir bits de formato para bestMask (ISO/IEC 18004 Fig. 25: bit 14 = MSB, bit 0 = LSB)
  const fbits = formatBitsM(bestMask);
  const fbit = (pos: number): boolean => ((fbits >>> pos) & 1) === 1;

  // Copia 1 (alrededor del finder superior izquierdo): 14..7 en fila 8, 6..0 en col 8
  for (let i = 0; i <= 5; i += 1) setFunc(8, i, fbit(14 - i));
  setFunc(8, 7, fbit(8));
  setFunc(8, 8, fbit(7));
  setFunc(7, 8, fbit(6));
  for (let i = 0; i <= 5; i += 1) setFunc(5 - i, 8, fbit(5 - i));

  // Copia 2 (abajo izquierda: bits 14..8; arriba derecha: bits 7..0)
  for (let i = 0; i <= 6; i += 1) setFunc(size - 1 - i, 8, fbit(14 - i));
  for (let i = 0; i <= 7; i += 1) setFunc(8, size - 8 + i, fbit(7 - i));
  setFunc(size - 8, 8, true);

  return modules;
}

function evaluateMask(modules: boolean[][], isFunc: boolean[][], mask: number): number {
  const size = modules.length;
  const cell = (r: number, c: number): boolean =>
    isFunc[r]![c] ? modules[r]![c]! : modules[r]![c]! !== maskCondition(mask, r, c);

  let penalty = 0;
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    let runColor = cell(r, 0);
    let runLen = 1;
    if (runColor) darkCount += 1;
    for (let c = 1; c < size; c += 1) {
      const cur = cell(r, c);
      if (cur) darkCount += 1;
      if (cur === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = cur;
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = cell(0, c);
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      const cur = cell(r, c);
      if (cur === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = cur;
        runLen = 1;
      }
    }
  }
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = cell(r, c);
      if (v === cell(r, c + 1) && v === cell(r + 1, c) && v === cell(r + 1, c + 1)) {
        penalty += 3;
      }
    }
  }
  const ratio = Math.abs((darkCount * 100) / (size * size) - 50);
  penalty += Math.floor(ratio / 5) * 10;
  return penalty;
}

/** Genera un SVG autocontenido con zona de silencio de 4 módulos (estándar QR). */
export function renderQrSvg(text: string, label = 'Código QR'): string {
  const matrix = encodeQrMatrix(text);
  const size = matrix.length;
  const quiet = 4;
  const dim = size + quiet * 2;
  const paths: string[] = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r]![c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths.join('')}" fill="#111318"/></svg>`;
}
