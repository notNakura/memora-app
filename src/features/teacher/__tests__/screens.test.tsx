import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { ApiError } from '../../../services/api/client';
import type { ArchivedTerm } from '../localSections';
import { UnitsScreen } from '../UnitAverages';
import { InviteScreen } from '../InviteScreen';
import { RequestsScreen } from '../RequestsScreen';
import { SectionScreen } from '../SectionScreen';
import { StudentScreen } from '../StudentScreen';
import { TeacherDashboardScreen } from '../TeacherDashboardScreen';
import { fakeClient, header, performance, renderWithSafeArea, students, summary, withSafeArea } from '../__fixtures__/teacherFixtures';

const mockPickCsv = jest.fn();
jest.mock('../../../services/csvFile', () => ({ ...jest.requireActual('../../../services/csvFile'), pickCsv: () => mockPickCsv() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

describe('Panel docente (24)', () => {
  const renderDashboard = async (client = fakeClient(), archived: ArchivedTerm | null = null) => {
    const handlers = { onArchived: jest.fn(), readArchived: jest.fn(async () => archived), onOpenSection: jest.fn(), onNewAssessment: jest.fn(), onReviewDecks: jest.fn(), onReports: jest.fn() };
    await renderWithSafeArea(<TeacherDashboardScreen client={client} teacherName="María Hernández" institutionName="UNERG" {...handlers} />);
    return { client, ...handlers };
  };

  it('shows the subject, the teacher, unit mastery averages and the decks waiting for endorsement', async () => {
    const { onReviewDecks, onNewAssessment, onOpenSection, onReports } = await renderDashboard();
    expect(await screen.findByText('Sistemas de Información III')).toBeTruthy();
    expect(screen.getByText('Prof. María Hernández · UNERG')).toBeTruthy();
    expect(screen.getByText('Unidad 1 · Fundamentos')).toBeTruthy();
    expect(screen.getByText('84 %')).toBeTruthy();
    expect(screen.getByText('61 %')).toBeTruthy();
    expect(screen.getByLabelText('Unidad 3 · Normalización: sin datos todavía')).toBeTruthy();
    expect(screen.getByText('3 mazos de estudiantes')).toBeTruthy();
    expect(screen.getByText('Esperan tu aval')).toBeTruthy();
    await fireEvent.press(screen.getByText('REVISAR'));
    expect(onReviewDecks).toHaveBeenCalledWith(1);
    await fireEvent.press(screen.getByText('NUEVA EVALUACIÓN'));
    expect(onNewAssessment).toHaveBeenCalledWith(1);
    await fireEvent.press(screen.getByText('VER SECCIÓN'));
    expect(onOpenSection).toHaveBeenCalledWith(1);
    await fireEvent.press(screen.getByText('REPORTES Y TARJETAS PROBLEMÁTICAS'));
    expect(onReports).toHaveBeenCalledTimes(1);
  });

  it('switches between the teacher’s sections with tabs', async () => {
    const client = fakeClient({
      sections: jest.fn(async () => [summary(), summary({ sectionId: 2, sectionName: 'Sección 2', units: [] })]),
    });
    const { onOpenSection } = await renderDashboard(client);
    await fireEvent.press(await screen.findByText('Sección 2'));
    await fireEvent.press(screen.getByText('VER SECCIÓN'));
    expect(onOpenSection).toHaveBeenCalledWith(2);
  });

  it('shows the empty state when the teacher has no section yet', async () => {
    await renderDashboard(fakeClient({ sections: jest.fn(async () => []) }));
    expect(await screen.findByText('Aún no tienes secciones')).toBeTruthy();
    expect(screen.getByText('Cuando tu institución te asigne una sección, aparecerá aquí.')).toBeTruthy();
  });

  it('says that the term closed and where its sections are, instead of treating them as new', async () => {
    const { onArchived } = await renderDashboard(fakeClient({ sections: jest.fn(async () => []) }), { name: '2027-I', isClosed: true });
    expect(await screen.findByText('El lapso 2027-I cerró')).toBeTruthy();
    expect(screen.queryByText('Aún no tienes secciones')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver secciones archivadas' }));
    expect(onArchived).toHaveBeenCalledTimes(1);
  });

  it('opens the average per unit of one section', async () => {
    const other = summary({ sectionId: 2, sectionName: 'Sección 2', units: [{ unitId: 8, number: 1, name: 'Redes', mastery: 33 }] });
    await renderWithSafeArea(<UnitsScreen client={fakeClient({ sections: jest.fn(async () => [summary(), other]) })} sectionId={2} onBack={jest.fn()} />);
    expect(await screen.findByLabelText('Unidad 1 · Redes: 33 %')).toBeTruthy();
    expect(screen.getByText('Sistemas de Información III · Sección 2')).toBeTruthy();
    expect(screen.queryByText('Unidad 1 · Fundamentos')).toBeNull();
  });

  it('shows the server error and retries', async () => {
    const sections = jest
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'No pudimos conectar con Memora.'))
      .mockResolvedValueOnce([summary()]);
    await renderDashboard(fakeClient({ sections }));
    expect(await screen.findByText('No pudimos conectar con Memora.')).toBeTruthy();
    await fireEvent.press(screen.getByText('REINTENTAR'));
    expect(await screen.findByText('Sistemas de Información III')).toBeTruthy();
  });
});

describe('Mi sección (25)', () => {
  const renderSection = async (client = fakeClient()) => {
    const handlers = { onBack: jest.fn(), onInvite: jest.fn(), onRequests: jest.fn(), onStudent: jest.fn(), onUnits: jest.fn() };
    await renderWithSafeArea(<SectionScreen client={client} sectionId={1} {...handlers} />);
    return handlers;
  };

  it('shows the new code when the person is back from Invitar', async () => {
    const section = jest.fn(async () => ({ section: header, students: [] }));
    const at = (visits: number) => (
      <SectionScreen client={fakeClient({ section })} sectionId={1} visits={visits} onBack={jest.fn()} onInvite={jest.fn()} onRequests={jest.fn()} onStudent={jest.fn()} onUnits={jest.fn()} />
    );
    const view = await renderWithSafeArea(at(0));
    expect(await screen.findByText('SK3A26')).toBeTruthy();
    section.mockResolvedValue({ section: { ...header, joinCode: 'NW7K2P', pendingCount: 0 }, students: [] });
    await view.rerender(withSafeArea(at(1)));
    expect(await screen.findByText('NW7K2P')).toBeTruthy();
    expect(screen.queryByText('SK3A26')).toBeNull();
    expect(screen.queryByText(/por confirmar/)).toBeNull();
  });

  it('shows the code, the pending requests and the students who need attention first', async () => {
    const { onInvite, onRequests, onStudent } = await renderSection();
    expect(await screen.findByText('SI3 · Sección 1')).toBeTruthy();
    expect(screen.getByText('Lapso 2026-II · 32 inscritos')).toBeTruthy();
    expect(screen.getByText('SK3A26')).toBeTruthy();
    expect(screen.getByText('12 solicitudes por confirmar')).toBeTruthy();
    expect(screen.getByText('Requieren atención (2)')).toBeTruthy();
    expect(screen.getByText('Todos (3)')).toBeTruthy();
    expect(screen.getByText('Debajo del mínimo · 4 días sin repasar')).toBeTruthy();
    expect(screen.getByText('Plan de refuerzo sin completar')).toBeTruthy();
    expect(screen.queryByText('Zoe Alba')).toBeNull();
    await fireEvent.press(screen.getByText('INVITAR'));
    expect(onInvite).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Revisar las solicitudes por confirmar'));
    expect(onRequests).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText(/Carla Rojas/));
    expect(onStudent).toHaveBeenCalledWith(4);
  });

  it('marks a code that expired', async () => {
    await renderSection(fakeClient({ section: jest.fn(async () => ({ section: { ...header, codeExpired: true }, students })) }));
    expect(await screen.findByText('Vencido')).toBeTruthy();
    expect(screen.getByLabelText('Código S K 3 A 2 6. Vencido')).toBeTruthy();
  });

  it('lists everybody in Todos, with a dash for a student without data', async () => {
    await renderSection();
    await fireEvent.press(await screen.findByText('Todos (3)'));
    expect(screen.getByText('Zoe Alba')).toBeTruthy();
    expect(screen.getByText('Al día')).toBeTruthy();
    expect(screen.getByLabelText('Zoe Alba, dominio sin datos todavía, al día')).toBeTruthy();
  });

  it('shows an empty state when nobody is enrolled yet', async () => {
    await renderSection(fakeClient({ section: jest.fn(async () => ({ section: { ...header, activeCount: 0, pendingCount: 0 }, students: [] })) }));
    expect(await screen.findByText('Aún no hay estudiantes inscritos')).toBeTruthy();
  });

  it('answers the 404 of a section of someone else with its message', async () => {
    await renderSection(
      fakeClient({ section: jest.fn().mockRejectedValue(new ApiError(404, 'SECTION_NOT_FOUND', 'No encontramos esta sección.')) }),
    );
    expect(await screen.findByText('No encontramos esta sección.')).toBeTruthy();
  });
});

describe('Invitar a la sección (26)', () => {
  const renderInvite = async (client = fakeClient()) => {
    const handlers = { onBack: jest.fn(), onShare: jest.fn() };
    await renderWithSafeArea(<InviteScreen client={client} sectionId={1} {...handlers} />);
    return { client, ...handlers };
  };

  it('shows the code, the link, the expiry and the QR; shares the link', async () => {
    const { onShare } = await renderInvite();
    expect(await screen.findByText('SK3A26')).toBeTruthy();
    expect(screen.getByText('SI3 · Sección 1 · 32 de 40 cupos')).toBeTruthy();
    expect(screen.getByText('servidor.ejemplo:10000/u/SK3A26')).toBeTruthy();
    expect(screen.getByText('Vence el 30 sep')).toBeTruthy();
    expect(screen.getByLabelText('Código QR para unirse a SI3 · Sección 1')).toBeTruthy();
    await fireEvent.press(screen.getByText('COMPARTIR ENLACE'));
    expect(onShare).toHaveBeenCalledWith('https://servidor.ejemplo:10000/u/SK3A26', 'SK3A26');
    await fireEvent.press(screen.getByText('PROYECTAR QR'));
    expect(screen.getByLabelText('Código QR ampliado para proyectar en clase')).toBeTruthy();
  });

  it('changes the join mode', async () => {
    const { client } = await renderInvite();
    await fireEvent.press(await screen.findByText('Con aprobación'));
    await waitFor(() => expect(client.updateJoinSettings).toHaveBeenCalledWith(1, { joinMode: 'approval' }));
    expect(await screen.findByText('Guardamos el modo de ingreso.')).toBeTruthy();
  });

  it('says how it ended next to what was touched, once', async () => {
    const updateJoinSettings = jest.fn().mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Sin conexión.'));
    await renderInvite(fakeClient({ updateJoinSettings }));
    await fireEvent.press(await screen.findByText('Con aprobación'));
    expect(await screen.findAllByRole('alert', { name: 'Sin conexión.' })).toHaveLength(1);
    const shown = JSON.stringify(screen.toJSON());
    expect(shown.indexOf('Con aprobación')).toBeLessThan(shown.indexOf('Sin conexión.'));
    expect(shown.indexOf('Sin conexión.')).toBeLessThan(shown.indexOf('Lista de inscritos'));

    await fireEvent.press(screen.getByText('GENERAR CÓDIGO NUEVO'));
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.press(screen.getByText('SÍ, GENERAR CÓDIGO NUEVO'));
    expect(await screen.findByLabelText('Listo: el código nuevo es TQ7W9M.')).toBeTruthy();
  });

  it('edits capacity and expiry, showing the server field error', async () => {
    const updateJoinSettings = jest
      .fn()
      .mockRejectedValueOnce(
        new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', {
          capacity: 'El cupo no puede ser menor que los 32 estudiantes inscritos.',
        }),
      )
      .mockResolvedValueOnce({ ...header, capacity: 45, codeExpiresOn: null });
    await renderInvite(fakeClient({ updateJoinSettings }));
    expect(await screen.findByText('40 estudiantes · hasta el 30 sep')).toBeTruthy();
    await fireEvent.press(screen.getByText('EDITAR'));
    await fireEvent.changeText(screen.getByLabelText('Cupo (vacío: sin límite)'), '10');
    await fireEvent.press(screen.getByRole('link', { name: 'Quitar la fecha: El código vence' }));
    await fireEvent.press(screen.getByText('GUARDAR'));
    expect(await screen.findByText('El cupo no puede ser menor que los 32 estudiantes inscritos.')).toBeTruthy();
    expect(updateJoinSettings).toHaveBeenCalledWith(1, { capacity: 10, codeExpiresOn: null });
    await fireEvent.changeText(screen.getByLabelText('Cupo (vacío: sin límite)'), '45');
    await fireEvent.press(screen.getByText('GUARDAR'));
    expect(await screen.findByText('45 estudiantes · sin vencimiento')).toBeTruthy();
  });

  it('generates a new code after a confirmation', async () => {
    const { client } = await renderInvite();
    await fireEvent.press(await screen.findByText('GENERAR CÓDIGO NUEVO'));
    expect(screen.getByText(/^El código, el enlace y el QR anteriores dejarán de funcionar/)).toBeTruthy();
    expect(client.regenerateCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('SÍ, GENERAR CÓDIGO NUEVO'));
    expect(await screen.findByText('TQ7W9M')).toBeTruthy();
    expect(client.regenerateCode).toHaveBeenCalledWith(1);
  });

  it('previews a pasted roster CSV with row errors and imports the valid rows', async () => {
    const { client } = await renderInvite();
    await fireEvent.press(await screen.findByText('ACTUALIZAR'));
    // Its list has only the students of this section.
    expect(screen.getByText(/^correo\./)).toBeTruthy();
    expect(screen.queryByText(/^seccion\./)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'cedula,nombres,apellidos,correo\n...');
    await fireEvent.press(screen.getByText('REVISAR ARCHIVO'));
    expect(await screen.findByText('1 fila lista · 1 con error')).toBeTruthy();
    expect(screen.getByText('Fila 3: Falta la cédula.')).toBeTruthy();
    await fireEvent.press(screen.getByText('CARGAR 1 PERSONA'));
    await waitFor(() => expect(client.importRoster).toHaveBeenCalledWith(1, 'cedula,nombres,apellidos,correo\n...'));
    expect(await screen.findByText(/^Cargamos 1 persona: 1 invitada y 0 ya inscritas\. Memora no les avisa/)).toBeTruthy();
  });

  it('loads a chosen roster file, says what is wrong with it, and cancelling keeps the pasted text', async () => {
    const client = fakeClient();
    const previewRoster = jest.spyOn(client, 'previewRoster');
    previewRoster.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa el archivo.', { csv: 'Faltan las columnas: correo.' }));
    await renderInvite(client);
    await fireEvent.press(await screen.findByText('ACTUALIZAR'));
    await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'pegado');
    mockPickCsv.mockResolvedValueOnce(null);
    await fireEvent.press(screen.getByText('ELEGIR ARCHIVO'));
    expect(screen.getByLabelText('Contenido del archivo CSV').props.value).toBe('pegado');

    mockPickCsv.mockResolvedValueOnce({ name: 'malo.csv', text: 'cedula' });
    await fireEvent.press(screen.getByText('ELEGIR ARCHIVO'));
    await fireEvent.press(screen.getByText('REVISAR ARCHIVO'));
    expect(await screen.findByText('Faltan las columnas: correo.')).toBeTruthy();

    mockPickCsv.mockResolvedValueOnce({ name: 'inscritos.csv', text: 'cedula,nombres,apellidos,correo\n...' });
    await fireEvent.press(screen.getByText('ELEGIR OTRO ARCHIVO'));
    expect(await screen.findByText('Archivo elegido: inscritos.csv')).toBeTruthy();
    expect(screen.queryByText('Faltan las columnas: correo.')).toBeNull();
    await fireEvent.press(screen.getByText('REVISAR ARCHIVO'));
    await fireEvent.press(await screen.findByText('CARGAR 1 PERSONA'));
    await waitFor(() => expect(client.importRoster).toHaveBeenCalledWith(1, 'cedula,nombres,apellidos,correo\n...'));
  });
});

describe('Solicitudes de ingreso (27)', () => {
  const renderRequests = async (client = fakeClient()) => {
    await renderWithSafeArea(<RequestsScreen client={client} sectionId={1} onBack={jest.fn()} />);
    return client;
  };

  it('explains the counts and marks who is on the list', async () => {
    await renderRequests();
    expect(await screen.findByText('SI3 · Sección 1 · modo Solo inscritos')).toBeTruthy();
    expect(
      screen.getByText(
        'solicitudes: 1 tiene la cédula en la lista pero usó otro correo y 2 no están en la lista. Ya hay 28 estudiantes en la sección.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Cédula en la lista')).toBeTruthy();
    expect(screen.getAllByText('No está en la lista')).toHaveLength(2);
    expect(screen.getByText('V-30.118.402 · mariana.ortiz@gmail.com')).toBeTruthy();
  });

  it('says from the start how to approve, and asks before approving the marked ones', async () => {
    const client = await renderRequests();
    expect(await screen.findByText(/^Toca a cada persona para marcarla/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aprobar marcados' })).toBeDisabled();
    await fireEvent.press(screen.getByText('Ricardo Luna'));
    await fireEvent.press(screen.getByText('Kevin Duarte'));
    await fireEvent.press(screen.getByRole('button', { name: 'Aprobar marcados (2)' }));
    expect(screen.getByRole('header', { name: '¿Aprobar a 2 personas?' })).toBeTruthy();
    expect(screen.getByText('Ricardo Luna y Kevin Duarte.')).toBeTruthy();
    expect(screen.getByText('Entrarán a la sección y les avisaremos.')).toBeTruthy();
    expect(client.decide).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, aprobar a 2 personas' }));
    await waitFor(() => expect(client.decide).toHaveBeenCalledWith(1, 'approve', [22, 23]));
    expect(await screen.findByText('Aprobaste 2 solicitudes.')).toBeTruthy();
  });

  it('rejecting the ones off the list never includes who is marked, and cancelling keeps the marks', async () => {
    const client = await renderRequests();
    await fireEvent.press(await screen.findByText('Ricardo Luna'));
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a 1 que no está en la lista' }));
    expect(screen.getByText('Kevin Duarte.')).toBeTruthy();
    expect(screen.getByText('No incluye a 1 persona que marcaste.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
    expect(client.decide).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: /^Ricardo Luna/, checked: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a 1 que no está en la lista' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, rechazar a 1 persona' }));
    await waitFor(() => expect(client.decide).toHaveBeenCalledWith(1, 'reject', [23]));
    expect(client.decide).toHaveBeenCalledTimes(1);
  });

  it('approves the ones on the list', async () => {
    const client = await renderRequests();
    await fireEvent.press(await screen.findByRole('button', { name: 'Aprobar a 1 de la lista' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, aprobar a 1 persona' }));
    await waitFor(() => expect(client.decide).toHaveBeenCalledWith(1, 'approve', [21]));
  });

  it('shows the server conflict message and the list as it is now', async () => {
    const decide = jest.fn().mockRejectedValue(new ApiError(409, 'NOT_PENDING', 'Alguna solicitud ya fue atendida.'));
    const client = await renderRequests(fakeClient({ decide }));
    await fireEvent.press(await screen.findByText('Kevin Duarte'));
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar marcados (1)' }));
    const now = await client.requests(1);
    client.requests.mockResolvedValue({ ...now, requests: now.requests.slice(0, 2) });
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, rechazar a 1 persona' }));
    expect(await screen.findByText('Alguna solicitud ya fue atendida.')).toBeTruthy();
    expect(screen.queryByText('Kevin Duarte')).toBeNull();
    // Whoever is gone no longer counts as marked.
    expect(screen.getByRole('button', { name: 'Aprobar marcados' })).toBeDisabled();
  });

  it('shows an empty state without requests', async () => {
    await renderRequests(
      fakeClient({
        requests: jest.fn(async () => ({
          section: header,
          summary: { pending: 0, onRoster: 0, notOnRoster: 0, active: 28 },
          requests: [],
        })),
      }),
    );
    expect(await screen.findByText('No hay solicitudes por confirmar')).toBeTruthy();
  });
});

describe('Desempeño del estudiante (28)', () => {
  const onExtraTime = jest.fn();
  const onRemoved = jest.fn(() => true);
  const renderStudent = async (client = fakeClient()) => {
    await renderWithSafeArea(<StudentScreen client={client} sectionId={1} studentId={4} onBack={jest.fn()} onExtraTime={onExtraTime} onRemoved={onRemoved} />);
    return client;
  };

  it('shows mastery per unit, last review, plan, streak, assessments and most failed cards', async () => {
    await renderStudent();
    expect(await screen.findByText('Carla Rojas')).toBeTruthy();
    expect(screen.getByText('C.I. V-20.000.002 · tiempo extendido activo')).toBeTruthy();
    expect(screen.getByText('Dominio general')).toBeTruthy();
    expect(screen.getByText('62 %')).toBeTruthy();
    expect(screen.getByText('Unidad 1 · Fundamentos')).toBeTruthy();
    expect(screen.getByText('48 %')).toBeTruthy();
    expect(screen.getByText('Desbloqueada')).toBeTruthy();
    expect(screen.getByText('Hace 4 días')).toBeTruthy();
    expect(screen.getByText('Día 1 de 3')).toBeTruthy();
    expect(screen.getByText('0 días (mejor: 9)')).toBeTruthy();
    expect(screen.getByText('Intento 1 · 50 % de aciertos')).toBeTruthy();
    expect(screen.getByLabelText('Nota: 10 sobre 20')).toHaveTextContent('10/20');
    expect(screen.getByText('¿Qué indica la cardinalidad 1:N?')).toBeTruthy();
    expect(screen.getByText('5 fallos')).toBeTruthy();
    expect(
      screen.getByLabelText('Actividad de los últimos 7 días: 3 repasos. sábado, 0; domingo, 0; lunes, 3; martes, 0; miércoles, 0; jueves, 0; hoy, 0'),
    ).toBeTruthy();
  });

  it('draws the 7 days in columns, a day at zero without a bar, and in rows with a large letter', async () => {
    const window = { width: 390, height: 844, scale: 2, fontScale: 1 };
    const size = jest.spyOn(Dimensions, 'get').mockReturnValue(window);
    await renderStudent();
    expect(await screen.findByTestId('activity-2026-11-14')).toHaveStyle({ height: 0 });
    expect(screen.getByTestId('activity-2026-11-16')).toHaveStyle({ height: 40 });
    size.mockRestore();
    await screen.unmount();
    await renderStudent();
    expect(await screen.findByText('Repasos de los últimos 7 días: 3')).toBeTruthy();
    expect(screen.queryByTestId('activity-2026-11-16')).toBeNull();
  });

  it('shows no percentages for a student who never reviewed (CU-23 2a)', async () => {
    await renderStudent(
      fakeClient({
        student: jest.fn(async () => ({
          student: { studentId: 4, name: 'Zoe Alba', nationalId: null, extendedTime: false },
          overall: null,
          units: [{ unitId: 1, number: 1, name: 'Fundamentos', mastery: null, unlocked: false, locked: false }],
          lastReviewAt: null,
          daysSinceReview: null,
          activity: [],
          assessments: [],
          hardestCards: [],
          streak: null,
          plan: null,
        })),
      }),
    );
    expect(await screen.findByText('Aún no ha repasado')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.getByText('Aún no presenta evaluaciones.')).toBeTruthy();
    expect(screen.getByText('Aún no hay tarjetas falladas.')).toBeTruthy();
  });

  it('explains the unlock, offers only locked units and asks before doing it (RF-46)', async () => {
    // The mastery of the section does not decide: the fourth is locked by a deck of the student that the teacher does not see.
    const sql = { unitId: 4, number: 4, name: 'SQL', mastery: 90, unlocked: false, locked: true };
    const student = jest.fn(async () => ({ ...performance, units: [...performance.units, sql] }));
    const client = await renderStudent(fakeClient({ student }));
    await fireEvent.press(await screen.findByText('DESBLOQUEAR UNIDAD'));
    expect(screen.getByText(/se abre sola cuando la anterior llega al 80 % de dominio/)).toBeTruthy();
    for (const open of ['Unidad 1', 'Unidad 2', 'Unidad 3']) expect(screen.queryByText(open)).toBeNull();
    await fireEvent.press(screen.getByText('Unidad 4'));
    await fireEvent.press(screen.getByText('CONTINUAR'));
    expect(await screen.findByText('Escribe la justificación.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Justificación'), 'Reposo médico');
    await fireEvent.press(screen.getByText('CONTINUAR'));
    expect(screen.getByText('Carla Rojas recibirá las tarjetas nuevas de la Unidad 4 · SQL aunque no domine la anterior. No se puede deshacer.')).toBeTruthy();
    expect(client.unlockUnit).not.toHaveBeenCalled();
    student.mockResolvedValue({ ...performance, units: [...performance.units, { ...sql, unlocked: true, locked: false }] });
    await fireEvent.press(screen.getByText('SÍ, DESBLOQUEAR UNIDAD'));
    await waitFor(() => expect(client.unlockUnit).toHaveBeenCalledWith(1, 4, 4, 'Reposo médico'));
    expect(await screen.findByText('Desbloqueaste la Unidad 4.')).toBeTruthy();
    // It is no longer locked, without leaving the screen.
    await fireEvent.press(screen.getByText('DESBLOQUEAR UNIDAD'));
    expect(screen.getByText(/Ahora Carla Rojas no tiene unidades bloqueadas/)).toBeTruthy();
  });

  it('says so when no unit is locked', async () => {
    await renderStudent();
    await fireEvent.press(await screen.findByText('DESBLOQUEAR UNIDAD'));
    expect(screen.getByText(/Ahora Carla Rojas no tiene unidades bloqueadas/)).toBeTruthy();
    expect(screen.queryByText('CONTINUAR')).toBeNull();
  });

  it('offers every unit, and does not say that none is locked, when the server does not tell', async () => {
    const units = performance.units.map(({ locked: _, ...unit }) => unit);
    await renderStudent(fakeClient({ student: jest.fn(async () => ({ ...performance, units })) }));
    await fireEvent.press(await screen.findByText('DESBLOQUEAR UNIDAD'));
    for (const unit of ['Unidad 1', 'Unidad 2', 'Unidad 3']) expect(screen.getByText(unit)).toBeTruthy();
    expect(screen.getByText('Normalización · Desbloqueada')).toBeTruthy();
    expect(screen.queryByText(/no tiene unidades bloqueadas/)).toBeNull();
  });

  it('opens the extra time of the student', async () => {
    await renderStudent();
    await fireEvent.press(await screen.findByText('DAR TIEMPO EXTRA'));
    expect(onExtraTime).toHaveBeenCalledTimes(1);
  });

  it('going back while the student is removed does not leave a second screen', async () => {
    let removed: () => void = () => undefined;
    await renderStudent(fakeClient({ removeStudent: () => new Promise<void>((resolve) => (removed = resolve)) }));
    await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
    await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
    await screen.unmount();
    await act(async () => removed());
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('while the student is removed there is no extra time to give, and «Volver» leaves only once', async () => {
    onExtraTime.mockClear();
    let removed: () => void = () => undefined;
    await renderStudent(fakeClient({ removeStudent: () => new Promise<void>((resolve) => (removed = resolve)) }));
    await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
    expect(screen.getByRole('button', { name: 'Dar tiempo extra' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Desbloquear unidad' })).toBeEnabled();
    await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
    expect(screen.getByRole('button', { name: 'Dar tiempo extra' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Desbloquear unidad' })).toBeDisabled();
    await fireEvent.press(screen.getByText('DAR TIEMPO EXTRA'));
    expect(onExtraTime).not.toHaveBeenCalled();
    // The screen is still mounted while it closes.
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    await act(async () => removed());
    expect(onRemoved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Dar tiempo extra' })).toBeDisabled();
  });

  it('removes the student from the section only after a confirmation (RF-45)', async () => {
    const removeStudent = jest
      .fn()
      .mockRejectedValueOnce(new ApiError(404, 'STUDENT_NOT_FOUND', 'Este estudiante ya no está en la sección.'))
      .mockResolvedValue(undefined);
    await renderStudent(fakeClient({ removeStudent }));
    await fireEvent.press(await screen.findByText('RETIRAR DE LA SECCIÓN'));
    expect(screen.getByText('Carla Rojas dejará de ver esta sección, sus mazos y sus evaluaciones. Lo que ya hizo se conserva.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
    expect(removeStudent).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('RETIRAR DE LA SECCIÓN'));
    await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
    expect(await screen.findByText('Este estudiante ya no está en la sección.')).toBeTruthy();
    expect(onRemoved).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('SÍ, RETIRAR DE LA SECCIÓN'));
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
    expect(removeStudent).toHaveBeenLastCalledWith(1, 4);
  });
});
