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
