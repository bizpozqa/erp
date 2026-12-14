/**
 * Excel helpers for master data: download a template, read a filled sheet, export a list.
 * Files are read in the browser; only the parsed rows go to the server, which checks each one.
 */
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';

export interface SheetColumn {
  /** Field name sent to the API. */
  key: string;
  /** Column title in the Excel file. */
  title: string;
  required?: boolean;
  /** Shown in the template's second row as a hint. */
  hint?: string;
  width?: number;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export async function downloadTemplate(columns: SheetColumn[], examples: Record<string, unknown>[], fileName: string) {
  const header = columns.map((c) => ({ value: c.required ? `${c.title} *` : c.title, fontWeight: 'bold' as const }));
  const rows = examples.map((ex) => columns.map((c) => cell(ex[c.key])));
  await writeXlsxFile([header, ...rows], { columns: columns.map((c) => ({ width: c.width ?? 18 })), sheet: 'Data' }).toFile(fileName);
}

export async function exportRows(columns: SheetColumn[], items: Record<string, unknown>[], fileName: string) {
  const header = columns.map((c) => ({ value: c.title, fontWeight: 'bold' as const }));
  await writeXlsxFile([header, ...items.map((it) => columns.map((c) => cell(it[c.key])))], { columns: columns.map((c) => ({ width: c.width ?? 18 })), sheet: 'Data' }).toFile(fileName);
}

function cell(v: unknown) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return { value: v, type: Number };
  return { value: String(v), type: String };
}

export interface ParsedSheet {
  rows: Record<string, unknown>[];
  /** Excel row number (1-based, header = 1) of each parsed row. */
  rowNumbers: number[];
  /** Column titles in the file that matched nothing. */
  ignored: string[];
  missing: string[];
}

/**
 * Reads the first sheet (or a .csv). The first row must hold column titles; they are matched to
 * the template's titles or field names, ignoring case, spaces and a trailing "*".
 */
export async function readRows(file: File, columns: SheetColumn[]): Promise<ParsedSheet> {
  const data = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : await readSheet(file);
  const [head = [], ...body] = data as unknown[][];
  const lookup = new Map<string, string>();
  for (const c of columns) {
    lookup.set(norm(c.title), c.key);
    lookup.set(norm(c.key), c.key);
  }
  const map = head.map((h) => lookup.get(norm(String(h ?? '').replace(/\*/g, ''))) ?? null);
  const ignored = head.filter((h, i) => h !== null && String(h).trim() !== '' && !map[i]).map(String);
  const missing = columns.filter((c) => c.required && !map.includes(c.key)).map((c) => c.title);
  const rows: Record<string, unknown>[] = [];
  const rowNumbers: number[] = [];
  body.forEach((r, i) => {
    const obj: Record<string, unknown> = {};
    let any = false;
    map.forEach((key, j) => {
      if (!key) return;
      let v = r[j];
      if (v instanceof Date) v = v.toISOString().slice(0, 10);
      if (typeof v === 'string') v = v.trim();
      if (v !== null && v !== undefined && v !== '') {
        obj[key] = v;
        any = true;
      }
    });
    if (any) {
      rows.push(obj);
      rowNumbers.push(i + 2);
    }
  });
  return { rows, rowNumbers, ignored, missing };
}

/** Small CSV parser: commas or semicolons, double-quoted fields with "" escapes. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    out.push(row);
  }
  return out;
}
