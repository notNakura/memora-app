import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AuditEntry, AuditFilters, AuditTarget, ModeratedPage, ReportedCard, ReportedDeck } from '../../../services/api/admin';
import { agoText, AUDIT_GROUPS, auditDescription, auditDetail, whenText } from '../adminText';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { ModerationScreen } from '../ModerationScreen';

const mockCall = jest.fn();
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 1 }, withAccess: mockCall }) }));
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const NOW = new Date('2026-11-20T15:00:00'); // a Friday

/** What the server sends for a moment of this phone: UTC. */
const utc = (local: string) => new Date(local).toISOString();
const entry = (e: Partial<AuditEntry>): AuditEntry => ({
  auditId: '1',
  occurredAt: utc('2026-11-20T10:12:00'),
  userId: 1,
  actorName: 'Pedro Gómez',
  action: 'deck_hidden',
  tableName: 'deck',
  recordId: '5',
  oldValue: null,
  newValue: null,
  ...e,
});

const entries: AuditEntry[] = [
  entry({ auditId: '9', action: 'deck_hidden', newValue: { isHidden: true, name: 'Física I – fórmulas' } }),
  entry({
    auditId: '8',
    occurredAt: utc('2026-11-16T09:05:00'),
    action: 'roster_imported',
    newValue: { fileName: 'inscritos_SI3_2026-II.csv', created: 30 },
  }),
];

const report = (description: string | null, daysAgo: number, reportedAt: string) => ({ description, daysAgo, reportedAt });
const page = (cards: Partial<ModeratedPage['cards'][number]>[], nextAfter: number | null = null): ModeratedPage => ({
  deck: { deckId: 5, name: 'Física I – fórmulas' },
  cards: cards.map((c) => ({ cardId: 1, unit: null, type: 'basic', front: '', back: '', options: [], reports: [], isHidden: false, ...c })),
  nextAfter,
});

function makeService() {
  return {
    moderatedDeck: jest.fn(async (_deckId: number, _after: number | null) => page([{ cardId: 70, front: 'F = ?', back: 'm·a' }])),
    reported: jest.fn(async (): Promise<{ decks: ReportedDeck[]; cards: ReportedCard[] }> => ({
      decks: [
        {
          deckId: 5,
          name: 'Física I – fórmulas',
          visibility: 'institution' as const,
          authorName: 'Carla Rojas',
          cardCount: 40,
          studentCount: 12,
          reportCount: 3,
          isHidden: false,
        },
      ],
      cards: [
        {
          cardId: 70,
          deckId: 5,
          deckName: 'Física I – fórmulas',
          type: 'basic',
          front: 'F = ?',
          back: 'm·a',
          reportCount: 2,
          reports: [report('Se burla de un compañero', 0, '2026-11-20'), report(null, 3, '2026-11-17')],
          isHidden: false,
        },
      ],
    })),
    deckAction: jest.fn(async (deckId: number) => ({ deck: { deckId, isHidden: true } })),
    cardAction: jest.fn(async (cardId: number) => ({ card: { cardId, isHidden: true } })),
    audit: jest.fn(async (_filters?: AuditFilters) => ({ entries, nextBefore: '8' as string | null })),
  };
}

async function renderScreen(service = makeService()) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ModerationScreen institutionName="UNERG" service={service} now={() => NOW} />
    </SafeAreaProvider>,
  );
  await screen.findByRole('header', { name: 'Física I – fórmulas' });
  await screen.findByText('ocultó el mazo Física I – fórmulas');
  return service;
}

it('shows the image of a reported card only when asked, and nothing without it', async () => {
  mockCall.mockResolvedValue({ bytes: new Uint8Array([1]), type: 'image/png' });
  const card = { deckId: 5, deckName: 'Célula', reportCount: 1, isHidden: false };
  const zones = [{ x: 0, y: 0, width: 0.5, height: 0.5, text: 'Núcleo' }];
  const service = makeService();
  service.reported.mockResolvedValue({
    decks: (await makeService().reported()).decks,
    cards: [
      { ...card, cardId: 71, front: 'Partes', imageId: 'img', zones },
      { ...card, cardId: 72, front: 'Sin imagen', imageId: null, zones: [] },
    ],
  } as never);
  await renderScreen(service);
  expect(screen.getAllByRole('button', { name: /^Ver la imagen/ })).toHaveLength(1);
  expect(mockCall).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Ver la imagen de Partes' }));
  expect(await screen.findByRole('image', { name: 'Imagen con 1 zona destapada' })).toBeTruthy();
  expect(screen.getByLabelText('Zona 1: Núcleo')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Ocultar la imagen de Partes' }));
  expect(screen.queryByRole('image', { name: 'Imagen con 1 zona destapada' })).toBeNull();
});

describe('ModerationScreen (pantalla 37, CU-29, CU-32, RF-49, RF-54)', () => {
  it('shows the texts of design 37', async () => {
    await renderScreen();
    expect(screen.getByText('Administrador · UNERG')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Moderación' })).toBeTruthy();
    expect(screen.getByText('Reportado 3 veces · contenido inapropiado')).toBeTruthy();
    expect(screen.getByText('Público para toda la institución · 40 tarjetas · 12 estudiantes lo usan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mantener mazo: Física I – fórmulas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ocultar mazo: Física I – fórmulas' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Bitácora' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mostrar: Todas las acciones' })).toBeTruthy();
    expect(screen.getAllByText('Pedro Gómez')).toHaveLength(2);
    expect(screen.getByText('Hoy, 10:12 a. m.')).toBeTruthy();
    expect(screen.getByText('importó 30 usuarios')).toBeTruthy();
    expect(screen.getByText('inscritos_SI3_2026-II.csv · lunes, 9:05 a. m.')).toBeTruthy();
  });

  it('hides a deck, keeps a deck and hides a reported card', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Ocultar mazo: Física I – fórmulas' }));
    await waitFor(() => expect(service.deckAction).toHaveBeenCalledWith(5, 'hide'));
    await fireEvent.press(screen.getByRole('button', { name: 'Mantener mazo: Física I – fórmulas' }));
    await waitFor(() => expect(service.deckAction).toHaveBeenCalledWith(5, 'keep'));
    await fireEvent.press(screen.getByRole('button', { name: 'Ocultar tarjeta: F = ?' }));
    await waitFor(() => expect(service.cardAction).toHaveBeenCalledWith(70, 'hide'));
    expect(await screen.findByLabelText('Ocultaste la tarjeta.')).toBeTruthy();
  });

  it('shows under its deck each reported card with its answer, and the comment and the day of each report', async () => {
    const service = makeService();
    const { decks, cards } = await makeService().reported();
    const other = { ...decks[0], deckId: 6, name: 'Química', reportCount: 1 };
    const steps = { ...cards[0], cardId: 71, front: 'Ordena', back: 'uno|dos', type: 'ordering' as const, reports: [report('Copia', 1, '2026-11-19')] };
    service.reported.mockResolvedValue({ decks: [other, ...decks], cards: [...cards, { ...steps, deckId: 6, deckName: 'Química' }] });
    await renderScreen(service);
    const inOrder = screen.getAllByText(/^(Química|Física I – fórmulas|F = \?|Ordena)$/).map((t) => t.props.children);
    expect(inOrder).toEqual(['Química', 'Ordena', 'Física I – fórmulas', 'F = ?']);
    for (const text of [
      'Tarjeta reportada 2 veces · contenido inapropiado',
      'Reverso: m·a',
      'Reverso: uno, dos',
      'Reporte del 20 nov · hoy',
      '«Se burla de un compañero»',
      'Reporte del 17 nov · hace 3 días',
      'Sin comentario.',
    ]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
  });

  it('keeps a reported card', async () => {
    const service = await renderScreen();
    service.reported.mockResolvedValue({ decks: [], cards: [] });
    await fireEvent.press(screen.getByRole('button', { name: 'Mantener tarjeta: F = ?' }));
    await waitFor(() => expect(service.cardAction).toHaveBeenCalledWith(70, 'keep'));
    expect(await screen.findByLabelText('Mantuviste la tarjeta.')).toBeTruthy();
    expect(screen.getByText('No hay mazos ni tarjetas reportados.')).toBeTruthy();
  });

  it('opens the deck to read it whole, with the answers and what was reported, and nothing to change it', async () => {
    const service = makeService();
    service.moderatedDeck.mockImplementation(async (_deckId, after) =>
      after === null
        ? page([{ cardId: 70, front: 'F = ?', back: 'm·a', reports: [report('Se burla de un compañero', 0, '2026-11-20')] }], 70)
        : page([
            { cardId: 71, front: 'Unidad de la fuerza', back: 'Newton', options: [{ optionId: 1, text: 'Newton', isCorrect: true }] },
            { cardId: 72, front: 'Oculta', back: 'x', isHidden: true },
          ]),
    );
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir el mazo: Física I – fórmulas' }));
    const sheet = within(await screen.findByLabelText('Mazo Física I – fórmulas'));
    expect(await sheet.findByText('Tarjeta 2 de 3 · Sin unidad')).toBeTruthy();
    expect(service.moderatedDeck.mock.calls).toEqual([[5, null], [5, 70]]);
    for (const text of ['m·a', '«Se burla de un compañero»', 'Newton (correcta)', 'Oculta por moderación: los estudiantes no la ven.']) {
      expect(sheet.getByText(text)).toBeTruthy();
    }
    expect(sheet.getByText(/^Autor: Carla Rojas\./)).toBeTruthy();
    expect(sheet.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Cerrar']);
    await fireEvent.press(sheet.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByLabelText('Mazo Física I – fórmulas')).toBeNull();
  });

  it('shows a long deck little by little, and tries again when it could not be read', async () => {
    const service = makeService();
    service.moderatedDeck
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE))
      .mockResolvedValue(page(Array.from({ length: 31 }, (_, i) => ({ cardId: i + 1, front: `Tarjeta n.º ${i + 1}` }))));
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir el mazo: Física I – fórmulas' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Ves 30 de 31 tarjetas.')).toBeTruthy();
    expect(screen.queryByText('Tarjeta n.º 31')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver más tarjetas' }));
    expect(screen.getByText('Tarjeta n.º 31')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver más tarjetas' })).toBeNull();
  });

  it('a hidden card keeps its deck in the list, to read it and restore the card', async () => {
    const service = makeService();
    const [card] = (await makeService().reported()).cards;
    service.reported.mockResolvedValue({ decks: [], cards: [{ ...card, isHidden: true }] });
    await renderScreen(service);
    expect(screen.getByText('Con 1 tarjeta oculta por moderación')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir el mazo: Física I – fórmulas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Restaurar mazo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Mantener|Ocultar)/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Restaurar tarjeta: F = ?' }));
    await waitFor(() => expect(service.cardAction).toHaveBeenCalledWith(70, 'restore'));
  });

  it('with a server from before offers only what it can do', async () => {
    const service = makeService();
    const { decks } = await makeService().reported();
    service.reported.mockResolvedValue({
      decks,
      cards: [{ cardId: 70, deckId: 5, deckName: 'Física I – fórmulas', front: 'F = ?', reportCount: 1, isHidden: false }],
    });
    await renderScreen(service);
    expect(screen.getByRole('button', { name: 'Ocultar tarjeta: F = ?' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Abrir el mazo|Mantener tarjeta)/ })).toBeNull();
    expect(screen.queryByText(/^Reverso/)).toBeNull();
  });

  it('without connection does not say that nothing was reported, and tries again', async () => {
    const service = makeService();
    const offline = new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
    service.reported.mockRejectedValueOnce(offline);
    service.audit.mockRejectedValueOnce(offline);
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ModerationScreen institutionName="UNERG" service={service} now={() => NOW} />
      </SafeAreaProvider>,
    );
    expect(await screen.findByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toBeTruthy();
    expect(screen.queryByText(/^No hay/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('header', { name: 'Física I – fórmulas' })).toBeTruthy();
    expect(await screen.findByText('importó 30 usuarios')).toBeTruthy();
  });

  const choose = async (field: RegExp, option: string) => {
    await fireEvent.press(screen.getByRole('button', { name: field }));
    await fireEvent.press(screen.getByRole('radio', { name: option }));
  };

  it('filters the log by group and by action, says which filter is active, and takes it off', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(service.audit).toHaveBeenLastCalledWith({ action: undefined, before: '8', limit: 30 }));
    expect(screen.queryByText(/^Filtro activo/)).toBeNull();

    await choose(/^Mostrar/, 'Mazos y tarjetas');
    expect(screen.getByText('Filtro activo: Mazos y tarjetas')).toBeTruthy();
    await choose(/^Acción/, 'Mazos ocultados');
    expect(screen.getByText('Filtro activo: Mazos y tarjetas · Mazos ocultados')).toBeTruthy();
    await waitFor(() => expect(service.audit).toHaveBeenLastCalledWith({ action: 'deck_hidden', before: undefined, limit: 30 }));

    await fireEvent.press(screen.getByRole('link', { name: 'Quitar el filtro' }));
    expect(screen.queryByText(/^Filtro activo/)).toBeNull();
    await waitFor(() => expect(service.audit).toHaveBeenLastCalledWith({ action: undefined, before: undefined, limit: 30 }));
  });

  it('a group shows the newest of all its actions, page by page, without skipping or repeating any', async () => {
    // As the server: one action, newest first, before the cursor.
    const all = Array.from({ length: 75 }, (_, i) =>
      entry({ auditId: String(i + 1), action: i % 3 ? 'area_created' : 'area_renamed', newValue: { name: `Área ${i + 1}` }, oldValue: { name: 'Otra' } }),
    ).reverse();
    const service = makeService();
    service.audit.mockImplementation(async ({ action, before, limit = 30 } = {}) => {
      const rows = all.filter((e) => (!action || e.action === action) && (!before || Number(e.auditId) < Number(before)));
      return { entries: rows.slice(0, limit), nextBefore: rows.length > limit ? rows[limit - 1].auditId : null };
    });
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ModerationScreen institutionName="UNERG" service={service} now={() => NOW} />
      </SafeAreaProvider>,
    );
    await screen.findByRole('button', { name: 'Ver más' });
    await choose(/^Mostrar/, 'Institución y áreas');
    const numbers = () => screen.getAllByText(/^(creó el área|cambió el nombre)/).map((t) => Number(/(\d+)$/.exec(String(t.props.children))?.[1]));
    const newest = (n: number) => Array.from({ length: n }, (_, i) => 75 - i);
    await screen.findByRole('button', { name: 'Ver más' });
    expect(numbers()).toEqual(newest(30));
    await fireEvent.press(screen.getByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(numbers()).toEqual(newest(60)));
    await fireEvent.press(screen.getByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(numbers()).toEqual(newest(75)));
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
  });
});

describe('admin texts', () => {
  it('dates of the log like design 37', () => {
    expect(whenText(utc('2026-11-20T10:12:00'), NOW)).toBe('hoy, 10:12\u00a0a.\u00a0m.');
    expect(whenText(utc('2026-11-19T18:40:00'), NOW)).toBe('ayer, 6:40\u00a0p.\u00a0m.');
    expect(whenText(utc('2026-11-02T16:15:00'), NOW)).toBe('2 nov, 4:15\u00a0p.\u00a0m.');
  });

  it('describes approvals with the name kept in the log', () => {
    expect(auditDescription(entry({ action: 'membership_approved', newValue: { name: 'José Ramírez' } }))).toBe(
      'aprobó la solicitud de José Ramírez',
    );
    expect(auditDescription(entry({ action: 'attempt_voided', oldValue: { assessmentId: 40, studentId: 3, attemptNumber: 1 } }))).toBe(
      'anuló un intento de evaluación sin terminar',
    );
    expect(auditDescription(entry({ action: 'password_reset_requested', newValue: { name: 'José Ramírez' } }))).toBe(
      'envió a José Ramírez un código para restablecer la contraseña',
    );
  });

  it('says which student was removed from a section; older entries did not keep the name', () => {
    const removed = { status: 'removed', name: 'Carla Rojas' };
    expect(auditDescription(entry({ action: 'student_removed', newValue: removed }))).toBe('retiró a Carla Rojas de una sección');
    expect(auditDescription(entry({ action: 'student_removed', newValue: { status: 'removed' } }))).toBe('retiró a un estudiante de una sección');
  });

  it('says which section, person, area or assessment it was about when the server sends it', () => {
    const none: AuditTarget = { person: null, section: null, area: null, subject: null, unit: null, deck: null, assessment: null };
    const section = { subjectCode: 'SI3', name: 'Sección 1' };
    const person = 'Daniela Suárez';
    const cases: [string, Partial<AuditTarget>, string, unknown?, unknown?][] = [
      ['section_code_renewed', { section }, 'generó un código nuevo de la sección SI3 · Sección 1'],
      ['section_join_updated', { section }, 'cambió el ingreso a la sección SI3 · Sección 1'],
      ['enrollment_approved', { section, person }, 'aprobó el ingreso de Daniela Suárez a la sección SI3 · Sección 1'],
      ['enrollment_left', { section, person }, 'salió de la sección SI3 · Sección 1'],
      ['student_removed', { section, person }, 'retiró a Daniela Suárez de la sección SI3 · Sección 1'],
      ['roster_imported', { section }, 'importó 3 usuarios en la sección SI3 · Sección 1', { created: 3 }],
      ['unit_unlocked', { person, unit: 'Fundamentos', subject: 'Redes' }, 'desbloqueó la unidad Fundamentos de la materia Redes a Daniela Suárez'],
      ['exception_granted', { person, section, assessment: 'Parcial 1' }, 'dio tiempo extra a Daniela Suárez en la evaluación Parcial 1 de la sección SI3 · Sección 1'],
      ['attempt_voided', { person, section, assessment: 'Parcial 1' }, 'anuló un intento sin terminar de Daniela Suárez en la evaluación Parcial 1 de la sección SI3 · Sección 1'],
      ['assessment_updated', { section, assessment: 'Parcial 1' }, 'editó la evaluación Parcial 1 de la sección SI3 · Sección 1'],
      ['deck_assigned', { section, deck: 'Repaso' }, 'asignó el mazo Repaso a la sección SI3 · Sección 1', { name: 'Repaso' }],
      ['deck_unassigned', { section, deck: 'Repaso' }, 'quitó el mazo Repaso de la sección SI3 · Sección 1'],
      ['deck_unassigned', { section }, 'quitó un mazo asignado a la sección SI3 · Sección 1'], // now it is private
      ['card_hidden', { deck: 'Repaso' }, 'ocultó una tarjeta reportada del mazo Repaso'],
      ['card_report_dismissed', { deck: 'Repaso' }, 'mantuvo una tarjeta reportada del mazo Repaso'],
      ['teacher_approved', { person }, 'confirmó a Daniela Suárez como profesor'],
      ['subject_created', { area: 'Medicina', subject: 'Redes' }, 'creó la materia Redes del área Medicina', { name: 'Redes' }],
      ['unit_created', { subject: 'Redes', unit: 'Uno' }, 'creó la unidad Uno de la materia Redes', { name: 'Uno' }],
      ['admin_removed', { area: 'Medicina', person }, 'quitó el rol de administrador del área Medicina a Ana', { name: 'Ana' }, { role: 'area_admin' }],
      ['admin_removed', { person }, 'quitó el rol de administrador de la institución a Ana', { name: 'Ana' }, { role: 'institution_admin' }],
    ];
    for (const [action, target, text, newValue = null, oldValue = null] of cases) {
      expect(auditDescription(entry({ action, target: { ...none, ...target }, newValue, oldValue }))).toBe(text);
      // What no longer exists: a general text, never a hole.
      expect(auditDescription(entry({ action, target: none, newValue, oldValue }))).not.toMatch(/undefined|null| {2}| $/);
    }
  });

  it('reads the time as UTC, with the zone or without it', () => {
    const sent = utc('2026-11-20T10:12:00');
    expect(whenText(sent.replace('.000Z', ''), NOW)).toBe('hoy, 10:12\u00a0a.\u00a0m.');
    expect(whenText(sent, NOW)).toBe('hoy, 10:12\u00a0a.\u00a0m.');
    expect(agoText(sent.replace('.000Z', ''), new Date('2026-11-20T11:12:00'))).toBe('hace 1 hora');
  });

  // The actions memora-api writes with an institution: a new one needs its text and its filter.
  const ACTIONS = `
    admin_assigned admin_removed area_created area_deleted area_renamed assessment_closed assessment_published
    assessment_questions_changed assessment_reopened assessment_updated attempt_voided card_deleted card_hidden card_report_dismissed
    card_restored deck_assigned deck_assignment_updated deck_deleted deck_endorsed deck_endorsement_rejected deck_hidden
    deck_kept deck_restored deck_unassigned deck_visibility_changed email_corrected enrollment_approved enrollment_left
    enrollment_rejected exception_granted join_code_regenerated join_settings_changed membership_approved
    membership_reinstated membership_rejected membership_removed password_reset_requested role_changed roster_imported
    section_archived section_code_regenerated section_code_renewed section_created section_join_updated section_restored
    section_updated student_removed subject_created subject_deleted subject_updated teacher_approved teacher_rejected
    term_closed term_created term_deleted term_reopened term_updated unit_created unit_deleted unit_unlocked unit_updated`
    .trim()
    .split(/\s+/);

  it('names every action of the server in Spanish, and all of them can be filtered', () => {
    for (const action of ACTIONS) {
      const text = auditDescription(entry({ action, tableName: 'assessment_exception', newValue: { name: 'X', title: 'X' }, oldValue: { name: 'X' } }));
      expect([action, text]).not.toEqual([action, 'hizo un cambio']);
      expect(text).not.toMatch(/_|undefined|null/);
    }
    const filters = AUDIT_GROUPS.flatMap((g) => g.actions.map((a) => a.value));
    expect([...filters].sort()).toEqual([...ACTIONS].sort());
    // An action the app does not know yet does not show the name of its table.
    expect(auditDescription(entry({ action: 'nueva', tableName: 'unit_unlock' }))).toBe('hizo un cambio');
  });

  it('says that the extra time and the unlocked unit have a reason, not which one', () => {
    const extra = entry({ action: 'exception_granted', newValue: { extraTimeSec: 600, newClosesAt: null, reason: 'Reposo médico' } });
    expect(auditDescription(extra)).toBe('dio tiempo extra a un estudiante');
    expect(auditDetail(extra, NOW)).toBe('Motivo registrado · hoy, 10:12\u00a0a.\u00a0m.');
    expect(auditDetail(entry({ action: 'unit_unlocked', newValue: { unitId: 1 } }), NOW)).toContain('Motivo registrado');
  });
});
