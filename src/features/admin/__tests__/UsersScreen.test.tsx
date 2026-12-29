import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { JoinRequest, Member, RosterResult, StudentStats } from '../../../services/api/admin';
import { CsvFileError, FILE_TEXTS } from '../../../services/csvFile';
import { UsersScreen } from '../UsersScreen';

const mockPickCsv = jest.fn();
jest.mock('../../../services/csvFile', () => ({ ...jest.requireActual('../../../services/csvFile'), pickCsv: () => mockPickCsv() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
const mockSaveCsv = jest.fn(async (_name: string, _csv: string) => true);
jest.mock('../../teacher-grades/saveCsv', () => ({ saveCsv: (name: string, csv: string) => mockSaveCsv(name, csv) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const NOW = new Date('2026-11-20T10:00:00');

const member = (m: Partial<Member>): Member => ({
  membershipId: 1,
  userId: 1,
  name: 'X',
  email: 'x@gmail.com',
  nationalId: 'V-1',
  role: 'student',
  status: 'active',
  areaId: null,
  areaName: null,
  emailEditable: false,
  ...m,
});

const members: Member[] = [
  member({ membershipId: 31, userId: 3, name: 'María Hernández', role: 'teacher' }),
  member({ membershipId: 32, userId: 4, name: 'Luis Pérez', emailEditable: true, status: 'invited', email: 'luis.viejo@gmail.com' }),
  member({ membershipId: 33, userId: 6, name: 'Tomás Vera', status: 'removed' }),
];

const requests: JoinRequest[] = [
  { membershipId: 41, userId: 7, name: 'José Ramírez', email: 'jose@gmail.com', role: 'teacher', areaId: null, requestedAt: '2026-11-20T08:00:00', inRoster: false },
  { membershipId: 42, userId: 8, name: 'Carla Rojas', email: 'carla@gmail.com', role: 'teacher', areaId: null, requestedAt: '2026-11-20T08:05:00', inRoster: true },
];

const preview: RosterResult = {
  fileName: null,
  totalRows: 2,
  created: 1,
  loaded: 1,
  errorCount: 1,
  rows: [
    { line: 2, nationalId: 'V-30555777', firstNames: 'Daniela', lastNames: 'Suárez', email: 'd@gmail.com', role: 'student', section: null, outcome: 'created', error: null },
    { line: 3, nationalId: 'V-20000001', firstNames: 'Luis', lastNames: 'Pérez', email: 'l@gmail.com', role: 'student', section: null, outcome: null, error: 'la cédula ya está registrada con otro correo' },
  ],
};

const stats: StudentStats = {
  total: 40,
  sex: [{ group: 'female', count: 20 }, { group: 'male', count: null }, { group: 'not_given', count: null }],
  age: [
    { group: 'under_18', count: null },
    { group: '18_20', count: 18 },
    { group: '21_23', count: 10 },
    { group: '24_26', count: null },
    { group: '27_plus', count: null },
    { group: 'not_given', count: 7 },
  ],
};

function makeService() {
  return {
    members: jest.fn(async () => ({ members })),
    requests: jest.fn(async () => ({ requests })),
    decide: jest.fn(async (ids: number[]) => ({ updated: ids.length })),
    changeRole: jest.fn(async () => ({ member: members[0] })),
    removeMember: jest.fn(async () => ({ member: members[0] })),
    reinstateMember: jest.fn(async () => ({ member: members[2] })),
    correctEmail: jest.fn(async (userId: number, email: string) => ({ user: { userId, email } })),
    resetMemberPassword: jest.fn(async (_membershipId: number): Promise<void> => undefined),
    studentStats: jest.fn(async () => ({ stats })),
    previewRoster: jest.fn(async () => ({ roster: preview })),
    importRoster: jest.fn(async () => ({ roster: { ...preview, fileName: 'inscritos_SI3_2026-II.csv', rows: [preview.rows[1]] } })),
    lastImport: jest.fn(async () => ({
      lastImport: {
        // As the server sends it: UTC.
        occurredAt: new Date('2026-11-20T09:00:00').toISOString(),
        actorName: 'Pedro Gómez',
        fileName: 'inscritos_SI3_2026-II.csv',
        totalRows: 32,
        created: 30,
        loaded: 30,
        errors: [
          { line: 4, nationalId: 'V-1', message: 'cédula repetida en el archivo' },
          { line: 9, nationalId: 'V-2', message: 'cédula repetida en el archivo' },
        ],
      },
    })),
  };
}

async function renderScreen(service = makeService(), canManageMembers = true) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <UsersScreen institutionName="UNERG" service={service} canManageMembers={canManageMembers} now={() => NOW} />
    </SafeAreaProvider>,
  );
  await screen.findByText('José Ramírez');
  return service;
}

it('a filter chosen while the screen loads again keeps its own list', async () => {
  const service = makeService();
  const at = (visits: number) => (
    <SafeAreaProvider initialMetrics={metrics}>
      <UsersScreen institutionName="UNERG" service={service} canManageMembers visits={visits} now={() => NOW} />
    </SafeAreaProvider>
  );
  const view = await render(at(0));
  await screen.findByRole('button', { name: 'Reincorporar a Tomás Vera' });
  let late: () => void = () => undefined;
  service.members.mockImplementationOnce(() => new Promise((resolve) => (late = () => resolve({ members }))));
  await view.rerender(at(1));
  service.members.mockResolvedValueOnce({ members: [members[0]] });
  await fireEvent.press(screen.getByRole('tab', { name: 'Profesores' }));
  await act(async () => late());
  expect(screen.queryByRole('button', { name: 'Reincorporar a Tomás Vera' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Opciones de María Hernández' })).toBeTruthy();
});

describe('UsersScreen (pantalla 36, CU-02, CU-37, RF-02, RF-48, RF-50, RF-64)', () => {
  it('shows the texts of design 36', async () => {
    await renderScreen();
    expect(screen.getByText('Administrador · UNERG')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Usuarios' })).toBeTruthy();
    expect(screen.getByLabelText('Buscar usuario')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Importar CSV' })).toBeTruthy();
    expect(await screen.findByText('Última importación · hace 1 hora')).toBeTruthy();
    expect(screen.getByText('inscritos_SI3_2026-II.csv: 30 usuarios creados, 2 filas con error.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver filas con error' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Por confirmar (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revisar en bloque' })).toBeTruthy();
    expect(screen.getByText('Se registró como profesor · No está en la lista')).toBeTruthy();
    expect(screen.getByText('Se registró como profesor · En la lista')).toBeTruthy();
    expect(screen.getByText('jose@gmail.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar a José Ramírez' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Todos' })).toBeTruthy();
    expect(screen.getByText('Profesor · activo')).toBeTruthy();
    expect(screen.getByText('Estudiante · retirado de la institución')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Opciones de María Hernández' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reincorporar a Tomás Vera' })).toBeTruthy();
  });

  it('confirms or rejects one request and reloads', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar a José Ramírez' }));
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([41], 'approve'));
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a Carla Rojas' }));
    expect(screen.getByRole('header', { name: '¿Rechazar a Carla Rojas?' })).toBeTruthy();
    expect(screen.getByText('No entrará a la institución y le avisaremos. Podrá pedirlo otra vez con el código.')).toBeTruthy();
    expect(service.decide).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, rechazar' }));
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([42], 'reject'));
    await waitFor(() => expect(service.requests).toHaveBeenCalledTimes(3));
  });

  it('reviews in bulk, always after confirming who (CU-37 7a)', async () => {
    const service = await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    await press('Revisar en bloque');
    expect(screen.getByRole('button', { name: 'Aprobar marcados' })).toBeDisabled();
    await press('Aprobar a 1 de la lista');
    expect(screen.getByText('Carla Rojas.')).toBeTruthy();
    expect(service.decide).not.toHaveBeenCalled();
    await press('Sí, aprobar a 1 persona');
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([42], 'approve'));
    await press('Rechazar a 1 que no está en la lista');
    await press('Sí, rechazar a 1 persona');
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([41], 'reject'));
    await press('Aprobar a todos (2)');
    expect(screen.getByText('José Ramírez y Carla Rojas.')).toBeTruthy();
    await press('Sí, aprobar a 2 personas');
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([41, 42], 'approve'));
  });

  it('sends the list that was confirmed when a request arrives meanwhile', async () => {
    const service = makeService();
    const at = (visits: number) => (
      <SafeAreaProvider initialMetrics={metrics}>
        <UsersScreen institutionName="UNERG" service={service} canManageMembers visits={visits} now={() => NOW} />
      </SafeAreaProvider>
    );
    const view = await render(at(0));
    await fireEvent.press(await screen.findByRole('button', { name: 'Revisar en bloque' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a 1 que no está en la lista' }));
    const late = { ...requests[0], membershipId: 43, name: 'Recién Llegada' };
    service.requests.mockResolvedValue({ requests: [...requests, late] });
    await view.rerender(at(1));
    expect(await screen.findByRole('header', { name: 'Por confirmar (3)' })).toBeTruthy();
    expect(screen.getByRole('header', { name: '¿Rechazar a 1 persona?' })).toBeTruthy();
    expect(screen.queryByText(/Recién Llegada/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, rechazar a 1 persona' }));
    await waitFor(() => expect(service.decide).toHaveBeenCalledWith([41], 'reject'));
    expect(service.decide).toHaveBeenCalledTimes(1);
  });

  it('searches while the person types, with the results under the field, and deleting the text ends the search', async () => {
    const service = await renderScreen();
    const type = (text: string) => fireEvent.changeText(screen.getByLabelText('Buscar usuario'), text);
    const before = service.members.mock.calls.length;
    await type('her');
    expect(screen.getByRole('header', { name: 'Resultados' })).toBeTruthy();
    expect(screen.getByText('Buscando…')).toBeTruthy();
    service.members.mockResolvedValueOnce({ members: [members[0]] });
    await type('hernández ');
    expect(await screen.findByText('1 persona con «hernández».')).toBeTruthy();
    expect(service.members).toHaveBeenCalledTimes(before + 1);
    expect(service.members).toHaveBeenLastCalledWith({ q: 'hernández', role: undefined, status: undefined });
    // The results go before the rest of the screen.
    const order = JSON.stringify(screen.toJSON());
    expect(order.indexOf('Opciones de María Hernández')).toBeLessThan(order.indexOf('IMPORTAR CSV'));

    service.members.mockResolvedValueOnce({ members: [] });
    await type('zzz');
    expect(await screen.findByText('No encontramos a nadie con «zzz».')).toBeTruthy();

    await type('');
    expect(await screen.findByText('3 personas.')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Todos' })).toBeTruthy();
    expect(service.members).toHaveBeenLastCalledWith({ q: undefined, role: undefined, status: undefined });
  });

  it('a slow answer of an earlier text does not replace the last one', async () => {
    const service = await renderScreen();
    const type = (text: string) => fireEvent.changeText(screen.getByLabelText('Buscar usuario'), text);
    let late: () => void = () => undefined;
    service.members.mockImplementationOnce(() => new Promise((resolve) => (late = () => resolve({ members }))));
    const before = service.members.mock.calls.length;
    await type('l');
    await waitFor(() => expect(service.members).toHaveBeenCalledTimes(before + 1));
    service.members.mockResolvedValueOnce({ members: [members[1]] });
    await type('lu');
    expect(await screen.findByText('1 persona con «lu».')).toBeTruthy();
    await act(async () => late());
    expect(screen.getByText('1 persona con «lu».')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Opciones de María Hernández' })).toBeNull();
  });

  it('without connection does not say that there is nobody, and tries again', async () => {
    const service = makeService();
    const offline = new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
    service.requests.mockRejectedValueOnce(offline);
    service.members.mockRejectedValueOnce(offline);
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <UsersScreen institutionName="UNERG" service={service} canManageMembers now={() => NOW} />
      </SafeAreaProvider>,
    );
    expect(await screen.findByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toBeTruthy();
    expect(screen.queryByText(/^(No hay|No encontramos|Por confirmar)/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('José Ramírez')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Opciones de María Hernández' })).toBeTruthy();
  });

  it('says how each action ended next to its button, also when its row left the list', async () => {
    const service = await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    service.removeMember.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
    await press('Opciones de María Hernández');
    await press('Retirar de la institución');
    await press('Sí, retirar');
    // Once: in the question, which stays open.
    expect(await screen.findAllByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toHaveLength(1);
    service.members.mockResolvedValueOnce({ members: members.slice(1) });
    await press('Sí, retirar');
    expect(await screen.findByLabelText('Retiraste a María Hernández de la institución.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    service.decide.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
    await press('Confirmar a José Ramírez');
    expect(await screen.findByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toBeTruthy();
    expect(screen.queryByLabelText('Retiraste a María Hernández de la institución.')).toBeNull();
    await press('Confirmar a José Ramírez');
    expect(await screen.findByLabelText('Aprobaste la solicitud de José Ramírez.')).toBeTruthy();
  });

  it('says why a decision did not work when someone else took it first and its row left the list', async () => {
    const service = await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    const reason = 'Alguna de esas solicitudes ya no está por confirmar.';
    const gone = new ApiError(404, 'REQUEST_NOT_FOUND', reason);

    service.decide.mockRejectedValueOnce(gone);
    service.requests.mockResolvedValueOnce({ requests: requests.slice(1) });
    await press('Rechazar a José Ramírez');
    await press('Sí, rechazar');
    expect(await screen.findAllByRole('alert', { name: reason })).toHaveLength(1);
    expect(screen.queryByText('José Ramírez')).toBeNull();

    service.decide.mockRejectedValueOnce(gone);
    service.requests.mockResolvedValueOnce({ requests: [] });
    await press('Confirmar a Carla Rojas');
    await waitFor(() => expect(screen.queryByText('Carla Rojas')).toBeNull());
    expect(screen.getAllByRole('alert', { name: reason })).toHaveLength(1);
  });

  it('member options: change role, remove, reinstate', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de María Hernández' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar a estudiante' }));
    expect(screen.getByText(/^Dejará de ver el panel del profesor y no podrá atender sus secciones/)).toBeTruthy();
    expect(service.changeRole).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, cambiar el rol' }));
    await waitFor(() => expect(service.changeRole).toHaveBeenCalledWith(31, 'student'));
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de María Hernández' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Retirar de la institución' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, retirar' }));
    await waitFor(() => expect(service.removeMember).toHaveBeenCalledWith(31));
    await fireEvent.press(screen.getByRole('button', { name: 'Reincorporar a Tomás Vera' }));
    await waitFor(() => expect(service.reinstateMember).toHaveBeenCalledWith(33));
  });

  it('removes a member only after confirming', async () => {
    const service = await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    await press('Opciones de María Hernández');
    await press('Retirar de la institución');
    expect(screen.getByRole('header', { name: '¿Retirar a María Hernández de la institución?' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
    expect(screen.queryByRole('button', { name: 'Sí, retirar' })).toBeNull();
    // The question is not carried over to another member.
    await press('Retirar de la institución');
    await press('Opciones de Luis Pérez');
    expect(screen.queryByRole('button', { name: 'Sí, retirar' })).toBeNull();
    expect(service.removeMember).not.toHaveBeenCalled();
    await press('Retirar de la institución');
    await press('Sí, retirar');
    await waitFor(() => expect(service.removeMember).toHaveBeenCalledWith(32));
  });

  it('resets a password only after confirming, and says where the code went (RF-50)', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de María Hernández' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    expect(screen.getByRole('header', { name: '¿Restablecer la contraseña de María Hernández?' })).toBeTruthy();
    expect(screen.getByText(/Enviaremos un código a su correo, x@gmail.com/)).toBeTruthy();
    expect(service.resetMemberPassword).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('header', { name: /Restablecer la contraseña/ })).toBeNull();
    expect(service.resetMemberPassword).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar código' }));
    expect(service.resetMemberPassword).toHaveBeenCalledWith(31);
    expect(await screen.findByText(/Enviamos un código a x@gmail.com. Vence en 15 minutos./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar código' })).toBeNull();
  });

  it.each([
    ['NOT_ACTIVE', 409, 'Esta persona no está activa en la institución.'],
    ['ACCOUNT_NOT_ACTIVATED', 409, 'Esta persona aún no activa su cuenta. Debe crearla en Memora con este mismo correo.'],
    ['ACCOUNT_DISABLED', 409, 'La cuenta de esta persona está desactivada. Escribe al equipo de Memora.'],
    ['MEMBER_NOT_FOUND', 404, 'No encontramos a esa persona en la institución.'],
    ['RESEND_TOO_SOON', 429, 'Espera 42 segundos antes de pedir otro código.'],
    ['TOO_MANY_ATTEMPTS', 429, 'Demasiados intentos. Intenta de nuevo en 58 minutos.'],
    ['NETWORK', 0, 'No pudimos conectar con Memora. Revisa tu conexión a internet e intenta de nuevo.'],
  ])('explains the %s error of a password reset and lets the admin try again', async (code, status, message) => {
    const service = makeService();
    service.resetMemberPassword.mockRejectedValueOnce(new ApiError(status, code, message));
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de María Hernández' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar código' }));
    expect(await screen.findByRole('alert', { name: message })).toBeTruthy();
    expect(screen.queryByText(/Enviamos un código/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Enviar código' })).toBeEnabled();
  });

  it('corrects the email of a roster person (decision 8a)', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de Luis Pérez' }));
    await fireEvent.changeText(screen.getByLabelText('Correo de la lista de inscritos'), 'luis.perez@gmail.com');
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir correo' }));
    await waitFor(() => expect(service.correctEmail).toHaveBeenCalledWith(4, 'luis.perez@gmail.com'));
  });

  it('imports the roster CSV: preview with row errors, then import', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Importar CSV' }));
    await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'cedula;nombres;apellidos;correo\n...');
    await fireEvent.changeText(screen.getByLabelText('Nombre del archivo'), 'inscritos_SI3_2026-II.csv');
    await fireEvent.press(screen.getByRole('button', { name: 'Vista previa' }));
    await waitFor(() => expect(service.previewRoster).toHaveBeenCalledWith('cedula;nombres;apellidos;correo\n...'));
    expect(await screen.findByText('1 fila válida, 1 con error.')).toBeTruthy();
    expect(screen.getByText('Fila 3 (V-20000001): la cédula ya está registrada con otro correo')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Importar 1 fila válida' }));
    await waitFor(() =>
      expect(service.importRoster).toHaveBeenCalledWith('cedula;nombres;apellidos;correo\n...', 'inscritos_SI3_2026-II.csv'),
    );
    // Memora does not write to them: it says who has to.
    expect(await screen.findByLabelText(/Memora no les avisa: diles que creen su cuenta con el mismo correo de la lista\./)).toBeTruthy();
  });

  it('explains each column, says where the code of the section is and gives a template', async () => {
    await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    await press('Importar CSV');
    for (const column of ['cedula', 'nombres', 'apellidos', 'correo', 'rol', 'seccion']) expect(screen.getByText(new RegExp(`^${column}\\.`))).toBeTruthy();
    expect(screen.getByText(/^seccion\..*Está en Gestión académica › Secciones/)).toBeTruthy();
    mockSaveCsv.mockResolvedValueOnce(false);
    await press('Descargar plantilla');
    expect(screen.queryByLabelText(/^Guardamos «plantilla/)).toBeNull();
    await press('Descargar plantilla');
    expect(await screen.findByLabelText(/^Guardamos «plantilla-inscritos-memora\.csv»/)).toBeTruthy();
    const [name, csv] = mockSaveCsv.mock.lastCall!;
    expect(name).toBe('plantilla-inscritos-memora.csv');
    const [header, ...rows] = csv.trim().split('\r\n');
    expect(header).toBe('cedula;nombres;apellidos;correo;rol;seccion');
    // The server takes from 6 digits: loaded without changes, it creates no account.
    expect(rows.every((r) => !/^[VE]-?\d{6,8}$/.test(r.split(';')[0]))).toBe(true);
    mockSaveCsv.mockRejectedValueOnce(new Error('no'));
    await press('Descargar plantilla');
    expect(await screen.findByRole('alert', { name: 'No pudimos guardar la plantilla ahí. Elige otra carpeta.' })).toBeTruthy();
  });

  it('imports a chosen file with its name, without losing the pasted text, and cancelling changes nothing', async () => {
    const service = await renderScreen();
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    await press('Importar CSV');
    await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'pegado');
    mockPickCsv.mockResolvedValueOnce(null);
    await press('Elegir archivo');
    expect(screen.getByLabelText('Contenido del archivo CSV').props.value).toBe('pegado');

    mockPickCsv.mockRejectedValueOnce(new CsvFileError(FILE_TEXTS.encoding));
    await press('Elegir archivo');
    expect(await screen.findByLabelText(FILE_TEXTS.encoding)).toBeTruthy();

    mockPickCsv.mockResolvedValue({ name: 'inscritos.csv', text: 'cedula;…' });
    await press('Elegir archivo');
    expect(await screen.findByText('Archivo elegido: inscritos.csv')).toBeTruthy();
    expect(screen.queryByLabelText(FILE_TEXTS.encoding)).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Quitar el archivo y pegar el texto' }));
    expect(screen.getByLabelText('Contenido del archivo CSV').props.value).toBe('pegado');

    await press('Elegir archivo');
    await press('Vista previa');
    await waitFor(() => expect(service.previewRoster).toHaveBeenCalledWith('cedula;…'));
    // Choosing none leaves the preview of the chosen one.
    mockPickCsv.mockResolvedValueOnce(null);
    await press('Elegir otro archivo');
    await press('Importar 1 fila válida');
    await waitFor(() => expect(service.importRoster).toHaveBeenCalledWith('cedula;…', 'inscritos.csv'));
    expect(screen.queryByText(/^Archivo elegido/)).toBeNull();
  });

  it('draws the first errors of a long file and says how many are left', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ ...preview.rows[1], line: i + 2 }));
    const service = { ...makeService(), previewRoster: jest.fn(async () => ({ roster: { ...preview, totalRows: 60, errorCount: 60, rows } })) };
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Importar CSV' }));
    await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'x');
    await fireEvent.press(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/^Y 10 más\./)).toBeTruthy();
    expect(screen.getAllByText(/^Fila \d+ \(/)).toHaveLength(50);
  });

  describe('Estadísticas de los estudiantes (RF-56)', () => {
    const toggle = () => fireEvent.press(screen.getByRole('button', { name: 'Estadísticas de los estudiantes' }));

    it('opens with every count in text, says which ones are hidden and why, and folds again', async () => {
      const service = await renderScreen();
      expect(service.studentStats).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Estadísticas de los estudiantes', expanded: false })).toBeTruthy();
      await toggle();
      expect(await screen.findByText('40 estudiantes activos')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Estadísticas de los estudiantes', expanded: true })).toBeTruthy();
      for (const label of ['Femenino: 20', 'Masculino: cantidad oculta', 'Menos de 18 años: cantidad oculta', '18 a 20 años: 18', 'Sin indicar: 7']) {
        expect(screen.getByLabelText(label)).toBeTruthy();
      }
      expect(screen.getAllByText('Oculta')).toHaveLength(5);
      expect(screen.getByText(/no mostramos la cantidad de los grupos con menos de 5 estudiantes/)).toBeTruthy();
      await toggle();
      expect(screen.queryByText('40 estudiantes activos')).toBeNull();
    });

    it('without connection shows the usual notice and tries again', async () => {
      const service = makeService();
      service.studentStats.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
      await renderScreen(service);
      await toggle();
      expect(await screen.findByText(NETWORK_ERROR_MESSAGE)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByText('40 estudiantes activos')).toBeTruthy();
      expect(screen.queryByText(NETWORK_ERROR_MESSAGE)).toBeNull();
    });

    it('says when there are no students yet', async () => {
      const service = makeService();
      service.studentStats.mockResolvedValueOnce({ stats: { ...stats, total: 0 } });
      await renderScreen(service);
      await toggle();
      expect(await screen.findByText('Todavía no hay estudiantes activos.')).toBeTruthy();
    });
  });

  it('an area admin only sees the requests', async () => {
    const service = await renderScreen(makeService(), false);
    expect(service.members).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Importar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Estadísticas de los estudiantes' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Todos' })).toBeNull();
  });
});
