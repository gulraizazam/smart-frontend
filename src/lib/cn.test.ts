import { describe, expect, it } from 'vitest';
import { cn } from './cn';

/**
 * The type-scale tokens (text-11 … text-22, see globals.css `--text-*`) are
 * custom font-size names tailwind-merge doesn't know natively. cn() registers
 * them as the font-size group; without that registration tailwind-merge treats
 * `text-12` as a COLOR and silently drops the real colour when both are
 * merged — a regression that would hit components app-wide. These tests go red
 * if that registration is removed.
 */
describe('cn — type-scale tokens are font-sizes, not colours', () => {
  it('keeps BOTH a size token and a colour when merged', () => {
    const out = cn('text-fg-subtle', 'text-12');
    expect(out).toMatch(/text-fg-subtle/);
    expect(out).toMatch(/text-12\b/);
  });

  it('keeps a half-step size token alongside a colour', () => {
    const out = cn('text-danger', 'text-12p5');
    expect(out).toMatch(/text-danger/);
    expect(out).toMatch(/text-12p5\b/);
  });

  it('collapses two size tokens to the last (override wins)', () => {
    const out = cn('text-12', 'text-14');
    expect(out).not.toMatch(/text-12\b/);
    expect(out).toMatch(/text-14\b/);
  });
});
