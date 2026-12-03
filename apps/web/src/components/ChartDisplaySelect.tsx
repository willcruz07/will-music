import { Columns2 } from 'lucide-react';
import { useState } from 'react';
import { rovingKeys } from '../lib/a11y.ts';
import { CHART_DISPLAYS, type ChartDisplay } from '../lib/chartDisplay.ts';

/** Completa / Sem tablatura / Só letra: what part of the chart the reader sees. */
export const ChartDisplaySelect = ({ value, onChange, className = '' }: { value: ChartDisplay; onChange: (value: ChartDisplay) => void; className?: string }) => (
  <div role="radiogroup" aria-label="Exibir na cifra" onKeyDown={rovingKeys} className={`inline-flex gap-1 rounded-xl border border-border p-1 ${className}`}>
    {CHART_DISPLAYS.map((d) => (
      <button key={d.value} type="button" role="radio" aria-checked={value === d.value} tabIndex={value === d.value ? 0 : -1} onClick={() => onChange(d.value)} className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm ${value === d.value ? 'bg-primary/15 font-semibold text-chord' : 'text-muted-foreground hover:bg-muted'}`}>
        {d.label}
      </button>
    ))}
  </div>
);

const COLUMNS_KEY = 'wm-chart-columns';
/** Two columns or one, remembered on this device; one by default. */
export const useChartColumns = () => {
  const [columns, setColumns] = useState(() => { try { return localStorage.getItem(COLUMNS_KEY) === '1'; } catch { return false; } });
  const change = (on: boolean) => {
    setColumns(on);
    try { if (on) localStorage.setItem(COLUMNS_KEY, '1'); else localStorage.removeItem(COLUMNS_KEY); } catch { /* applies for this visit */ }
  };
  return [columns, change] as const;
};

/** "Duas colunas": only on wide screens, where a long chart can be read side by side with less scrolling. */
export const ChartColumnsToggle = ({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) => (
  <button type="button" aria-pressed={value} onClick={() => onChange(!value)} title="Dividir a cifra em duas colunas"
    className={`hidden min-h-11 items-center gap-2 rounded-xl border px-3 text-sm lg:inline-flex ${value ? 'border-primary bg-primary/15 font-semibold text-chord' : 'border-border text-muted-foreground hover:bg-muted'}`}>
    <Columns2 className="size-4" /> Duas colunas
  </button>
);
