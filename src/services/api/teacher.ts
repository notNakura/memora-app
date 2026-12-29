// Teacher panel routes of memora-api (memora-api src/teacher/teacher.routes.ts). The active institution goes in the
// path (/institutions/:id/teacher/...), so `request` needs no extra header. Birth date and sex never come back.
import { postCsv, request } from './client';
import type { CatalogDeck, Pictured } from './decks';

export type JoinMode = 'open' | 'approval' | 'roster';
export type AttentionReason = 'below_minimum' | 'inactive' | 'plan_incomplete' | 'assessment_missing';

export type UnitMastery = { unitId: number; number: number; name: string; mastery: number | null };

export type SectionHeader = {
  sectionId: number;
  subjectCode: string;
  subjectName: string;
  sectionName: string;
  termName: string;
  joinCode: string;
  /** <address of the server>/u/<CODE>, with its https:// (docs/01_producto.md). */
  inviteLink: string;
  joinMode: JoinMode;
  capacity: number | null;
  /** 'YYYY-MM-DD': the code works until 23:59 of that day; null when it does not expire. */
  codeExpiresOn: string | null;
  codeExpired: boolean;
  activeCount: number;
  pendingCount: number;
  invitedCount: number;
};

/** Panel docente (24): a section card. */
export type SectionSummary = Omit<SectionHeader, 'joinCode' | 'inviteLink'> & {
  pendingEndorsementCount: number;
  units: UnitMastery[];
};

export type RosterStudent = {
  studentId: number;
  name: string;
  /** 0-100, or null when the student has not reviewed the section's cards yet. */
  mastery: number | null;
  lastReviewAt: string | null;
  daysSinceReview: number | null;
  attention: AttentionReason[];
};

export type JoinRequest = {
  studentId: number;
  name: string;
  nationalId: string | null;
  email: string;
  requestedAt: string;
  /** Their cédula is on the section's list under another email (screen 27). */
  onRoster: boolean;
};

export type RequestsSummary = { pending: number; onRoster: number; notOnRoster: number; active: number };

export type StudentPerformance = {
  student: { studentId: number; name: string; nationalId: string | null; extendedTime: boolean };
  overall: number | null;
  /** `locked`: the student's own phone keeps its new cards back. Missing when the server does not say. */
  units: (UnitMastery & { unlocked: boolean; locked?: boolean })[];
  lastReviewAt: string | null;
  daysSinceReview: number | null;
  /** Reviews per day, last 7 days, oldest first. */
  activity: { day: string; reviews: number }[];
  assessments: { assessmentId: number; title: string; attemptNumber: number; masteryPct: number | null; grade: number | null }[];
  hardestCards: { cardId: number; front: string; lapses: number }[];
  streak: { currentDays: number; bestStreak: number } | null;
  plan: { day: number; days: number; completed: boolean } | null;
};

export type RosterRow = {
  line: number;
  nationalId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  status: 'new' | 'existing' | 'enrolled' | 'error';
  error?: string;
};

export type RosterPreview = { rows: RosterRow[]; validCount: number; errorCount: number };
export type RosterImport = {
  rows: RosterRow[];
  imported: number;
  created: number;
  invited: number;
  activated: number;
  errorCount: number;
};

/** A deck of a student waiting for this teacher, oldest request first. */
export type PendingEndorsement = { requestedAt: string; deck: CatalogDeck };
export type EndorsementDecision = 'approve' | 'reject';

/** A card as the teacher reads it before endorsing its deck. */
export type TeacherCard = {
  cardId: number;
  unit: { unitId: number; number: number; name: string } | null;
  type: 'basic' | 'cloze' | 'image_occlusion' | 'ordering';
  front: string;
  back: string;
  options: { optionId: number; text: string; isCorrect: boolean }[];
} & Pictured;

/** Days as YYYY-MM-DD. */
export type Assignment = { deckId: number; sectionId: number; assignedAt: string; examDate: string | null };

export type JoinSettingsPatch = { joinMode?: JoinMode; capacity?: number | null; codeExpiresOn?: string | null };

const base = (institutionId: number) => `/institutions/${institutionId}/teacher`;
const sectionPath = (institutionId: number, sectionId: number) => `${base(institutionId)}/sections/${sectionId}`;

export const teacherApi = {
  sections: (token: string, institutionId: number) =>
    request<{ sections: SectionSummary[] }>(`${base(institutionId)}/sections`, { token }),
  section: (token: string, institutionId: number, sectionId: number) =>
    request<{ section: SectionHeader; students: RosterStudent[] }>(sectionPath(institutionId, sectionId), { token }),
  updateJoinSettings: (token: string, institutionId: number, sectionId: number, patch: JoinSettingsPatch) =>
    request<{ section: SectionHeader }>(`${sectionPath(institutionId, sectionId)}/join-settings`, {
      method: 'PATCH',
      body: patch,
      token,
    }),
  regenerateCode: (token: string, institutionId: number, sectionId: number) =>
    request<{ section: SectionHeader }>(`${sectionPath(institutionId, sectionId)}/join-code`, { method: 'POST', token }),
  requests: (token: string, institutionId: number, sectionId: number) =>
    request<{ section: SectionHeader; summary: RequestsSummary; requests: JoinRequest[] }>(
      `${sectionPath(institutionId, sectionId)}/requests`,
      { token },
    ),
  decide: (token: string, institutionId: number, sectionId: number, decision: 'approve' | 'reject', studentIds: number[]) =>
    request<{ decided: number }>(`${sectionPath(institutionId, sectionId)}/requests/decision`, {
      method: 'POST',
      body: { decision, studentIds },
      token,
    }),
  student: (token: string, institutionId: number, sectionId: number, studentId: number) =>
    request<StudentPerformance>(`${sectionPath(institutionId, sectionId)}/students/${studentId}`, { token }),
  removeStudent: (token: string, institutionId: number, sectionId: number, studentId: number) =>
    request<void>(`${sectionPath(institutionId, sectionId)}/students/${studentId}`, { method: 'DELETE', token }),
  unlockUnit: (token: string, institutionId: number, sectionId: number, studentId: number, unitId: number, reason: string) =>
    request<{ unlock: { unitId: number; grantedAt: string } }>(
      `${sectionPath(institutionId, sectionId)}/students/${studentId}/unlocks`,
      { method: 'POST', body: { unitId, reason }, token },
    ),
  previewRoster: (token: string, institutionId: number, sectionId: number, csv: string) =>
    postCsv<RosterPreview>(`${sectionPath(institutionId, sectionId)}/roster/preview`, token, csv),
  importRoster: (token: string, institutionId: number, sectionId: number, csv: string) =>
    postCsv<RosterImport>(`${sectionPath(institutionId, sectionId)}/roster`, token, csv),
  endorsements: (token: string, institutionId: number, sectionId: number) =>
    request<{ endorsements: PendingEndorsement[] }>(`${sectionPath(institutionId, sectionId)}/endorsements`, { token }),
  /** A rejection needs a comment (RF-44). */
  decideEndorsement: (
    token: string,
    institutionId: number,
    sectionId: number,
    deckId: number,
    body: { decision: EndorsementDecision; comment: string | null },
  ) => request<unknown>(`${sectionPath(institutionId, sectionId)}/endorsements/${deckId}/decision`, { method: 'POST', body, token }),
  /** `after` is the `nextAfter` of the previous page, null on the first one. */
  deckCards: (token: string, institutionId: number, deckId: number, after: number | null) =>
    request<{ cards: TeacherCard[]; nextAfter: number | null }>(
      `${base(institutionId)}/decks/${deckId}/cards?limit=100${after === null ? '' : `&after=${after}`}`,
      { token },
    ),
  /**
   * Assigns the deck or changes its exam date: null removes it, undefined keeps the current one. A private deck of the
   * teacher becomes visible to the sections.
   */
  assignDeck: (token: string, institutionId: number, sectionId: number, deckId: number, examDate: string | null | undefined) =>
    request<{ assignment: Assignment; visibilityChanged: boolean }>(
      `${sectionPath(institutionId, sectionId)}/assignments/${deckId}`,
      { method: 'PUT', body: { examDate }, token },
    ),
  unassignDeck: (token: string, institutionId: number, sectionId: number, deckId: number) =>
    request<void>(`${sectionPath(institutionId, sectionId)}/assignments/${deckId}`, { method: 'DELETE', token }),
};

export type TeacherApi = typeof teacherApi;
