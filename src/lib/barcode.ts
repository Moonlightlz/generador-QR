/**
 * Linear (1D) barcode encoders and renderers.
 *
 * Same philosophy as the QR side: everything is encoded directly into the
 * symbol — no service, no redirect, no expiry. Rendering is a pure function of
 * the design, so the same input always produces the same bars.
 */

import type { GradientDirection } from './qr';

export type BarcodeFormat = 'code128' | 'ean13' | 'ean8' | 'upca' | 'code39' | 'itf';

export interface BarcodeDesign {
  value: string;
  format: BarcodeFormat;
  margin: number; // quiet zone, in modules (narrow bars)
  barHeightPct: number; // bar height as % of total width
  showText: boolean;
  colorStart: string;
  colorEnd: string;
  useGradient: boolean;
  gradientDirection: GradientDirection;
  bgColor: string;
  bgTransparent: boolean;
}

export interface Encoded {
  /** One entry per narrow module: true = bar, false = space. */
  bits: boolean[];
  /** Human readable text, including any check digit we computed. */
  text: string;
}

export class BarcodeError extends Error {}

export const BARCODE_FORMATS: { format: BarcodeFormat; label: string; hint: string }[] = [
  { format: 'code128', label: 'Code 128', hint: 'Texto y números, longitud libre' },
  { format: 'ean13', label: 'EAN-13', hint: '12 o 13 dígitos (productos)' },
  { format: 'ean8', label: 'EAN-8', hint: '7 u 8 dígitos (envases pequeños)' },
  { format: 'upca', label: 'UPC-A', hint: '11 o 12 dígitos (Norteamérica)' },
  { format: 'code39', label: 'Code 39', hint: 'A-Z, 0-9 y - . $ / + % espacio' },
  { format: 'itf', label: 'ITF', hint: 'Dígitos en cantidad par (logística)' },
];

// ---------- Code 128 ----------

// Element widths (bar,space,bar,space,bar,space) for values 0..106.
const CODE128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const START_C = 105;
const STOP = 106;

/** Expands a run of element widths into modules, starting with a bar. */
function widthsToBits(widths: string, out: boolean[]) {
  for (let i = 0; i < widths.length; i++) {
    const n = Number(widths[i]);
    for (let k = 0; k < n; k++) out.push(i % 2 === 0);
  }
}

function encodeCode128(value: string): Encoded {
  if (!value) throw new BarcodeError('Escribe el contenido del código de barras.');
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) {
      throw new BarcodeError(`Code 128 solo admite caracteres ASCII imprimibles. "${ch}" no es válido.`);
    }
  }

  // Code C packs two digits per symbol: use it when the whole value allows it.
  const useC = /^\d+$/.test(value) && value.length % 2 === 0;
  const start = useC ? START_C : START_B;
  const codes: number[] = [];
  if (useC) {
    for (let i = 0; i < value.length; i += 2) codes.push(Number(value.slice(i, i + 2)));
  } else {
    for (const ch of value) codes.push(ch.charCodeAt(0) - 32);
  }

  let sum = start;
  codes.forEach((c, i) => { sum += c * (i + 1); });
  const sequence = [start, ...codes, sum % 103, STOP];

  const bits: boolean[] = [];
  for (const code of sequence) widthsToBits(CODE128[code], bits);
  return { bits, text: value };
}

// ---------- EAN / UPC ----------

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN13_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function pushPattern(pattern: string, out: boolean[]) {
  for (const c of pattern) out.push(c === '1');
}

/** Mod-10 check digit. `oddWeight3` is true when the first digit weighs 3 (UPC-A/EAN-8). */
function mod10(digits: string, oddWeight3: boolean): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const weight = (i % 2 === 0) === oddWeight3 ? 3 : 1;
    sum += Number(digits[i]) * weight;
  }
  return (10 - (sum % 10)) % 10;
}

/** Normalizes a numeric code to `full` digits, appending or verifying the check digit. */
function withCheckDigit(value: string, full: number, oddWeight3: boolean, label: string): string {
  const digits = value.replace(/\s/g, '');
  if (!/^\d+$/.test(digits)) throw new BarcodeError(`${label} solo admite dígitos.`);
  if (digits.length === full - 1) return digits + mod10(digits, oddWeight3);
  if (digits.length === full) {
    const expected = mod10(digits.slice(0, full - 1), oddWeight3);
    if (Number(digits[full - 1]) !== expected) {
      throw new BarcodeError(`Dígito de control incorrecto en ${label}: debería ser ${expected}.`);
    }
    return digits;
  }
  throw new BarcodeError(`${label} necesita ${full - 1} o ${full} dígitos (tienes ${digits.length}).`);
}

function encodeEan13(value: string, label = 'EAN-13'): Encoded {
  const code = withCheckDigit(value, 13, false, label);
  const parity = EAN13_PARITY[Number(code[0])];
  const bits: boolean[] = [];
  pushPattern('101', bits);
  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    pushPattern(parity[i - 1] === 'L' ? EAN_L[d] : EAN_G[d], bits);
  }
  pushPattern('01010', bits);
  for (let i = 7; i <= 12; i++) pushPattern(EAN_R[Number(code[i])], bits);
  pushPattern('101', bits);
  return { bits, text: code };
}

function encodeEan8(value: string): Encoded {
  const code = withCheckDigit(value, 8, true, 'EAN-8');
  const bits: boolean[] = [];
  pushPattern('101', bits);
  for (let i = 0; i < 4; i++) pushPattern(EAN_L[Number(code[i])], bits);
  pushPattern('01010', bits);
  for (let i = 4; i < 8; i++) pushPattern(EAN_R[Number(code[i])], bits);
  pushPattern('101', bits);
  return { bits, text: code };
}

function encodeUpcA(value: string): Encoded {
  const code = withCheckDigit(value, 12, true, 'UPC-A');
  // UPC-A is EAN-13 with a leading zero: same bars, shorter human readable text.
  return { bits: encodeEan13('0' + code, 'UPC-A').bits, text: code };
}

// ---------- Code 39 ----------

const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
};

function encodeCode39(value: string): Encoded {
  const upper = value.toUpperCase();
  if (!upper) throw new BarcodeError('Escribe el contenido del código de barras.');
  const bits: boolean[] = [];
  const chars = ['*', ...upper.split(''), '*'];
  chars.forEach((ch, index) => {
    const pattern = CODE39[ch];
    if (!pattern) throw new BarcodeError(`Code 39 no admite "${ch}". Usa A-Z, 0-9, espacio y - . $ / + %`);
    for (let i = 0; i < pattern.length; i++) {
      const wide = pattern[i] === 'w';
      const isBar = i % 2 === 0;
      for (let k = 0; k < (wide ? 3 : 1); k++) bits.push(isBar);
    }
    if (index < chars.length - 1) bits.push(false); // narrow inter-character gap
  });
  return { bits, text: upper };
}

// ---------- Interleaved 2 of 5 ----------

const ITF_DIGITS = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];

function encodeItf(value: string): Encoded {
  const digits = value.replace(/\s/g, '');
  if (!digits) throw new BarcodeError('Escribe el contenido del código de barras.');
  if (!/^\d+$/.test(digits)) throw new BarcodeError('ITF solo admite dígitos.');
  // An odd count cannot be interleaved: pad with a leading zero, as readers expect.
  const code = digits.length % 2 === 0 ? digits : '0' + digits;

  const bits: boolean[] = [];
  pushPattern('1010', bits); // start
  for (let i = 0; i < code.length; i += 2) {
    const barPattern = ITF_DIGITS[Number(code[i])];
    const spacePattern = ITF_DIGITS[Number(code[i + 1])];
    for (let k = 0; k < 5; k++) {
      for (let n = 0; n < (barPattern[k] === 'w' ? 3 : 1); n++) bits.push(true);
      for (let n = 0; n < (spacePattern[k] === 'w' ? 3 : 1); n++) bits.push(false);
    }
  }
  bits.push(true, true, true, false, true); // stop: wide bar, narrow space, narrow bar
  return { bits, text: code };
}

// ---------- Public API ----------

export function encodeBarcode(value: string, format: BarcodeFormat): Encoded {
  switch (format) {
    case 'code128': return encodeCode128(value);
    case 'ean13': return encodeEan13(value);
    case 'ean8': return encodeEan8(value);
    case 'upca': return encodeUpcA(value);
    case 'code39': return encodeCode39(value);
    case 'itf': return encodeItf(value);
  }
}

/** Returns an error message for the current value, or null when it encodes fine. */
export function validateBarcode(value: string, format: BarcodeFormat): string | null {
  try {
    encodeBarcode(value, format);
    return null;
  } catch (err) {
    return err instanceof BarcodeError ? err.message : 'No se pudo generar el código de barras.';
  }
}

interface Layout {
  totalModules: number;
  moduleW: number;
  padV: number;
  barsH: number;
  textH: number;
  height: number;
}

function layout(design: BarcodeDesign, bits: boolean[], px: number): Layout {
  const totalModules = bits.length + design.margin * 2;
  const moduleW = px / totalModules;
  const padV = px * 0.035;
  const barsH = px * (design.barHeightPct / 100);
  const textH = design.showText ? px * 0.1 : 0;
  return { totalModules, moduleW, padV, barsH, textH, height: padV * 2 + barsH + textH };
}

function gradientCoords(dir: GradientDirection, w: number, h: number): [number, number, number, number] {
  if (dir === 'vertical') return [0, 0, 0, h];
  if (dir === 'horizontal') return [0, 0, w, 0];
  return [0, 0, w, h];
}

/** Renders the barcode to a canvas `px` wide; height follows the design. */
export function renderBarcodeCanvas(design: BarcodeDesign, px: number): HTMLCanvasElement {
  const { bits, text } = encodeBarcode(design.value, design.format);
  const { moduleW, padV, barsH, height } = layout(design, bits, px);

  // Bars in black on transparent, so the colorize pass can tint them.
  const ink = document.createElement('canvas');
  ink.width = px;
  ink.height = height;
  const ictx = ink.getContext('2d')!;
  ictx.fillStyle = '#000000';
  const off = design.margin * moduleW;
  let i = 0;
  while (i < bits.length) {
    if (!bits[i]) { i++; continue; }
    let run = 1;
    while (i + run < bits.length && bits[i + run]) run++;
    ictx.fillRect(off + i * moduleW, padV, run * moduleW, barsH);
    i += run;
  }

  const colored = document.createElement('canvas');
  colored.width = px;
  colored.height = height;
  const cctx = colored.getContext('2d')!;
  if (design.useGradient) {
    const [x0, y0, x1, y1] = gradientCoords(design.gradientDirection, px, height);
    const grad = cctx.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, design.colorStart);
    grad.addColorStop(1, design.colorEnd);
    cctx.fillStyle = grad;
  } else {
    cctx.fillStyle = design.colorStart;
  }
  cctx.fillRect(0, 0, px, height);
  cctx.globalCompositeOperation = 'destination-in';
  cctx.drawImage(ink, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  if (!design.bgTransparent) {
    ctx.fillStyle = design.bgColor;
    ctx.fillRect(0, 0, px, height);
  }
  ctx.drawImage(colored, 0, 0);

  if (design.showText) {
    const fontSize = px * 0.062;
    ctx.fillStyle = design.colorStart;
    ctx.font = `700 ${fontSize}px ui-monospace, "SFMono-Regular", Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px / 2, padV + barsH + fontSize * 0.85, px - off * 2);
  }
  return canvas;
}

/** Renders the barcode as a standalone vector SVG string. */
export function renderBarcodeSvg(design: BarcodeDesign, px: number): string {
  const { bits, text } = encodeBarcode(design.value, design.format);
  const { totalModules, moduleW, padV, barsH, height } = layout(design, bits, px);
  // Work in module units so the viewBox handles scaling.
  const u = (value: number) => value / moduleW;

  const rects: string[] = [];
  let i = 0;
  while (i < bits.length) {
    if (!bits[i]) { i++; continue; }
    let run = 1;
    while (i + run < bits.length && bits[i + run]) run++;
    rects.push(`<rect x="${design.margin + i}" y="${u(padV)}" width="${run}" height="${u(barsH)}"/>`);
    i += run;
  }

  let defs = '';
  let fill = design.colorStart;
  if (design.useGradient) {
    const [x0, y0, x1, y1] = gradientCoords(design.gradientDirection, 1, 1);
    defs =
      `<linearGradient id="g" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}">` +
      `<stop offset="0" stop-color="${design.colorStart}"/>` +
      `<stop offset="1" stop-color="${design.colorEnd}"/></linearGradient>`;
    fill = 'url(#g)';
  }

  const totalH = u(height);
  const bg = design.bgTransparent
    ? ''
    : `<rect width="${totalModules}" height="${totalH}" fill="${design.bgColor}"/>`;

  let label = '';
  if (design.showText) {
    const fontSize = u(px * 0.062);
    label =
      `<text x="${totalModules / 2}" y="${u(padV + barsH) + fontSize * 0.85}" fill="${design.colorStart}" ` +
      `font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700" ` +
      `font-size="${fontSize}" text-anchor="middle" dominant-baseline="middle">${text}</text>`;
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${Math.round(height)}" ` +
    `viewBox="0 0 ${totalModules} ${totalH}" shape-rendering="crispEdges">` +
    `<defs>${defs}</defs>${bg}<g fill="${fill}">${rects.join('')}</g>${label}</svg>`
  );
}
