import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PlanHeaderPicker } from './plan-header-picker';
import type { PlanCreateFormData, PatientSearchResult } from '@/lib/plan-api';

/**
 * PlanHeaderPicker is the shared "build a plan around a patient + arrived
 * consultation" header. The load-bearing bits (each of which previously
 * diverged between the three create dialogs):
 *   • create mode auto-selects the latest consultation and derives its branch;
 *   • when the patient has no arrived/converted consultation it shows a
 *     blocker instead of a silent empty dropdown;
 *   • edit mode never auto-selects and locks the patient to a read-only chip.
 */
// Isolate the header logic from PatientPicker's async search.
vi.mock('./patient-picker', () => ({ PatientPicker: () => <div data-testid="patient-picker" /> }));

const PATIENT: PatientSearchResult = { id: 1, name: 'Alice', phone: '0300' };
const formData = (over: Partial<PlanCreateFormData> = {}): PlanCreateFormData =>
  ({ patient_specific_data_loaded: true, appointmentArray: [], ...over } as unknown as PlanCreateFormData);

describe('PlanHeaderPicker', () => {
  it('create mode auto-selects the latest consultation and derives its branch', async () => {
    const onAppointmentChange = vi.fn();
    render(
      <PlanHeaderPicker
        patient={PATIENT}
        appointmentId=""
        onPatientChange={vi.fn()}
        onAppointmentChange={onAppointmentChange}
        formData={formData({ appointmentArray: [{ id: '12.A', name: 'May 1 · Dr A', location_id: 3 }] })}
      />,
    );
    await waitFor(() => expect(onAppointmentChange).toHaveBeenCalledWith('12.A', '3'));
  });

  it('shows the "no arrived consultation" blocker when the patient has none', () => {
    render(
      <PlanHeaderPicker
        patient={PATIENT}
        appointmentId=""
        onPatientChange={vi.fn()}
        onAppointmentChange={vi.fn()}
        formData={formData({ appointmentArray: [], patient_specific_data_loaded: true })}
      />,
    );
    expect(screen.getByText(/no arrived consultation found/i)).toBeInTheDocument();
  });

  it('edit mode does NOT auto-select and locks the patient to a read-only chip', () => {
    const onAppointmentChange = vi.fn();
    render(
      <PlanHeaderPicker
        mode="edit"
        patient={PATIENT}
        appointmentId="5.A"
        onPatientChange={vi.fn()}
        onAppointmentChange={onAppointmentChange}
        editAppointments={[{ id: '5.A', label: 'Apr 2 · Dr B', type: 'A' }]}
      />,
    );
    expect(onAppointmentChange).not.toHaveBeenCalled();
    expect(screen.getByText('Alice')).toBeInTheDocument();          // locked chip
    expect(screen.queryByTestId('patient-picker')).not.toBeInTheDocument();
  });
});
