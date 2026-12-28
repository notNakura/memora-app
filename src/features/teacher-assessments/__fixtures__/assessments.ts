import type { Assessment, AssessmentSummary, Question } from '../../../services/api/teacherAssessments';

export const summary = (over: Partial<AssessmentSummary> = {}): AssessmentSummary => ({
  assessmentId: 40,
  sectionId: 1,
  sectionName: 'Sección 1',
  isSectionArchived: false,
  subjectName: 'SI III',
  deckId: 1,
  deckName: 'Modelo ER',
  title: 'Evaluación Modelo ER',
  status: 'draft',
  phase: 'draft',
  questionCount: 2,
  minMastery: 80,
  totalTimeMin: null,
  timePerQuestionSec: null,
  opensAt: null,
  closesAt: null,
  updatesCards: true,
  createsPlan: true,
  allowsRetake: true,
  showGrade: false,
  studentCount: 32,
  submittedCount: 0,
  hasAttempts: false,
  ...over,
});

export const question = (questionId: number, prompt: string, over: Partial<Question> = {}): Question => ({
  questionId,
  cardId: questionId * 10,
  prompt,
  isPromptEdited: false,
  cardFront: prompt,
  options: [{ optionId: questionId, text: `Respuesta ${questionId}`, isCorrect: true }],
  isUsable: true,
  ...over,
});

export const assessment = (over: Partial<Assessment> = {}): Assessment => ({
  ...summary(),
  questions: [question(1, 'Uno'), question(2, 'Dos'), question(3, 'Tres')],
  ...over,
});

/** Data of teacher 2 over seedTwoInstitutions: section 1 has decks 1 (two questions) and 3 (one), section 2 has none. */
export const TEACHER_DATA = `
  PRAGMA foreign_keys = OFF;
  INSERT INTO academic_term (term_id, institution_id, name, starts_on, ends_on) VALUES (1, 1, '2026-II', '2026-09-14', '2027-01-29');
  INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code, is_archived)
    VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA', 0), (2, 1, 1, 2, 'Sección 2', 'BBBBBB', 0), (3, 1, 1, 2, 'Vieja', 'CCCCCC', 1),
           (4, 1, 1, 9, 'De otra persona', 'DDDDDD', 0), (5, 2, 1, 2, 'De otra institución', 'EEEEEE', 0);
  INSERT INTO deck (deck_id, author_id, subject_id, name, is_hidden) VALUES (3, 2, 1, 'Normalización', 0), (4, 2, 1, 'Oculto', 1);
  INSERT INTO card (card_id, deck_id, type, front, back, is_active)
    VALUES (11, 1, 'cloze', 'c ____', 'd', 1), (12, 1, 'ordering', 'e', 'f|g', 1), (13, 1, 'basic', 'h', 'i', 0), (31, 3, 'basic', 'j', 'k', 1);
  INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 1), (3, 1), (4, 1);
  PRAGMA foreign_keys = ON;`;
