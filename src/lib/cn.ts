import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Our type scale lives in `globals.css` (@theme `--text-*`) with custom
 * numeric names — `text-11`, `text-12p5`, … `text-22`. tailwind-merge only
 * knows the stock font-size names (text-xs/sm/…) and arbitrary `text-[12px]`,
 * so it would misclassify `text-12` as a text-COLOR and drop a real color when
 * a size and a color are merged (e.g. `cn('text-fg-muted', 'text-12')`).
 * Registering the scale under the `font-size` group fixes both directions:
 * size+color keep each other, and size+size collapse to the last (override).
 * Keep this list in sync with the `--text-*` tokens in globals.css.
 */
const TEXT_SCALE = [
  '11', '11p5', '12', '12p5', '13', '13p5', '14', '14p5',
  '15', '16', '17', '18', '20', '22',
];

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: TEXT_SCALE }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
