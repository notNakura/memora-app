// Error reports and problem cards of memora-api (src/reports/reports.routes.ts): screen 29. Reporting itself goes with the sync.
import { request } from './client';

export type ReportReason = 'missing_answer' | 'wrong_answer' | 'confusing' | 'inappropriate';

type AttendedCard = {
  cardId: number;
  type: string;
  front: string;
  back: string;
  version: number;
  /** UTC, without a zone. */
  updatedAt: string;
  deck: { deckId: number; name: string };
  /** The person is the author: only they can correct it. */
  isOwn: boolean;
};
export type ReportedCard = AttendedCard & {
  /** People, not reports. The server never says who they are. */
  reporterCount: number;
  lastReportId: number;
  /** The author, and some report is not of inappropriate content. */
  canDismiss: boolean;
  /** Newest first. */
  reports: { reason: ReportReason; description: string | null; reportedAt: string; daysAgo: number }[];
};
export type ProblemCard = AttendedCard & { studentCount: number };
export type Reports = { reports: ReportedCard[]; problemCards: ProblemCard[] };

export const RESPONSE_MAX = 120;

export const reportsApi = {
  list: (accessToken: string, institutionId: number) => request<Reports>(`/institutions/${institutionId}/reports`, { token: accessToken }),
  /** Closes the reports up to `lastReportId`; repeating it gives the same. */
  dismiss: (accessToken: string, institutionId: number, cardId: number, input: { lastReportId: number; response?: string }) =>
    request<void>(`/institutions/${institutionId}/reports/cards/${cardId}/dismiss`, { method: 'POST', body: input, token: accessToken }),
};
