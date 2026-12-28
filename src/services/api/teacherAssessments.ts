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
  /** Then only its grades can be read. */
  isSectionArchived: boolean;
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

export type Question = {
  questionId: number;
  cardId: number;
  /** What the student reads: the teacher's wording, or the one of the card. */
  prompt: string;
  isPromptEdited: boolean;
  cardFront: string;
  options: { optionId: number; text: string; isCorrect: boolean }[];
  /** False when its card was deleted or lost its options: it has to be removed. */
  isUsable: boolean;
};
/** `questions` come in order. */
export type Assessment = AssessmentSummary & { questions: Question[] };
export type AvailableCard = { cardId: number; front: string; back: string };

export type GradedAttempt = {
  attemptNumber: number;
  /** Percentage. */
  masteryPct: number;
  /** Over 20. */
  grade: number;
  finishedAt: string;
  /** It arrived after the closing date and counts, because it started before (RNF-11). */
  isLateSync: boolean;
};
/** Started and not ended, as far as the server knows: its phone may have more to send. */
export type UnfinishedAttempt = {
  attemptId: string;
  attemptNumber: number;
  startedAt: string;
  /** Null without a time limit. A pause still going on is not counted. */
  timeEndsAt: string | null;
  isTimeUp: boolean;
};
export type StudentGrade = {
  studentId: number;
  name: string;
  /** False when they presented it and are no longer in the section. */
  isEnrolled: boolean;
  /** The finished ones, in order. */
  attempts: GradedAttempt[];
  /** Never counts for the grade. */
  unfinishedAttempt: UnfinishedAttempt | null;
  /** The attempt number that counts; null when they have not presented it. */
  countingAttempt: number | null;
  reachedMinimum: boolean;
  hasPendingPlan: boolean;
  /** Granted by the teacher; 0 and null when there is no exception. */
  extraTimeSec: number;
  newClosesAt: string | null;
};
export type Grades = {
  assessment: AssessmentSummary;
  /** The average is over 20, and null until somebody presents it. */
  summary: { studentCount: number; submittedCount: number; reachedCount: number; averageGrade: number | null };
  students: StudentGrade[];
};

/** Dates in ISO with their zone. What is left out stays as it was granted before. */
export type ExceptionInput = { extraTimeSec?: number; newClosesAt?: string; reason: string };
export type AssessmentException = Pick<StudentGrade, 'studentId' | 'name' | 'extraTimeSec' | 'newClosesAt'> & { reason: string; grantedAt: string };

type Answer = Promise<{ assessment: Assessment }>;

const base = (institutionId: number) => `/institutions/${institutionId}/assessments`;
const one = (institutionId: number, assessmentId: number) => `${base(institutionId)}/${assessmentId}`;

export const teacherAssessmentsApi = {
  /** Newest first, of the current sections or of the archived ones. */
  list: (token: string, institutionId: number, archived = false) =>
    request<{ assessments: AssessmentSummary[] }>(`${base(institutionId)}${archived ? '?archived=true' : ''}`, { token }),
  detail: (token: string, institutionId: number, assessmentId: number) =>
    request<{ assessment: Assessment }>(one(institutionId, assessmentId), { token }),
  /** `questionCount` of the answer is lower than the one sent when the deck did not have enough cards. */
  create: (token: string, institutionId: number, input: NewAssessment) =>
    request<{ assessment: Assessment }>(base(institutionId), { method: 'POST', body: input, token }),
  /** Only what is sent changes. */
  update: (token: string, institutionId: number, assessmentId: number, patch: Partial<AssessmentSettings>) =>
    request<{ assessment: Assessment }>(one(institutionId, assessmentId), { method: 'PATCH', body: patch, token }),
  /** Only a draft. */
  remove: (token: string, institutionId: number, assessmentId: number) =>
    request<void>(one(institutionId, assessmentId), { method: 'DELETE', token }),
  /** Cards of its deck that can be a question and are not one yet. */
  availableCards: (token: string, institutionId: number, assessmentId: number) =>
    request<{ cards: AvailableCard[] }>(`${one(institutionId, assessmentId)}/available-cards`, { token }),
  // Every change of the questions answers with the whole assessment.
  addQuestions: (token: string, institutionId: number, assessmentId: number, cardIds: number[]): Answer =>
    request(`${one(institutionId, assessmentId)}/questions`, { method: 'POST', body: { cardIds }, token }),
  /** Every question once. */
  reorder: (token: string, institutionId: number, assessmentId: number, questionIds: number[]): Answer =>
    request(`${one(institutionId, assessmentId)}/questions/order`, { method: 'PUT', body: { questionIds }, token }),
  /** The same text of the card goes back to it. The card never changes. */
  rewrite: (token: string, institutionId: number, assessmentId: number, questionId: number, prompt: string): Answer =>
    request(`${one(institutionId, assessmentId)}/questions/${questionId}`, { method: 'PATCH', body: { prompt }, token }),
  removeQuestion: (token: string, institutionId: number, assessmentId: number, questionId: number): Answer =>
    request(`${one(institutionId, assessmentId)}/questions/${questionId}`, { method: 'DELETE', token }),
  /** Without an opening date it opens now. */
  publish: (token: string, institutionId: number, assessmentId: number): Answer =>
    request(`${one(institutionId, assessmentId)}/publish`, { method: 'POST', token }),
  close: (token: string, institutionId: number, assessmentId: number): Answer =>
    request(`${one(institutionId, assessmentId)}/close`, { method: 'POST', token }),
  reopen: (token: string, institutionId: number, assessmentId: number, closesAt: string): Answer =>
    request(`${one(institutionId, assessmentId)}/reopen`, { method: 'POST', body: { closesAt }, token }),
  /** Not of a draft. */
  grades: (token: string, institutionId: number, assessmentId: number) =>
    request<Grades>(`${one(institutionId, assessmentId)}/grades`, { token }),
  /** The CSV file: cédula, name, grade, mastery and attempt of each student. */
  gradesCsv: (token: string, institutionId: number, assessmentId: number) =>
    request<string>(`${one(institutionId, assessmentId)}/grades.csv`, { token, as: 'text' }),
  /** Extra time or a closing date of their own (RF-42). Repeating it leaves the same. */
  grant: (token: string, institutionId: number, assessmentId: number, studentId: number, body: ExceptionInput) =>
    request<{ exception: AssessmentException }>(`${one(institutionId, assessmentId)}/exceptions/${studentId}`, { method: 'PUT', body, token }),
  /** Only one that has not ended: 409 ATTEMPT_FINISHED, or 404 ATTEMPT_NOT_FOUND when it was already voided. */
  voidAttempt: (token: string, institutionId: number, assessmentId: number, attemptId: string) =>
    request<void>(`${one(institutionId, assessmentId)}/attempts/${attemptId}`, { method: 'DELETE', token }),
};
