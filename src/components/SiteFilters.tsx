import { useMemo, useState, type ReactNode } from "react";
import { cn } from "../lib/utils";

export function PageHeading({ title, subtitle, navy = false }: { title: string; subtitle?: string; navy?: boolean }) {
  return (
    <div className="mb-2 shrink-0">
      <h1 className={cn("text-2xl font-bold leading-tight md:text-[28px]", navy ? "text-[#004870]" : "text-[#06466c]")}>{title}</h1>
      {subtitle ? <p className={cn("text-[13px]", navy ? "text-[#004870]" : "text-[#647780]")}>{subtitle}</p> : null}
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="-mx-4 mb-3 flex shrink-0 flex-wrap items-end gap-2.5 border-b border-[#e1ebe8] bg-white/70 px-4 pb-2.5 md:-mx-6 md:px-6">{children}</div>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="desk-empty flex flex-1 items-center justify-center">{children}</div>;
}

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-[130px] flex-1 flex-col gap-1", !className?.includes("max-w") && "lg:max-w-[220px]", className)}>
      <span className="deck-label whitespace-nowrap">{label}</span>
      {children}
    </label>
  );
}

export const selectClass =
  "deck-select h-9 w-full min-w-0 rounded-md border border-[#d5e3df] bg-white px-2.5 text-[13px] text-[#102b3a] shadow-[0_1px_0_rgb(16_43_58/0.03)] outline-none focus:border-[#00a78e] focus:ring-2 focus:ring-[#00a78e]/15";

export const readonlyClass =
  "flex h-9 w-full min-w-0 items-center truncate rounded-md border border-[#e1ebe8] bg-[#f7faf9] px-2.5 text-[13px] text-[#102b3a]";

export const actionClass =
  "inline-flex h-9 min-w-[150px] shrink-0 items-center justify-center rounded-md bg-[#00a78e] px-5 text-[13px] font-bold text-white shadow-[0_1px_2px_rgb(0_72_112/0.12)] transition hover:bg-[#008673] disabled:cursor-not-allowed disabled:opacity-50 lg:ml-auto";

export function ActionButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={actionClass}>
      {children}
    </button>
  );
}

export const KPI_TONES = ["#00584b", "#008673", "#00a38c", "#00c8ab", "#00e2c2"];

export function KpiCard({
  value,
  label,
  tone = 0,
  active,
  onClick,
}: {
  value: string;
  label: string;
  tone?: number;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{ background: KPI_TONES[Math.min(tone, KPI_TONES.length - 1)] }}
      className={cn(
        "flex w-full flex-col justify-center rounded-lg px-3 py-2 text-left text-white shadow-deck transition hover:brightness-105",
        active && "ring-2 ring-[#8dd255] ring-offset-1 ring-offset-[#f6f8f7]"
      )}
    >
      <div className="text-[13px] font-bold leading-snug">{value}</div>
      <div className="text-[11px] leading-tight">{label}</div>
    </button>
  );
}

export function DataTable({
  headers,
  rows,
  total,
  numeric = [],
  filterable = false,
}: {
  headers: string[];
  rows: string[][];
  total?: string[];
  numeric?: number[];
  filterable?: boolean;
}) {
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const numericSet = useMemo(() => new Set(numeric), [numeric]);
  const visible = rows.filter((row) =>
    headers.every((_, index) => {
      const chosen = filters[index];
      return !chosen || row[index] === chosen;
    })
  );
  const applied = Object.entries(filters)
    .filter(([, value]) => value)
    .map(([index, value]) => `${headers[Number(index)]}: ${value}`);

  return (
    <div className="fit-col flex-1">
      {applied.length ? (
        <div className="mb-1 shrink-0 text-[11px] text-muted">Filtered by {applied.join(" · ")}</div>
      ) : null}
      <div className="scroller scroller-fixed bg-white">
        <table className="min-w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-10 bg-[#00bca1] text-white">
            <tr>
              {headers.map((header, index) => (
                <th
                  key={header}
                  className={cn("border-b border-[#009985] px-2 py-1.5 align-middle font-bold leading-tight", numericSet.has(index) ? "text-center" : "text-left")}
                >
                  <span className="inline-flex items-center gap-0.5">
                    {header}
                    {filterable ? (
                      <button
                        type="button"
                        aria-label={`Filter ${header}`}
                        className="rounded text-[10px] text-white/80 hover:bg-white/15"
                        onClick={() => setOpen(open === index ? null : index)}
                      >
                        ▾
                      </button>
                    ) : null}
                  </span>
                  {filterable && open === index ? (
                    <select
                      className="mt-1 block w-full rounded border border-white/30 bg-white px-1 py-0.5 text-[11px] font-normal text-[#102b3a]"
                      value={filters[index] || ""}
                      onChange={(e) => {
                        setFilters((current) => ({ ...current, [index]: e.target.value }));
                        setOpen(null);
                      }}
                    >
                      <option value="">All</option>
                      {[...new Set(rows.map((row) => row[index]).filter(Boolean))].sort().map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, index) => (
                <tr key={index} className={cn(index % 2 ? "bg-[#f4f7f6]" : "bg-white", "hover:bg-[#eaf3f0]")}>
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      className={cn(
                        "border-b border-[#e4eeeb] px-2 py-1.5 text-[#102b3a]",
                        numericSet.has(cellIndex) && "whitespace-nowrap text-center tabular-nums",
                        cell === "—" && "text-center text-[10px] text-[#647780]"
                      )}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
            {total ? (
              <tfoot className="sticky bottom-0 z-10 bg-[#5f7278] text-white">
              <tr>
                {total.map((cell, index) => (
                  <td
                    key={index}
                    className={cn("px-2 py-1.5 align-middle font-bold leading-tight", numericSet.has(index) && "text-center tabular-nums")}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
              </tfoot>
            ) : null}
        </table>
      </div>
    </div>
  );
}
