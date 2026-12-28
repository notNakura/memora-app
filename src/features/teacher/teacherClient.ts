// The teacher API bound to one institution and to the session's token runner (withAccess), so screens 24-28
// (and a future wide web layout) only see plain async calls and tests can fake them.
import type { Membership } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import {
  teacherApi,
  type Assignment,
  type EndorsementDecision,
  type JoinRequest,
  type JoinSettingsPatch,
  type PendingEndorsement,
  type RequestsSummary,
  type RosterImport,
  type RosterPreview,
  type RosterStudent,
  type SectionHeader,
  type SectionSummary,
  type StudentPerformance,
  type TeacherApi,
  type TeacherCard,
} from '../../services/api/teacher';
import { institutionForRole } from '../auth/startRoute';

export type TeacherClient = {
  sections(): Promise<SectionSummary[]>;
  section(sectionId: number): Promise<{ section: SectionHeader; students: RosterStudent[] }>;
  updateJoinSettings(sectionId: number, patch: JoinSettingsPatch): Promise<SectionHeader>;
  regenerateCode(sectionId: number): Promise<SectionHeader>;
  requests(sectionId: number): Promise<{ section: SectionHeader; summary: RequestsSummary; requests: JoinRequest[] }>;
  decide(sectionId: number, decision: 'approve' | 'reject', studentIds: number[]): Promise<number>;
  student(sectionId: number, studentId: number): Promise<StudentPerformance>;
  /** RF-45: the student stops seeing the section; what they did is kept. */
  removeStudent(sectionId: number, studentId: number): Promise<void>;
  unlockUnit(sectionId: number, studentId: number, unitId: number, reason: string): Promise<void>;
  previewRoster(sectionId: number, csv: string): Promise<RosterPreview>;
  importRoster(sectionId: number, csv: string): Promise<RosterImport>;
  pendingEndorsements(sectionId: number): Promise<PendingEndorsement[]>;
  /** Every card of the deck: the server sends them by pages. */
  deckCards(deckId: number): Promise<TeacherCard[]>;
  decideEndorsement(sectionId: number, deckId: number, decision: EndorsementDecision, comment: string | null): Promise<void>;
  /** An undefined date keeps the current one; null removes it. */
  assignDeck(sectionId: number, deckId: number, examDate: string | null | undefined): Promise<{ assignment: Assignment; visibilityChanged: boolean }>;
  unassignDeck(sectionId: number, deckId: number): Promise<void>;
};

export type AccessRunner = <T>(call: (token: string) => Promise<T>) => Promise<T>;

export function bindTeacherApi(run: AccessRunner, institutionId: number, api: TeacherApi = teacherApi): TeacherClient {
  const i = institutionId;
  return {
    sections: async () => (await withDeadline(run((t) => api.sections(t, i)))).sections,
    section: (sectionId) => run((t) => api.section(t, i, sectionId)),
    updateJoinSettings: async (sectionId, patch) => (await run((t) => api.updateJoinSettings(t, i, sectionId, patch))).section,
    regenerateCode: async (sectionId) => (await run((t) => api.regenerateCode(t, i, sectionId))).section,
    requests: (sectionId) => run((t) => api.requests(t, i, sectionId)),
    decide: async (sectionId, decision, ids) => (await run((t) => api.decide(t, i, sectionId, decision, ids))).decided,
    student: (sectionId, studentId) => run((t) => api.student(t, i, sectionId, studentId)),
    removeStudent: (sectionId, studentId) => run((t) => api.removeStudent(t, i, sectionId, studentId)),
    unlockUnit: async (sectionId, studentId, unitId, reason) => {
      await run((t) => api.unlockUnit(t, i, sectionId, studentId, unitId, reason));
    },
    previewRoster: (sectionId, csv) => run((t) => api.previewRoster(t, i, sectionId, csv)),
    importRoster: (sectionId, csv) => run((t) => api.importRoster(t, i, sectionId, csv)),
    pendingEndorsements: async (sectionId) => (await withDeadline(run((t) => api.endorsements(t, i, sectionId)))).endorsements,
    deckCards: async (deckId) => {
      const cards: TeacherCard[] = [];
      let after: number | null = null;
      do {
        const from: number | null = after;
        const page: { cards: TeacherCard[]; nextAfter: number | null } = await withDeadline(run((t) => api.deckCards(t, i, deckId, from)));
        cards.push(...page.cards);
        after = page.nextAfter;
      } while (after !== null);
      return cards;
    },
    decideEndorsement: async (sectionId, deckId, decision, comment) => {
      await withDeadline(run((t) => api.decideEndorsement(t, i, sectionId, deckId, { decision, comment })));
    },
    assignDeck: (sectionId, deckId, examDate) => withDeadline(run((t) => api.assignDeck(t, i, sectionId, deckId, examDate))),
    unassignDeck: (sectionId, deckId) => withDeadline(run((t) => api.unassignDeck(t, i, sectionId, deckId))),
  };
}

/** Institution of the teacher view (see institutionForRole). */
export const teacherInstitutionFor = (memberships: Membership[], activeInstitutionId: number | null) =>
  institutionForRole(memberships, 'teacher', activeInstitutionId);
