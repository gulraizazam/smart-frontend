import { describe, it, expect } from 'vitest';
import { createRef } from 'react';
import { render } from '@testing-library/react';
import { DatePickerInput } from './date-picker-input';

/**
 * DatePickerInput is a shared form primitive consumed by the treatment /
 * consultation form + schedule dialogs via react-hook-form's register(). The
 * load-bearing bit — and the thing the React-19 forwardRef -> ref-prop refactor
 * touched — is that the ref reaches the underlying <input> so register() can
 * wire it. These go red if ref-forwarding breaks.
 */
describe('DatePickerInput', () => {
  it('renders a type=date input and forwards the ref to it (ref-as-prop)', () => {
    const ref = createRef<HTMLInputElement>();
    const { container } = render(<DatePickerInput ref={ref} aria-label="dob" />);
    const input = container.querySelector('input');
    expect(input).not.toBeNull();
    expect(input).toHaveAttribute('type', 'date');
    expect(ref.current).toBe(input);
  });

  it('merges a custom className onto the input', () => {
    const { container } = render(<DatePickerInput className="my-custom-class" />);
    expect(container.querySelector('input')?.className).toContain('my-custom-class');
  });
});
