// PULSE – lightweight CSV helpers (shared by browser and server)

export type CsvCell = string | number | boolean | null | undefined;

/**
 * Cells starting with = + - @ are treated as formulas by Excel/Sheets.
 * Names and notes are user-entered, so we neutralise them (CSV injection).
 */
const neutralise = (value: string): string => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export const csvEscape = (cell: CsvCell): string => {
  if (cell === null || cell === undefined) return '';
  let text = String(cell);
  // numbers like -5 are legitimate; only user text needs neutralising
  if (typeof cell === 'string') text = neutralise(text);
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
};

export const toCsv = (rows: CsvCell[][]): string => rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');

/** Minimal CSV parser (quotes, commas, newlines) for the files people upload. Some computers save with
 *  semicolons, and rows copied from a spreadsheet have tabs; the first line tells which. */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\ufeff/, '');
  const first = src.split(/[\r\n]/, 1)[0];
  const comma = first.includes(',') ? ',' : first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === comma) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
};
