// Assessment routes of the teacher (memora-api src/assessments/assessments.routes.ts). Dates are sent in ISO with their
// zone and come back in UTC without it.
import { request } from './client';

export type AssessmentSettings = {
  title: string;
  /** Percentage. */
  minMastery: number;
  /** Null: without limit. */
  totalTimeMin: number | null;
  timePerQuestionSec: number | null;
  /** Null: it opens when it is published. */
  opensAt: string | null;
  closesAt: string | null;
  updatesCards: boolean;
  createsPlan: boolean;
  allowsRetake: boolean;
  showGrade: boolean;
};

export type NewAssessment = AssessmentSettings & { sectionId: number; deckId: number; questionCount: number };

export type AssessmentSummary = NewAssessment & {
  assessmentId: number;
  sectionName: string;
  subjectName: string;
  deckName: string;
  status: 'draft' | 'published' | 'closed';
  /** What the status and the dates mean right now. */
  phase: 'draft' | 'scheduled' | 'open' | 'closed';
  /** Active students of the section, and how many of them finished an attempt. */
  studentCount: number;
  submittedCount: number;
  hasAttempts: boolean;
};

const base = (institutionId: number) => `/institutions/${institutionId}/assessments`;

export const teacherAssessmentsApi = {
  /** Newest first, of the sections that are not archived. */
  list: (token: string, institutionId: number) =>
    request<{ assessments: AssessmentSummary[] }>(base(institutionId), { token }),
  detail: (token: string, institutionId: number, assessmentId: number) =>
    request<{ assessment: AssessmentSummary }>(`${base(institutionId)}/${assessmentId}`, { token }),
  /** `questionCount` of the answer is lower than the one sent when the deck did not have enough cards. */
  create: (token: string, institutionId: number, input: NewAssessment) =>
    request<{ assessment: AssessmentSummary }>(base(institutionId), { method: 'POST', body: input, token }),
  /** Only what is sent changes. */
  update: (token: string, institutionId: number, assessmentId: number, patch: Partial<AssessmentSettings>) =>
    request<{ assessment: AssessmentSummary }>(`${base(institutionId)}/${assessmentId}`, { method: 'PATCH', body: patch, token }),
  /** Only a draft. */
  remove: (token: string, institutionId: number, assessmentId: number) =>
    request<void>(`${base(institutionId)}/${assessmentId}`, { method: 'DELETE', token }),
};
