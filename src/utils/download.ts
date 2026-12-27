import { toCsv, type CsvCell } from '../../shared/csv';

/** Saves rows as a CSV file. The BOM makes Excel open accented names correctly. */
export const downloadCsv = (fileName: string, rows: CsvCell[][]) => {
  const blob = new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
