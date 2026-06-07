import { useState } from 'react';
import { AlertTriangle, FileText, GraduationCap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import { safeHref } from '@/lib/url';
import type { StudentVerification } from './types';

/**
 * Student-membership verification documents, surfaced on the patient card
 * so management can verify the ID / enrolment proof uploaded when the
 * student membership was sold via Plans.
 *
 * The documents are streamed through the authenticated, account-scoped
 * `/api/files/student-verification/<filename>` route — same-origin cookie
 * auth carries the session, so `<img>`/`<a>` load them directly. When no
 * documents exist the tab shows a loud warning rather than an empty state,
 * because a student membership without proof is exactly what management
 * needs to catch.
 */
export function PatientStudentDocsTab({
  verification,
}: {
  verification: StudentVerification | null | undefined;
}) {
  const docs = verification?.documents ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GraduationCap className="size-4 text-fg-subtle" />
          <h3 className="text-13 font-semibold text-fg">Student verification documents</h3>
          {verification?.status && <StatusBadge status={verification.status} />}
        </div>
        <div className="text-11p5 text-fg-subtle">
          {verification?.submitted_at && <>Submitted {verification.submitted_at}</>}
          {verification?.reviewed_at && <> · Reviewed {verification.reviewed_at}</>}
        </div>
      </div>

      {verification?.status === 'rejected' && verification.rejection_reason && (
        <div className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
          Rejected — {verification.rejection_reason}
        </div>
      )}

      {docs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-warning/40 bg-warning-soft/40 px-4 py-10 text-center">
          <AlertTriangle className="size-5 text-warning" />
          <div className="mt-2 text-13 font-medium text-fg">No verification documents uploaded</div>
          <div className="mt-1 max-w-md text-12 text-fg-muted">
            This student membership has no proof on file, so it can't be verified. Ask the
            selling centre to upload the student's ID / enrolment document.
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {docs.map((doc) => (
            <li key={doc.filename}>
              <DocCard url={doc.url} filename={doc.filename} isPdf={doc.is_pdf} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  const variant = status === 'approved' ? 'success' : status === 'rejected' ? 'danger' : 'warning';
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return (
    <Badge variant={variant} dot>
      {label}
    </Badge>
  );
}

/**
 * One document tile. PDFs render a file-icon card; images render an inline
 * thumbnail. Both open the full document in a new tab on click. Images that
 * fail to load fall back to the same file-icon card so a broken stream
 * doesn't leave a blank square.
 */
function DocCard({ url, filename, isPdf }: { url: string; filename: string; isPdf: boolean }) {
  const [broken, setBroken] = useState(false);
  const showIcon = isPdf || broken;

  return (
    <a
      href={safeHref(url)}
      target="_blank"
      rel="noopener noreferrer"
      title={filename}
      className={cn(
        'group block overflow-hidden rounded-lg ring-1 ring-inset ring-hairline transition-colors hover:ring-accent-cyan/50',
      )}
    >
      <div className="flex aspect-[4/3] items-center justify-center bg-surface">
        {showIcon ? (
          <div className="flex flex-col items-center gap-1 text-fg-subtle">
            <FileText className="size-7" />
            <span className="text-11 font-medium uppercase">{isPdf ? 'PDF' : 'File'}</span>
          </div>
        ) : (
          <img
            src={url}
            alt={filename}
            loading="lazy"
            onError={() => setBroken(true)}
            className="size-full object-cover transition-transform group-hover:scale-[1.02]"
          />
        )}
      </div>
      <div className="truncate px-2 py-1.5 text-11 text-fg-muted">{filename}</div>
    </a>
  );
}
