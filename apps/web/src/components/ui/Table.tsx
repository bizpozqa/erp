/**
 * DataTable with loading, empty and error states, plus Toolbar (search + filters) and
 * Pagination. On small screens the table scrolls horizontally inside its card.
 */
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, GripVertical, Search } from 'lucide-react';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { EmptyState, ErrorState, Skeleton } from './Feedback';
import { Input, Select } from './Form';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide on narrow screens. */
  hideOnMobile?: boolean;
}

/** Row checkboxes. `canSelect` hides the box for rows that cannot be picked (e.g. your own account). */
export interface Selection<T> {
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  canSelect?: (row: T) => boolean;
}

/**
 * Drag-and-drop row order. Rows get a grip handle; dragging it (mouse or touch) moves the row,
 * and `onReorder` gets the row keys in their new order when it is dropped.
 */
export interface Reorder {
  onReorder: (keys: string[]) => void;
  /** Turn dragging off for now (e.g. while a search or filter narrows the list), keeping the column. */
  disabled?: boolean;
  disabledHint?: string;
}

export function DataTable<T>({
  columns: baseColumns, rows: baseRows, rowKey, loading, error, onRetry, empty, onRowClick, selection, reorder,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  selection?: Selection<T>;
  reorder?: Reorder;
}) {
  const drag = useRowDrag(baseRows, rowKey, reorder);
  const rows = drag.rows;
  const columns = [
    ...(reorder ? [drag.handleColumn] : []),
    ...(selection ? [selectColumn(rows ?? [], rowKey, selection)] : []),
    ...baseColumns,
  ];
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/60">
            {columns.map((c) => (
              <th key={c.key} className={clsx('px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {loading &&
            Array.from({ length: 5 }).map((_, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key} className={clsx('px-4 py-3', c.hideOnMobile && 'hidden md:table-cell')}>
                    <Skeleton />
                  </td>
                ))}
              </tr>
            ))}
          {!loading &&
            rows?.map((r) => (
              <tr
                key={rowKey(r)}
                data-row-key={rowKey(r)}
                onClick={onRowClick && !drag.active ? () => onRowClick(r) : undefined}
                className={clsx(onRowClick && 'cursor-pointer hover:bg-slate-50', drag.active === rowKey(r) && 'relative bg-brand-50 shadow-md ring-1 ring-brand-200')}
              >
                {columns.map((c) => (
                  <td key={c.key} className={clsx('px-4 py-3 align-middle', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {!loading && rows && rows.length === 0 && (empty ?? <EmptyState title="Nothing here yet" />)}
    </div>
  );
}

function useRowDrag<T>(rows: T[] | undefined, rowKey: (r: T) => string, reorder: Reorder | undefined) {
  const [active, setActive] = useState<string | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const orderRef = useRef<string[] | null>(null);
  const moved = useRef(false);

  const byKey = new Map((rows ?? []).map((r) => [rowKey(r), r]));
  const shown = order && rows ? order.map((k) => byKey.get(k)).filter((r): r is T => !!r) : rows;

  const start = (e: ReactPointerEvent<HTMLButtonElement>, key: string) => {
    if (!reorder || reorder.disabled || !rows || e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const initial = rows.map(rowKey);
    orderRef.current = initial;
    moved.current = false;
    setOrder(initial);
    setActive(key);
    const onMove = (ev: PointerEvent) => {
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('tr[data-row-key]')?.getAttribute('data-row-key');
      const cur = orderRef.current;
      if (!over || !cur || over === key) return;
      const next = cur.filter((k) => k !== key);
      next.splice(cur.indexOf(over), 0, key);
      orderRef.current = next;
      moved.current = true;
      setOrder(next);
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      const final = orderRef.current;
      if (moved.current && final && final.join() !== initial.join()) reorder.onReorder(final);
      orderRef.current = null;
      setOrder(null);
      // Let the click that follows pointerup pass without opening the row.
      setTimeout(() => setActive(null), 0);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const handleColumn: Column<T> = {
    key: '__drag',
    className: 'w-8 pr-0',
    header: '',
    cell: (r) => (
      <button
        type="button"
        aria-label="Drag to change order"
        title={reorder?.disabled ? reorder.disabledHint : 'Drag to change order'}
        disabled={reorder?.disabled}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => start(e, rowKey(r))}
        className={clsx('-ml-1 rounded p-1 text-slate-400', reorder?.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-grab touch-none hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing')}
      >
        <GripVertical className="h-4 w-4" />
      </button>
    ),
  };

  return { rows: shown, active, handleColumn };
}

function selectColumn<T>(rows: T[], rowKey: (r: T) => string, sel: Selection<T>): Column<T> {
  const pickable = rows.filter((r) => !sel.canSelect || sel.canSelect(r));
  const all = pickable.length > 0 && pickable.every((r) => sel.selected.has(rowKey(r)));
  const some = pickable.some((r) => sel.selected.has(rowKey(r)));
  const toggleAll = () => {
    const next = new Set(sel.selected);
    for (const r of pickable) (all ? next.delete(rowKey(r)) : next.add(rowKey(r)));
    sel.onChange(next);
  };
  const box = 'h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500';
  return {
    key: '__select',
    className: 'w-10 pr-0',
    header: (
      <input
        type="checkbox"
        className={box}
        aria-label="Select all on this page"
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = some && !all;
        }}
        onChange={toggleAll}
        disabled={!pickable.length}
      />
    ),
    cell: (r) =>
      !sel.canSelect || sel.canSelect(r) ? (
        <input
          type="checkbox"
          className={box}
          aria-label="Select row"
          checked={sel.selected.has(rowKey(r))}
          onClick={(e) => e.stopPropagation()}
          onChange={() => {
            const next = new Set(sel.selected);
            const k = rowKey(r);
            next.has(k) ? next.delete(k) : next.add(k);
            sel.onChange(next);
          }}
        />
      ) : null,
  };
}

/** Shown above a table while rows are ticked: count, clear, and bulk actions. */
export function SelectionBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  if (!count) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50 px-4 py-2 text-sm">
      <span className="font-medium text-brand-700">{count} selected</span>
      <button type="button" onClick={onClear} className="rounded-md px-2 py-1 text-brand-700 hover:bg-brand-100">Clear</button>
      <div className="ml-auto flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Toolbar({ search, onSearch, placeholder = 'Search…', children }: { search?: string; onSearch?: (v: string) => void; placeholder?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:p-4">
      {onSearch && (
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} className="pl-9" aria-label="Search" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function FilterSelect({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="w-auto min-w-[9rem]">
      <option value="">{label}: All</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </Select>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <span>
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <button className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="px-2">
          {page} / {pages}
        </span>
        <button className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
