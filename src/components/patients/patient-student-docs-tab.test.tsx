import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PatientStudentDocsTab } from './patient-student-docs-tab';
import type { StudentVerification } from './types';

/**
 * The Student Docs tab must always give management something to act on:
 * the uploaded documents when they exist, or a loud "no proof on file"
 * warning when they don't (a student membership without proof is the case
 * management most needs to catch).
 */
describe('PatientStudentDocsTab', () => {
  it('renders each uploaded document with a link to its stream URL', () => {
    const verification: StudentVerification = {
      is_student: true,
      status: 'pending',
      submitted_at: 'Feb 23, 2026 06:33 PM',
      reviewed_at: null,
      documents: [
        { filename: 'student_doc_1.jpeg', url: '/api/files/student-verification/student_doc_1.jpeg', is_pdf: false },
        { filename: 'proof.pdf', url: '/api/files/student-verification/proof.pdf', is_pdf: true },
      ],
    };

    render(<PatientStudentDocsTab verification={verification} />);

    const imageLink = screen.getByTitle('student_doc_1.jpeg');
    expect(imageLink).toHaveAttribute('href', '/api/files/student-verification/student_doc_1.jpeg');
    const pdfLink = screen.getByTitle('proof.pdf');
    expect(pdfLink).toHaveAttribute('href', '/api/files/student-verification/proof.pdf');
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('warns loudly when a student member has no documents on file', () => {
    const verification: StudentVerification = {
      is_student: true,
      status: null,
      documents: [],
    };

    render(<PatientStudentDocsTab verification={verification} />);

    expect(screen.getByText(/no verification documents uploaded/i)).toBeInTheDocument();
  });

  it('shows the rejection reason when the verification was rejected', () => {
    const verification: StudentVerification = {
      is_student: true,
      status: 'rejected',
      rejection_reason: 'ID expired',
      documents: [
        { filename: 'id.png', url: '/api/files/student-verification/id.png', is_pdf: false },
      ],
    };

    render(<PatientStudentDocsTab verification={verification} />);

    expect(screen.getByText(/ID expired/)).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
  });
});
