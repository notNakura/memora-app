// Assessments of student 3 on top of seedTwoInstitutions (tests only).
import type { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';

type Raw = Awaited<ReturnType<typeof openNodeDb>>['raw'];
type Fields = {
  title?: string;
  section?: number;
  deck?: number;
  type?: 'teacher' | 'diagnostic';
  status?: 'draft' | 'published' | 'closed';
  opensAt?: string | null;
  closesAt?: string | null;
  totalMin?: number | null;
  questionSec?: number | null;
};

const text = (value: string | null) => (value === null ? 'NULL' : `'${value}'`);

/** Section 7 (institution 1) with the student enrolled, and cards 10, 11 (inactive) and 12 of deck 1 with four options. */
export function seedSection(raw: Raw) {
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (7, 1, 1, 2, 'A', 'ABC234'), (8, 2, 2, 2, 'B', 'ABC235');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active'), (8, 3, 'active');
    INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 7);
    UPDATE card SET front = 'Pregunta 10' WHERE card_id = 10;
    INSERT INTO card (card_id, deck_id, front, back, is_active) VALUES (11, 1, 'Pregunta 11', 'b', 0), (12, 1, 'Pregunta 12', 'b', 1);`);
  for (const card of [10, 11, 12]) {
    for (const n of [1, 2, 3, 4]) {
      raw.exec(`INSERT INTO card_option (option_id, card_id, text, is_correct) VALUES (${card * 10 + n}, ${card}, 'Opción ${card}-${n}', ${n === 1 ? 1 : 0})`);
    }
  }
}

/** An assessment with one question per card (question_id = assessment * 100 + position). */
export function addAssessment(raw: Raw, id: number, fields: Fields = {}, cards = [10, 11, 12]) {
  const { title = `Evaluación ${id}`, section = 7, deck = 1, type = 'teacher', status = 'published' } = fields;
  const { opensAt = '2026-12-01T12:00:00', closesAt = '2026-12-23T22:00:00', totalMin = 20, questionSec = null } = fields;
  raw.exec(`INSERT INTO assessment (assessment_id, deck_id, section_id, type, status, title, opens_at, closes_at, total_time_min, time_per_question_sec)
    VALUES (${id}, ${deck}, ${section}, '${type}', '${status}', '${title}', ${text(opensAt)}, ${text(closesAt)}, ${totalMin}, ${questionSec})`);
  cards.forEach((card, i) =>
    raw.exec(`INSERT INTO question (question_id, assessment_id, card_id, position) VALUES (${id * 100 + i + 1}, ${id}, ${card}, ${i + 1})`),
  );
}
