// Cards of student 3 that a Reto de dominio can ask, on top of seedTwoInstitutions (tests only).
import type { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';

type Raw = Awaited<ReturnType<typeof openNodeDb>>['raw'];
type Fields = { deck?: number; type?: string; status?: string; stability?: number; reviewedAt?: Date; options?: string[] };

const DAY_MS = 86_400_000;

/** The student studies both decks: deck 1 is assigned to section 7 and deck 2 was added. */
export function seedDecks(raw: Raw) {
  raw.exec(`PRAGMA foreign_keys = OFF; DELETE FROM card_state; DELETE FROM card;
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (7, 1, 1, 2, 'A', 'ABC234');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active');
    INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 7);
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 2);`);
}

/** Card `id` with options id*10+1 (the right one) to id*10+4, reviewed 20 days before `now` unless said otherwise. */
export function addCard(raw: Raw, id: number, now: Date, fields: Fields = {}) {
  const { deck = 1, type = 'basic', status = 'mastered', stability = 30, reviewedAt = new Date(now.getTime() - 20 * DAY_MS) } = fields;
  const { options = [`Respuesta ${id}`, `Otra ${id}-2`, `Otra ${id}-3`, `Otra ${id}-4`] } = fields;
  raw.prepare('INSERT INTO card (card_id, deck_id, type, front, back) VALUES (?, ?, ?, ?, ?)').run(id, deck, type, `Pregunta ${id}`, `Respuesta ${id}`);
  options.forEach((text, i) =>
    raw.prepare('INSERT INTO card_option (option_id, card_id, text, is_correct) VALUES (?, ?, ?, ?)').run(id * 10 + i + 1, id, text, i === 0 ? 1 : 0),
  );
  raw.prepare(`INSERT INTO card_state (student_id, card_id, status, stability, difficulty, format, last_review_at, due_at, avg_response_ms)
    VALUES (3, ?, ?, ?, 5, 'typing', ?, ?, 6000)`)
    .run(id, status, stability, reviewedAt.toISOString(), new Date(reviewedAt.getTime() + stability * DAY_MS).toISOString());
}

export const addCards = (raw: Raw, from: number, count: number, now: Date, fields?: Fields) => {
  for (let id = from; id < from + count; id += 1) addCard(raw, id, now, fields);
};
