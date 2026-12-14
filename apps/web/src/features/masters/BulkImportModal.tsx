/**
 * Excel bulk upload: download the template, choose a file, see every row checked by the server
 * (nothing saved yet), then import the rows that passed.
 */
import clsx from 'clsx';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Modal, toast } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { downloadTemplate, readRows, type ParsedSheet, type SheetColumn } from '../../lib/excel';

interface BulkResult { index: number; ok: boolean; action?: string; error?: string }
interface BulkSummary { total: number; succeeded: number; created: number; updated: number; failed: number; results: BulkResult[] }

export interface ImportConfig {
  /** e.g. "products" */
  noun: string;
  endpoint: string;
  columns: SheetColumn[];
  examples: Record<string, unknown>[];
  templateName: string;
  maxRows: number;
  /** Offer "update rows whose code already exists". */
  allowUpdate?: boolean;
  notes?: string[];
}

export function BulkImportModal({ open, onClose, onDone, config }: { open: boolean; onClose: () => void; onDone: () => void; config: ImportConfig }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [check, setCheck] = useState<BulkSummary | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [busy, setBusy] = useState<'' | 'reading' | 'checking' | 'importing'>('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setSheet(null);
    setCheck(null);
    setProblem('');
    setUpdateExisting(false);
  }, [open]);

  const runCheck = async (s: ParsedSheet, upd: boolean) => {
    setBusy('checking');
    try {
      setCheck(await api.post<BulkSummary>(config.endpoint, { rows: s.rows, dryRun: true, ...(config.allowUpdate ? { updateExisting: upd } : {}) }));
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Could not check the file.');
    } finally {
      setBusy('');
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setSheet(null);
    setCheck(null);
    setProblem('');
    setBusy('reading');
    try {
      const s = await readRows(f, config.columns);
      setBusy('');
      if (s.missing.length) return setProblem(`The file has no ${s.missing.join(', ')} column. Use the template's first row as the header.`);
      if (!s.rows.length) return setProblem('The file has no data rows.');
      if (s.rows.length > config.maxRows) return setProblem(`The file has ${s.rows.length} rows. Upload at most ${config.maxRows} at a time.`);
      setSheet(s);
      await runCheck(s, updateExisting);
    } catch {
      setBusy('');
      setProblem('This file could not be read. Save it as .xlsx or .csv and try again.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doImport = async () => {
    if (!sheet || !check) return;
    const good = check.results.filter((r) => r.ok).map((r) => sheet.rows[r.index]);
    setBusy('importing');
    try {
      const res = await api.post<BulkSummary>(config.endpoint, { rows: good, ...(config.allowUpdate ? { updateExisting } : {}) });
      const parts = [res.created && `${res.created} added`, res.updated && `${res.updated} updated`, res.failed && `${res.failed} failed`].filter(Boolean);
      (res.failed ? toast.error : toast.success)(`Import finished: ${parts.join(', ')}`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Import failed.');
    } finally {
      setBusy('');
    }
  };

  const okCount = check?.succeeded ?? 0;
  const titleCol = config.columns[0];
  const nameCol = config.columns[1];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Bulk upload ${config.noun} from Excel`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={doImport} loading={busy === 'importing'} disabled={!check || okCount === 0 || !!busy}>
            {check ? `Import ${okCount} ${okCount === 1 ? 'row' : 'rows'}` : 'Import'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-slate-700">
        <ol className="space-y-3">
          <li className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Step 1</span>
            <span>Download the template and fill one row per {config.noun.replace(/s$/, '')}. Columns marked * are required.</span>
            <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => downloadTemplate(config.columns, config.examples, config.templateName)}>
              {config.templateName}
            </Button>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Step 2</span>
            <span>Choose the filled file (.xlsx or .csv).</span>
            <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button size="sm" variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} loading={busy === 'reading'} onClick={() => fileRef.current?.click()}>
              {fileName || 'Choose file…'}
            </Button>
          </li>
        </ol>
        {config.notes?.length ? (
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
            {config.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        ) : null}
        {config.allowUpdate && (
          <Checkbox
            label="Update existing records with the same code"
            description="Off: rows whose code already exists are skipped as errors."
            checked={updateExisting}
            onChange={(v) => {
              setUpdateExisting(v);
              if (sheet) runCheck(sheet, v);
            }}
          />
        )}
        {problem && <Alert tone="error">{problem}</Alert>}
        {sheet?.ignored.length ? <Alert tone="warning">Ignored columns: {sheet.ignored.join(', ')}</Alert> : null}
        {busy === 'checking' && <p className="text-slate-500">Checking {sheet?.rows.length} rows…</p>}
        {check && sheet && busy !== 'checking' && (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {check.succeeded} ready{check.updated ? ` (${check.updated} will update existing)` : ''}, {check.failed} with errors. Rows with errors are skipped; fix them in the file and upload again.
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="px-3 py-2 font-semibold">Row</th>
                    <th className="px-3 py-2 font-semibold">{titleCol.title}</th>
                    <th className="px-3 py-2 font-semibold">{nameCol.title}</th>
                    <th className="px-3 py-2 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {check.results.map((r) => (
                    <tr key={r.index}>
                      <td className="px-3 py-1.5 text-slate-500">{sheet.rowNumbers[r.index]}</td>
                      <td className="px-3 py-1.5">{String(sheet.rows[r.index][titleCol.key] ?? '')}</td>
                      <td className="px-3 py-1.5">{String(sheet.rows[r.index][nameCol.key] ?? '')}</td>
                      <td className={clsx('px-3 py-1.5 font-medium', r.ok ? 'text-green-700' : 'text-red-700')}>
                        {r.ok ? (r.action === 'updated' ? 'Will update' : 'Ready') : r.error}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
