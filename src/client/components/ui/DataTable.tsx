import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, TableSkeleton } from './States.tsx';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Fil d'Ariane" className="flex items-center gap-1.5 text-xs sm:text-[13px] min-w-0">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <Fragment key={`${item.label}-${idx}`}>
            {idx > 0 && (
              <ChevronRight
                className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0"
                aria-hidden="true"
              />
            )}
            {item.to && !isLast ? (
              <Link
                to={item.to}
                className="text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] transition-colors truncate whitespace-nowrap"
              >
                {item.label}
              </Link>
            ) : (
              <span
                className={`truncate ${
                  isLast
                    ? 'font-semibold text-[var(--ui-text)]'
                    : 'text-[var(--ui-text-secondary)]'
                }`}
              >
                {item.label}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

export interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  limit?: number;
  itemLabel?: string;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({
  page,
  totalPages,
  total,
  limit,
  itemLabel = 'élément(s)',
  onPageChange,
}: PaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);

  const visiblePages = useMemo(() => {
    const pages: number[] = [];
    const start = Math.max(1, page - 1);
    const end = Math.min(safeTotalPages, page + 1);
    for (let i = start; i <= end; i += 1) {
      pages.push(i);
    }
    return pages;
  }, [page, safeTotalPages]);

  if (total === 0 && safeTotalPages <= 1) return null;

  const startIndex = limit ? (page - 1) * limit + 1 : null;
  const endIndex = limit ? Math.min(total, page * limit) : null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-[var(--ui-border)] bg-[var(--ui-surface)] rounded-b-xl text-xs">
      <p className="text-[var(--ui-text-secondary)] font-mono tabular-nums">
        {startIndex !== null && endIndex !== null && total > 0
          ? `${startIndex}–${endIndex} sur ${total} ${itemLabel}`
          : `${total} ${itemLabel}`}
      </p>

      <div className="flex items-center gap-1 self-end sm:self-auto">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label="Page précédente"
          className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Précédent</span>
        </button>

        {visiblePages[0] > 1 && (
          <>
            <button
              type="button"
              onClick={() => onPageChange(1)}
              className="h-8 min-w-[32px] px-2 font-mono text-xs text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg transition-colors cursor-pointer"
            >
              1
            </button>
            {visiblePages[0] > 2 && (
              <span className="px-1 text-[var(--ui-text-secondary)]">…</span>
            )}
          </>
        )}

        {visiblePages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`h-8 min-w-[32px] px-2 font-mono text-xs rounded-lg transition-colors cursor-pointer tabular-nums ${
              p === page
                ? 'bg-indigo-600 text-white font-semibold'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
            }`}
          >
            {p}
          </button>
        ))}

        {visiblePages[visiblePages.length - 1] < safeTotalPages && (
          <>
            {visiblePages[visiblePages.length - 1] < safeTotalPages - 1 && (
              <span className="px-1 text-[var(--ui-text-secondary)]">…</span>
            )}
            <button
              type="button"
              onClick={() => onPageChange(safeTotalPages)}
              className="h-8 min-w-[32px] px-2 font-mono text-xs text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg transition-colors cursor-pointer"
            >
              {safeTotalPages}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(safeTotalPages, page + 1))}
          disabled={page >= safeTotalPages}
          aria-label="Page suivante"
          className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="hidden sm:inline">Suivant</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortValue?: (row: T) => string | number | null | undefined;
  widthClassName?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string | number;
  isLoading?: boolean;
  skeletonRows?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  selectable?: boolean;
  selectedKeys?: Array<string | number>;
  onSelectedKeysChange?: (keys: Array<string | number>) => void;
  bulkActions?: (selectedRows: T[], clearSelection: () => void) => ReactNode;
  onRowClick?: (row: T) => void;
  renderMobileCard?: (row: T, helpers: { isSelected: boolean; toggleSelect: () => void }) => ReactNode;
  pagination?: PaginationProps;
}

export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  isLoading = false,
  skeletonRows = 6,
  emptyTitle = 'Aucune donnée trouvée',
  emptyDescription = 'Ajustez vos filtres ou créez une nouvelle entrée pour commencer.',
  emptyAction,
  selectable = false,
  selectedKeys = [],
  onSelectedKeysChange,
  bulkActions,
  onRowClick,
  renderMobileCard,
  pagination,
}: DataTableProps<T>) {
  const [sortState, setSortState] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);

  const sortedRows = useMemo(() => {
    if (!sortState) return rows;
    const col = columns.find((c) => c.key === sortState.key);
    if (!col?.sortValue) return rows;
    const getter = col.sortValue;
    return [...rows].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortState.dir === 'asc' ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv), 'fr', { numeric: true, sensitivity: 'base' });
      return sortState.dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, columns, sortState]);

  const toggleSort = (colKey: string) => {
    setSortState((prev) => {
      if (!prev || prev.key !== colKey) return { key: colKey, dir: 'asc' };
      if (prev.dir === 'asc') return { key: colKey, dir: 'desc' };
      return null;
    });
  };

  const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const allVisibleKeys = useMemo(() => sortedRows.map((r) => getRowKey(r)), [sortedRows, getRowKey]);
  const allVisibleSelected =
    allVisibleKeys.length > 0 && allVisibleKeys.every((key) => selectedSet.has(key));

  const toggleAllVisible = () => {
    if (!onSelectedKeysChange) return;
    if (allVisibleSelected) {
      const next = selectedKeys.filter((k) => !allVisibleKeys.includes(k));
      onSelectedKeysChange(next);
    } else {
      const merged = new Set([...selectedKeys, ...allVisibleKeys]);
      onSelectedKeysChange(Array.from(merged));
    }
  };

  const toggleRow = (key: string | number) => {
    if (!onSelectedKeysChange) return;
    if (selectedSet.has(key)) {
      onSelectedKeysChange(selectedKeys.filter((k) => k !== key));
    } else {
      onSelectedKeysChange([...selectedKeys, key]);
    }
  };

  const selectedRows = useMemo(
    () => sortedRows.filter((r) => selectedSet.has(getRowKey(r))),
    [sortedRows, selectedSet, getRowKey]
  );

  if (isLoading) {
    return <TableSkeleton rows={skeletonRows} cols={columns.length + (selectable ? 1 : 0)} />;
  }

  if (sortedRows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }

  return (
    <div className="bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-none">
      {selectable && selectedRows.length > 0 && bulkActions && (
        <div className="px-4 py-2.5 bg-indigo-50/80 dark:bg-indigo-950/40 border-b border-indigo-200/80 dark:border-indigo-800/60 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-200 font-mono tabular-nums">
            {selectedRows.length} élément(s) sélectionné(s)
          </span>
          <div className="flex items-center gap-2">
            {bulkActions(selectedRows, () => onSelectedKeysChange?.([]))}
          </div>
        </div>
      )}

      {/* Mobile card layout */}
      {renderMobileCard && (
        <div className="md:hidden divide-y divide-[var(--ui-border-subtle)]">
          {sortedRows.map((row) => {
            const key = getRowKey(row);
            return (
              <div key={key} className="p-4">
                {renderMobileCard(row, {
                  isSelected: selectedSet.has(key),
                  toggleSelect: () => toggleRow(key),
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Desktop table layout */}
      <div className={`${renderMobileCard ? 'hidden md:block' : 'block'} overflow-x-auto`}>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/70">
              {selectable && (
                <th className="w-10 px-4 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    aria-label="Tout sélectionner"
                    className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 cursor-pointer"
                  />
                </th>
              )}
              {columns.map((col) => {
                const isSorted = sortState?.key === col.key;
                const alignClass =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                return (
                  <th
                    key={col.key}
                    className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ui-text-secondary)] whitespace-nowrap ${alignClass} ${col.widthClassName ?? ''}`}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-[var(--ui-text)] transition-colors cursor-pointer"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortState.dir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ui-border-subtle)] text-[13px]">
            {sortedRows.map((row) => {
              const key = getRowKey(row);
              const isSelected = selectedSet.has(key);
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors ${
                    onRowClick ? 'cursor-pointer' : ''
                  } ${
                    isSelected
                      ? 'bg-indigo-50/45 dark:bg-indigo-950/30'
                      : 'hover:bg-[var(--ui-surface-subtle)]/60'
                  }`}
                >
                  {selectable && (
                    <td
                      className="w-10 px-4 py-3 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleRow(key)}
                        aria-label="Sélectionner la ligne"
                        className="w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 cursor-pointer"
                      />
                    </td>
                  )}
                  {columns.map((col) => {
                    const alignClass =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <td
                        key={col.key}
                        className={`px-4 py-3 align-middle text-[var(--ui-text)] ${alignClass}`}
                      >
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pagination && <Pagination {...pagination} />}
    </div>
  );
}
