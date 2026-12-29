// Personal decks: without a subject, they belong to no institution and only their author has them.
import type { DeckRole } from './deckList';

export const PERSONAL_TEXTS = {
  /** In the place of the subject. */
  name: 'Mazo propio',
  option: 'Sin materia (mazo propio)',
  withoutSection: 'Es un mazo propio, sin materia. Los de una materia los podrás hacer cuando estés en una sección.',
  editing: 'Es un mazo propio. Al corregirlo conservas tu progreso.',
};

const ONLY_YOU = 'Solo tú lo ves: no se publica ni se asigna.';

/** To a student it also says what their teacher does know. */
export const personalVisibility = (role: DeckRole) =>
  role === 'student' ? `${ONLY_YOU} Tu profesor no ve este mazo; sí ve cuánto repasas en total.` : ONLY_YOU;
