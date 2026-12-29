/** A customer's stamp card drawn as circles: filled when collected, with the discount written on the circles that open a reward. */
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { Badge } from '../../components/ui';

export interface CardReward { stamps: number; percent: number; state: 'used' | 'ready' | 'locked' }
export interface StampCardData { stamps: number; size: number; rewards: CardReward[] }

const MAX_DOTS = 12;

export function StampDots({ card, small }: { card: StampCardData; small?: boolean }) {
  const at = new Map(card.rewards.map((r) => [r.stamps, r]));
  const box = small ? 'h-6 w-6 text-[8px] tracking-tighter' : 'h-9 w-9 text-[11px]';
  return (
    <div className="flex flex-wrap items-center gap-1" role="img" aria-label={`${card.stamps} of ${card.size} stamps`}>
      {card.size <= MAX_DOTS && Array.from({ length: card.size }, (_, i) => {
        const n = i + 1;
        const r = at.get(n);
        const filled = n <= card.stamps;
        return (
          <span key={n} className={clsx('inline-flex shrink-0 items-center justify-center rounded-full border font-bold', box,
            filled ? (r ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-brand-600 bg-brand-600 text-white') : r ? 'border-dashed border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-dashed border-slate-300 bg-white')}>
            {r ? `${r.percent}%` : filled ? <Check className={small ? 'h-3 w-3' : 'h-4 w-4'} /> : null}
          </span>
        );
      })}
      <span className={clsx('font-semibold text-slate-600', small ? 'ms-1 text-xs' : 'ms-2 text-sm')}>{`${card.stamps} / ${card.size}`}</span>
    </div>
  );
}

/** "50% ready" for each reward the customer can use now. */
export function ReadyBadges({ card }: { card: StampCardData }) {
  const ready = card.rewards.filter((r) => r.state === 'ready');
  return <>{ready.map((r) => <Badge key={r.stamps} tone="green">{`${r.percent}% ready`}</Badge>)}</>;
}
