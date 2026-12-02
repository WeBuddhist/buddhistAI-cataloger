import { Info } from 'lucide-react';

const POSITION = { left: 'left-0', center: 'left-1/2 -translate-x-1/2', right: 'right-0' } as const;

/** An ⓘ that shows its explanation right away on hover or keyboard focus. */
export function InfoHint({ text, align = 'center' }: Readonly<{ text: string; align?: keyof typeof POSITION }>) {
  const position = POSITION[align];
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={text}
        className="rounded-full text-blue-600 transition-colors hover:text-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <Info className="h-4 w-4" aria-hidden />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute top-full z-30 mt-2 w-72 rounded-lg bg-stone-900 px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-white opacity-0 shadow-lg transition-opacity duration-100 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 ${position}`}
      >
        {text}
      </span>
    </span>
  );
}
