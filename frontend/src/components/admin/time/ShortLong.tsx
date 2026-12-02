import type { ActiveTimeBucket } from '@/api/outliner';
import { formatDuration } from './format';

/** Documents up to this many segments count as short (same cut-off as the server). */
export const SHORT_MAX_SEGMENTS = 10;

function Line({ label, bucket, size }: Readonly<{ label: string; bucket: ActiveTimeBucket; size: 'sm' | 'lg' }>) {
  const value = size === 'lg' ? 'text-lg' : 'text-sm';
  return (
    <span className="flex items-baseline justify-end gap-2 whitespace-nowrap">
      <span className="w-10 text-left text-xs text-muted-foreground">{label}</span>
      <span className={`${value} min-w-[4.5rem] text-right font-semibold tabular-nums text-foreground`}>
        {formatDuration(bucket.avg_seconds)}
      </span>
      <span className="w-14 text-left text-xs tabular-nums text-muted-foreground">
        {bucket.documents ? `${bucket.documents} ${bucket.documents === 1 ? 'doc' : 'docs'}` : ''}
      </span>
    </span>
  );
}

/** Short and long document time stacked in one cell, each with how many documents it rests on. */
export function ShortLong({
  short,
  long,
  size = 'sm',
}: Readonly<{ short: ActiveTimeBucket; long: ActiveTimeBucket; size?: 'sm' | 'lg' }>) {
  return (
    <span className="inline-flex flex-col gap-0.5">
      <Line label="Short" bucket={short} size={size} />
      <Line label="Long" bucket={long} size={size} />
    </span>
  );
}
