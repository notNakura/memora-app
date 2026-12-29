/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { readArchivedTerm } from '../localSections';
import { titleSize } from '../parts';

jest.mock('expo-crypto', () => ({}));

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

it('makes a title smaller only when its longest word does not fit', () => {
  expect(titleSize('Sistemas de Información III', 290, 1)).toBe(28);
  expect(titleSize('Sistemas de Información III', 260, 2)).toBeLessThan(21);
});
