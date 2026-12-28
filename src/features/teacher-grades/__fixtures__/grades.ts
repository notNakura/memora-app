import type { AssessmentSummary, GradedAttempt, Grades, StudentGrade, UnfinishedAttempt } from '../../../services/api/teacherAssessments';
import { summary } from '../../teacher-assessments/__fixtures__/assessments';

export const attempt = (attemptNumber: number, masteryPct: number, grade: number, over: Partial<GradedAttempt> = {}): GradedAttempt => ({
  attemptNumber,
  masteryPct,
  grade,
  finishedAt: '2099-01-15T12:00:00',
  isLateSync: false,
  ...over,
});

export const unfinished = (over: Partial<UnfinishedAttempt> = {}): UnfinishedAttempt => ({
  attemptId: 'aaaa',
  attemptNumber: 1,
  startedAt: '2099-01-15T12:00:00',
  timeEndsAt: '2099-01-15T12:20:00',
  isTimeUp: true,
  ...over,
});

export const student = (studentId: number, name: string, attempts: GradedAttempt[] = [], over: Partial<StudentGrade> = {}): StudentGrade => ({
  studentId,
  name,
  isEnrolled: true,
  attempts,
  unfinishedAttempt: null,
  countingAttempt: attempts.at(-1)?.attemptNumber ?? null,
  reachedMinimum: false,
  hasPendingPlan: false,
  extraTimeSec: 0,
  newClosesAt: null,
  ...over,
});

export const grades = (over: Partial<AssessmentSummary> = {}, students?: StudentGrade[]): Grades => ({
  assessment: summary({
    title: 'Evaluación Unidad 2',
    status: 'published',
    phase: 'open',
    opensAt: '2099-01-14T12:00:00',
    closesAt: '2099-01-18T03:59:00',
    studentCount: 5,
    submittedCount: 4,
    hasAttempts: true,
    ...over,
  }),
  summary: { studentCount: 5, submittedCount: 4, reachedCount: 2, averageGrade: 14.17 },
  students: students ?? [
    student(1, 'Andrea Díaz', [attempt(1, 95, 19)], { reachedMinimum: true }),
    student(2, 'Luis Pérez', [attempt(1, 50, 10)], { hasPendingPlan: true }),
    student(3, 'Carla Rojas', [attempt(1, 53.33, 10.67)], { extraTimeSec: 600 }),
    student(4, 'José Silva', [attempt(1, 60, 12), attempt(2, 85, 17, { isLateSync: true })], { reachedMinimum: true }),
    student(5, 'Andrés Medina'),
  ],
});
