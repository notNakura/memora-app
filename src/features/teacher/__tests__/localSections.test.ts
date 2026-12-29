/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { lockedUnits, readArchivedTerm, readUnitsWithCards } from '../localSections';
import { titleSize } from '../parts';

jest.mock('expo-crypto', () => ({}));

const unit = (number: number, mastery: number | null, unlocked = false) => ({ unitId: number, number, name: `U${number}`, mastery, unlocked });
const numbers = (units: { number: number }[]) => units.map((u) => u.number);

it('finds the latest term with archived sections of the teacher in that institution', async () => {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO academic_term (term_id, institution_id, name, starts_on, ends_on, status) VALUES
      (1, 1, '2026-I', '2026-01-10', '2026-05-10', 'closed'), (2, 1, '2026-II', '2026-09-10', '2026-12-10', 'closed'), (3, 2, '2027-I', '2027-01-10', '2027-05-10', 'open');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code, is_archived) VALUES
      (1, 1, 1, 3, 'A', 'AAAAA2', 1), (2, 1, 2, 3, 'A', 'AAAAA3', 1), (3, 2, 3, 3, 'A', 'AAAAA4', 0), (4, 2, 3, 9, 'B', 'AAAAA5', 1)`);
  expect(await readArchivedTerm(db, 3, 1)).toEqual({ name: '2026-II', isClosed: true });
  expect(await readArchivedTerm(db, 3, 2)).toBeNull();
});

it('reads which units have cards in the decks of the section', async () => {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO card (card_id, deck_id, unit_id, front, back, is_active) VALUES (30, 1, 5, 'a', 'b', 1), (31, 1, 6, 'a', 'b', 0), (32, 2, 7, 'a', 'b', 1);
    INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 4);
    INSERT INTO deck_endorsement (deck_id, section_id, teacher_id, status) VALUES (2, 4, 3, 'pending')`);
  expect([...(await readUnitsWithCards(db, 4))]).toEqual([5]);
});

it('locks the units whose previous one with cards is not mastered', () => {
  const all = new Set([1, 2, 3, 4]);
  expect(numbers(lockedUnits([unit(1, 80), unit(2, 79), unit(3, null), unit(4, null)], all))).toEqual([3, 4]);
  expect(numbers(lockedUnits([unit(1, null), unit(2, null, true)], all))).toEqual([]);
  // The second has no cards: the third follows the first.
  expect(numbers(lockedUnits([unit(1, 90), unit(2, null), unit(3, null)], new Set([1, 3])))).toEqual([]);
  // Nothing downloaded yet.
  expect(numbers(lockedUnits([unit(1, null), unit(2, null)], new Set()))).toEqual([2]);
});

it('makes a title smaller only when its longest word does not fit', () => {
  expect(titleSize('Sistemas de Información III', 290, 1)).toBe(28);
  expect(titleSize('Sistemas de Información III', 260, 2)).toBeLessThan(21);
});
