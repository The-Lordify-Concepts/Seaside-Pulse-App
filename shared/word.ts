// Reads the text and the tables of a Word document (.docx), without help from any outside service: the
// file never leaves the person's own phone or computer. A .docx is a zip file with the text as XML.

/** The tables as rows of cells, each cell as its lines. The rest as single lines, in order. */
export interface WordText { lines: string[]; tables: string[][][][] }

const MAX_FILE = 15_000_000;
const MAX_TEXT = 40_000_000;

export class WordError extends Error {}
const notWord = () => new WordError('This is not a Word document that can be read. Open it in Word, choose “Save as” and the type “Word Document (.docx)”, then try again.');

/** One file from inside a zip. */
async function unzip(data: Uint8Array, name: string): Promise<string | undefined> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  const stop = Math.max(0, end - 65_536);
  while (end >= stop && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) throw notWord();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw notWord();
    const [method, size, full] = [v.getUint16(at + 10, true), v.getUint32(at + 20, true), v.getUint32(at + 24, true)];
    const nameLength = v.getUint16(at + 28, true);
    if (new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength)) === name) {
      if (full > MAX_TEXT) throw new WordError('This document is too long to read here.');
      const o = v.getUint32(at + 42, true);
      const from = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
      const raw = data.slice(from, from + size);
      if (method === 0) return new TextDecoder().decode(raw);
      if (method !== 8) throw notWord();
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return undefined;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (t: string) => t.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITY[e] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const tidy = (t: string) => t.replace(/[\s\u00a0\ufffd]+/g, ' ').trim();

/** The visible text of word/document.xml. */
export function readWordXml(xml: string): WordText {
  const out: WordText = { lines: [], tables: [] };
  const tables: string[][][][] = []; // open tables; a table inside a cell counts as text of that cell
  const paragraphs: string[] = [];
  let skip = 0; // the second version of a drawing, kept for old programs
  const put = (text: string) => {
    const cell = tables[0]?.at(-1)?.at(-1);
    for (const l of text.split('\n')) { const t = tidy(l); if (t) (cell || out.lines).push(t); }
  };
  for (const m of xml.matchAll(/<(\/?)(?:w|mc):(tbl|tr|tc|p|t|tab|br|cr|noBreakHyphen|Fallback)(?:\s[^<>]*?)?(\/?)>([^<]*)/g)) {
    const [, close, tag, self, text] = m;
    if (tag === 'Fallback') { if (!self) skip += close ? -1 : 1; continue; }
    if (skip) continue;
    const add = (t: string) => { if (paragraphs.length) paragraphs[paragraphs.length - 1] += t; };
    if (tag === 't') { if (!close && !self) add(plain(text)); }
    else if (tag === 'tab') add(' ');
    else if (tag === 'br' || tag === 'cr') add('\n');
    else if (tag === 'noBreakHyphen') add('-');
    else if (tag === 'p') { if (self) continue; if (close) put(paragraphs.pop() || ''); else paragraphs.push(''); }
    else if (self) continue;
    else if (tag === 'tbl') { if (!close) tables.push([]); else { const t = tables.pop(); if (!tables.length && t?.length) out.tables.push(t); } }
    else if (tables.length === 1 && !close) { if (tag === 'tr') tables[0].push([]); else tables[0].at(-1)?.push([]); }
  }
  return out;
}

export async function readWordFile(file: Blob): Promise<WordText> {
  if (file.size > MAX_FILE) throw new WordError('This file is too large. Remove its pictures and try again.');
  let xml: string | undefined;
  try { xml = await unzip(new Uint8Array(await file.arrayBuffer()), 'word/document.xml'); } catch (e) { throw e instanceof WordError ? e : notWord(); }
  if (!xml) throw notWord();
  const text = readWordXml(xml);
  if (!text.lines.length && !text.tables.length) throw new WordError('No text was found in this document. If it is a photo or a scan, please type it out first.');
  return text;
}

export const isWordFile = (f: { name: string }) => /\.docx$/i.test(f.name);
/** Old Word files, PDF and Excel files cannot be read; says what to do instead. */
export const cannotRead = (f: { name: string }): string | undefined =>
  /\.(doc|rtf|odt)$/i.test(f.name) ? 'This is an older kind of document. Open it in Word, choose “Save as” and the type “Word Document (.docx)”, then try again.'
    : /\.(xlsx?|ods)$/i.test(f.name) ? 'This is an Excel file. In Excel, choose “Save as” and the type “CSV”, then try again.'
    : /\.(pdf|jpe?g|png|heic)$/i.test(f.name) ? 'PDF files and photos cannot be read. Please use the Word document (.docx) itself.'
    : undefined;

/** The largest table as rows of plain cells, for lists of people. */
export const wordRows = (w: WordText): string[][] => [...w.tables].sort((a, b) => b.length - a.length)[0]?.map((r) => r.map((c) => c.join(' '))) || [];
