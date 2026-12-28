// Decks with a diagnostic for student 3, on top of seedTwoInstitutions (tests only).
import type { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';

type Raw = Awaited<ReturnType<typeof openNodeDb>>['raw'];

/** Adds the deck with new cards `deck * 100 + 1…` ("Pregunta 101"); the option `card * 10 + 1` is the right one ("Bien 101"). */
export function addDeck(raw: Raw, deck: number, name: string, cards = 6) {
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT OR REPLACE INTO deck (deck_id, author_id, subject_id, name) VALUES (${deck}, 2, 1, '${name}');
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, ${deck});`);
  for (let card = deck * 100 + 1; card <= deck * 100 + cards; card++) addCard(raw, deck, card, true);
}

export function addCard(raw: Raw, deck: number, card: number, isActive: boolean) {
  raw.exec(`INSERT INTO card (card_id, deck_id, front, back, is_active) VALUES (${card}, ${deck}, 'Pregunta ${card}', 'Bien ${card}', ${isActive ? 1 : 0})`);
  for (const n of [1, 2, 3, 4]) {
    raw.exec(`INSERT INTO card_option (option_id, card_id, text, is_correct) VALUES (${card * 10 + n}, ${card}, '${n === 1 ? 'Bien' : `Mal ${n}`} ${card}', ${n === 1 ? 1 : 0})`);
  }
}

/** As the server sends it: without a section, dates or times. Question ids are `id * 100 + position`. */
export function addDiagnostic(raw: Raw, id: number, deck: number, cards: number[], status: 'draft' | 'published' | 'closed' = 'published') {
  raw.exec(`INSERT INTO assessment (assessment_id, deck_id, type, status, title, creates_plan, allows_retake)
    VALUES (${id}, ${deck}, 'diagnostic', '${status}', 'Evaluación diagnóstica', 0, 0)`);
  cards.forEach((card, i) =>
    raw.exec(`INSERT INTO question (question_id, assessment_id, card_id, position, review_card_id) VALUES (${id * 100 + i + 1}, ${id}, ${card}, ${i + 1}, ${card})`),
  );
}
