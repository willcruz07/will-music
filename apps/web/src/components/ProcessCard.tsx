import { Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';

/**
 * A studio step that runs only when asked (chords, lyrics, scores): one prominent button, enabled once the tracks
 * are separated. `note` is a short line under the button (a result or an error).
 */
export const ProcessCard = ({ title, text, action, ready, busy = false, onClick, note, className = '' }: {
  title: string; text: string; action: string; ready: boolean; busy?: boolean; onClick?: () => void; note?: ReactNode; className?: string;
}) => (
  <div className={`rounded-2xl border border-primary/40 bg-primary/5 p-5 ${className}`}>
    <p className="font-semibold">{title}</p>
    <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    <Button className="mt-4 min-h-12 px-6 text-base" disabled={!ready || busy || !onClick} onClick={onClick}><Sparkles className="size-5" /> {action}</Button>
    {!ready && <p className="mt-2 text-xs text-muted-foreground" role="status">Aguarde a leitura das faixas para processar.</p>}
    {note && <p className="mt-2 text-xs text-muted-foreground" role="status">{note}</p>}
  </div>
);
