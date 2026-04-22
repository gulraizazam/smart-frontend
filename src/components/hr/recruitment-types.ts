/**
 * Recruitment module wire format.
 *
 *   GET    /api/hr/recruitment                         → RecruitmentIndexResponse
 *   GET    /api/hr/recruitment/summary                 → RecruitmentSummary
 *   POST   /api/hr/recruitment                         → RecruitmentCandidate (multipart)
 *   GET    /api/hr/recruitment/{id}                    → RecruitmentCandidate
 *   PATCH  /api/hr/recruitment/{id}                    → RecruitmentCandidate (multipart)
 *   PATCH  /api/hr/recruitment/{id}/status             → RecruitmentCandidate
 *   GET    /api/hr/recruitment/{id}/cv                 → binary (inline)
 *   GET    /api/hr/recruitment/{id}/cv/download        → binary (attachment)
 *   POST   /api/hr/recruitment/{id}/convert            → { user, candidate }
 *   DELETE /api/hr/recruitment/{id}                    → {}
 */

export type CandidateStatus =
  | 'scheduled'
  | 'in_review'
  | 'shortlisted'
  | 'on_hold'
  | 'offer'
  | 'hired'
  | 'offer_declined'
  | 'rejected'
  | 'blacklisted';

export const CANDIDATE_STATUSES: Array<{ id: CandidateStatus; name: string }> = [
  { id: 'scheduled', name: 'Scheduled' },
  { id: 'in_review', name: 'In Review' },
  { id: 'shortlisted', name: 'Shortlisted' },
  { id: 'on_hold', name: 'On Hold' },
  { id: 'offer', name: 'Offer' },
  { id: 'hired', name: 'Hired' },
  { id: 'offer_declined', name: 'Offer Declined' },
  { id: 'rejected', name: 'Rejected' },
  { id: 'blacklisted', name: 'Blacklisted' },
];

export type InterviewType = 'ceo' | 'director' | 'hr';
export type InterviewVerdict = 'strong_hire' | 'hire' | 'no_hire' | 'strong_no_hire' | null;

export const INTERVIEW_TYPES: Array<{ id: InterviewType; name: string }> = [
  { id: 'ceo', name: 'CEO' },
  { id: 'director', name: 'Director' },
  { id: 'hr', name: 'HR' },
];

export const INTERVIEW_VERDICTS: Array<{ id: Exclude<InterviewVerdict, null>; name: string }> = [
  { id: 'strong_hire', name: 'Strong Hire' },
  { id: 'hire', name: 'Hire' },
  { id: 'no_hire', name: 'No Hire' },
  { id: 'strong_no_hire', name: 'Strong No Hire' },
];

export type InterviewFormPayload = {
  interviewer_id: number;
  interview_date: string;
  interview_type: InterviewType;
  interview_notes?: string;
  score_communication?: number | null;
  score_technical?: number | null;
  score_cultural_fit?: number | null;
  score_experience?: number | null;
  score_personality?: number | null;
  verdict?: Exclude<InterviewVerdict, null> | null;
};

export type InterviewItem = {
  id: number;
  candidate_id: number;
  interviewer: { id: number; name: string } | null;
  interview_date: string | null;
  interview_type: InterviewType | null;
  interview_type_label?: string;
  interview_notes?: string | null;
  scores: {
    communication?: number | null;
    technical?: number | null;
    cultural_fit?: number | null;
    experience?: number | null;
    personality?: number | null;
  };
  average_score?: number | null;
  verdict?: InterviewVerdict;
  has_scorecard?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type RecruitmentCandidate = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  status: CandidateStatus;
  status_label?: string;
  notes: string | null;
  has_cv: boolean;
  cv_drive_upload_status?: string | null;
  cv_google_drive_url?: string | null;
  designation?: { id: number; name: string } | null;
  city?: { id: number; name: string } | null;
  location?: { id: number; name: string } | null;
  converted_user?: { id: number; name: string } | null;
  converted_user_id?: number | null;
  interviews_count?: number;
  interviews?: InterviewItem[];
  created_at?: string;
  updated_at?: string;
};

export type RecruitmentIndexResponse = {
  items: RecruitmentCandidate[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type RecruitmentSummary = {
  total: number;
  open: number;
} & Record<CandidateStatus, number>;

export type ConvertCandidatePayload = {
  name: string;
  email?: string;
  phone?: string;
  password: string;
  user_type_id: '2' | '5';
  department_id?: number;
  hire_date?: string;
  employment_type?: 'full_time' | 'part_time' | 'contract';
  salary?: number;
  role_id?: number;
};
