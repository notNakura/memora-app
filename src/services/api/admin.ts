// Institution administration routes (memora-api src/admin/admin.routes.ts):
// screens 34, 36 and 37. The institution goes in the path, so the shared request helper is enough; only
// the roster CSV goes as text/csv (it can be larger than the server's JSON limit).
import { postCsv, request, type InstitutionType, type MembershipRole } from './client';
import type { Pictured } from './decks';
import type { TeacherCard } from './teacher';

export type JoinMode = 'open' | 'approval' | 'roster';
export type MemberStatus = 'invited' | 'pending' | 'active' | 'rejected' | 'removed';

export type JoinSettings = {
  code: string;
  joinMode: JoinMode;
  /** Last day the code works (YYYY-MM-DD), or null. */
  codeExpiresOn: string | null;
  codeExpired: boolean;
  pendingCount: number;
};

export type AdminEntry = { membershipId: number; userId: number; name: string; areaId: number | null; areaName: string | null };
export type AreaEntry = {
  areaId: number;
  name: string;
  subjectCount: number;
  admins: { membershipId: number; userId: number; name: string }[];
};
/** How many there are, also closed or archived ones: what was done once is not asked again. */
export type SetupProgress = {
  type: InstitutionType;
  terms: number;
  subjects: number;
  sections: number;
  /** Active ones. */
  teachers: number;
  sectionsWithTeacher: number;
  enrollments: number;
};
export type Overview = {
  join: JoinSettings;
  areas: AreaEntry[];
  admins: AdminEntry[];
  /** Older servers do not send it. */
  setup?: SetupProgress;
};
export type Candidate = { userId: number; name: string; email: string };

export type Member = {
  membershipId: number;
  userId: number;
  name: string;
  email: string;
  nationalId: string | null;
  role: MembershipRole;
  status: MemberStatus;
  areaId: number | null;
  areaName: string | null;
  emailEditable: boolean;
};

export type JoinRequest = {
  membershipId: number;
  userId: number;
  name: string;
  email: string;
  role: MembershipRole;
  areaId: number | null;
  requestedAt: string;
  inRoster: boolean;
};

export type RosterRow = {
  line: number;
  nationalId: string;
  firstNames: string;
  lastNames: string;
  email: string;
  role: 'student' | 'teacher' | null;
  section: string | null;
  outcome: 'created' | 'linked' | null;
  error: string | null;
};

export type RosterResult = {
  fileName: string | null;
  totalRows: number;
  created: number;
  loaded: number;
  errorCount: number;
  rows: RosterRow[];
};

export type LastImport = {
  occurredAt: string;
  actorName: string;
  fileName: string | null;
  totalRows: number;
  created: number;
  loaded: number;
  errors: { line: number; nationalId: string; message: string }[];
};

export type SexGroup = 'female' | 'male' | 'not_given';
export type AgeGroup = 'under_18' | '18_20' | '21_23' | '24_26' | '27_plus' | 'not_given';
/** `count` is null when the server hides it: the group is small, or it would give away one that is. */
export type StatGroup<G extends string> = { group: G; count: number | null };
export type StudentStats = { total: number; sex: StatGroup<SexGroup>[]; age: StatGroup<AgeGroup>[] };

export type ReportedDeck = {
  deckId: number;
  name: string;
  visibility: 'section' | 'institution';
  authorName: string;
  cardCount: number;
  studentCount: number;
  reportCount: number;
  isHidden: boolean;
};
/** Never who sent it; `reportedAt` is a day (YYYY-MM-DD). */
export type InappropriateReport = { description: string | null; reportedAt: string; daysAgo: number };
/**
 * An image card brings its image while the administrator can see it: until the report is settled. A server from before does
 * not send `back` nor `reports`, and cannot open the deck nor keep the card.
 */
export type ReportedCard = Pictured & {
  cardId: number;
  deckId: number;
  deckName: string;
  type?: TeacherCard['type'];
  front: string;
  back?: string;
  reportCount: number;
  reports?: InappropriateReport[];
  isHidden: boolean;
};
export type ModeratedCard = TeacherCard & { reports: InappropriateReport[]; isHidden: boolean };
export type ModeratedPage = { deck: { deckId: number; name: string }; cards: ModeratedCard[]; nextAfter: number | null };

/** Who or what an action of the log was about. Null: it is not about that, or it no longer exists. */
export type AuditTarget = {
  person: string | null;
  section: { subjectCode: string; name: string } | null;
  area: string | null;
  subject: string | null;
  unit: string | null;
  deck: string | null;
  assessment: string | null;
};

export type AuditEntry = {
  auditId: string;
  occurredAt: string;
  userId: number;
  actorName: string;
  action: string;
  tableName: string;
  recordId: string;
  oldValue: unknown;
  newValue: unknown;
  /** Missing in a server from before. */
  target?: AuditTarget;
};
export type AuditPage = { entries: AuditEntry[]; nextBefore: string | null };
export type AuditFilters = { action?: string; from?: string; to?: string; before?: string; limit?: number };
export type MemberFilters = { q?: string; role?: MembershipRole; status?: MemberStatus };

const base = (institutionId: number) => `/admin/institutions/${institutionId}`;

const query = (params: Record<string, string | number | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export const adminApi = {
  // Áreas y administradores (34)
  overview: (token: string, institutionId: number) => request<Overview>(`${base(institutionId)}/overview`, { token }),
  candidates: (token: string, institutionId: number) =>
    request<{ candidates: Candidate[] }>(`${base(institutionId)}/admin-candidates`, { token }),
  createArea: (token: string, institutionId: number, name: string) =>
    request<{ area: { areaId: number; name: string } }>(`${base(institutionId)}/areas`, { method: 'POST', body: { name }, token }),
  renameArea: (token: string, institutionId: number, areaId: number, name: string) =>
    request<{ area: { areaId: number; name: string } }>(`${base(institutionId)}/areas/${areaId}`, {
      method: 'PATCH',
      body: { name },
      token,
    }),
  deleteArea: (token: string, institutionId: number, areaId: number) =>
    request<void>(`${base(institutionId)}/areas/${areaId}`, { method: 'DELETE', token }),
  assignAdmin: (token: string, institutionId: number, userId: number, areaId: number | null) =>
    request<{ admin: AdminEntry }>(`${base(institutionId)}/admins`, { method: 'POST', body: { userId, areaId }, token }),
  removeAdmin: (token: string, institutionId: number, membershipId: number) =>
    request<void>(`${base(institutionId)}/admins/${membershipId}`, { method: 'DELETE', token }),
  updateJoin: (token: string, institutionId: number, patch: { joinMode?: JoinMode; codeExpiresOn?: string | null }) =>
    request<{ join: JoinSettings }>(`${base(institutionId)}/join`, { method: 'PATCH', body: patch, token }),
  regenerateCode: (token: string, institutionId: number) =>
    request<{ join: JoinSettings }>(`${base(institutionId)}/join/code`, { method: 'POST', token }),

  // Usuarios (36)
  members: (token: string, institutionId: number, filters: MemberFilters = {}) =>
    request<{ members: Member[] }>(`${base(institutionId)}/members${query(filters)}`, { token }),
  studentStats: (token: string, institutionId: number) =>
    request<{ stats: StudentStats }>(`${base(institutionId)}/student-stats`, { token }),
  requests: (token: string, institutionId: number) =>
    request<{ requests: JoinRequest[] }>(`${base(institutionId)}/requests`, { token }),
  decide: (token: string, institutionId: number, membershipIds: number[], decision: 'approve' | 'reject') =>
    request<{ updated: number }>(`${base(institutionId)}/requests/decide`, {
      method: 'POST',
      body: { membershipIds, decision },
      token,
    }),
  changeRole: (token: string, institutionId: number, membershipId: number, role: 'student' | 'teacher') =>
    request<{ member: Member }>(`${base(institutionId)}/members/${membershipId}/role`, { method: 'PATCH', body: { role }, token }),
  removeMember: (token: string, institutionId: number, membershipId: number) =>
    request<{ member: Member }>(`${base(institutionId)}/members/${membershipId}/remove`, { method: 'POST', token }),
  reinstateMember: (token: string, institutionId: number, membershipId: number) =>
    request<{ member: Member }>(`${base(institutionId)}/members/${membershipId}/reinstate`, { method: 'POST', token }),
  /** Emails a code to the member; the admin never sees it. */
  resetMemberPassword: (token: string, institutionId: number, membershipId: number) =>
    request<void>(`${base(institutionId)}/members/${membershipId}/password-reset`, { method: 'POST', token }),
  correctEmail: (token: string, institutionId: number, userId: number, email: string) =>
    request<{ user: { userId: number; email: string } }>(`${base(institutionId)}/users/${userId}/email`, {
      method: 'PATCH',
      body: { email },
      token,
    }),
  previewRoster: (token: string, institutionId: number, csv: string) =>
    postCsv<{ roster: RosterResult }>(`${base(institutionId)}/roster/preview`, token, csv),
  importRoster: (token: string, institutionId: number, csv: string, fileName: string | null) =>
    postCsv<{ roster: RosterResult }>(`${base(institutionId)}/roster/import${query({ fileName: fileName ?? undefined })}`, token, csv),
  lastImport: (token: string, institutionId: number) =>
    request<{ lastImport: LastImport | null }>(`${base(institutionId)}/roster/last-import`, { token }),

  // Moderación y bitácora (37)
  reported: (token: string, institutionId: number) =>
    request<{ decks: ReportedDeck[]; cards: ReportedCard[] }>(`${base(institutionId)}/moderation`, { token }),
  /** `after` is the `nextAfter` of the previous page, null on the first one. */
  moderatedDeck: (token: string, institutionId: number, deckId: number, after: number | null) =>
    request<ModeratedPage>(`${base(institutionId)}/moderation/decks/${deckId}${query({ after: after ?? undefined, limit: 100 })}`, { token }),
  deckAction: (token: string, institutionId: number, deckId: number, action: 'hide' | 'restore' | 'keep') =>
    request<{ deck: { deckId: number; isHidden: boolean } }>(`${base(institutionId)}/moderation/decks/${deckId}/${action}`, {
      method: 'POST',
      token,
    }),
  cardAction: (token: string, institutionId: number, cardId: number, action: 'hide' | 'restore' | 'keep') =>
    request<{ card: { cardId: number; isHidden: boolean } }>(`${base(institutionId)}/moderation/cards/${cardId}/${action}`, {
      method: 'POST',
      token,
    }),
  audit: (token: string, institutionId: number, filters: AuditFilters = {}) =>
    request<AuditPage>(`${base(institutionId)}/audit${query(filters)}`, { token }),
};

export type AdminApi = typeof adminApi;
