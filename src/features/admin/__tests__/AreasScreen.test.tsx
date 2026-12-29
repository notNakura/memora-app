import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Clipboard } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { Member, Overview } from '../../../services/api/admin';
import { AreasScreen } from '../AreasScreen';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
let mockPickDate: (event: { type: 'set' }, date: Date) => void;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: ({ onChange }: { onChange: typeof mockPickDate }) => {
    mockPickDate = onChange;
    return null;
  },
}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const overview: Overview = {
  join: { code: 'UNERGK26', joinMode: 'approval', codeExpiresOn: null, codeExpired: false, pendingCount: 3 },
  areas: [
    { areaId: 1, name: 'Ingeniería de Sistemas', subjectCount: 12, admins: [] },
    { areaId: 2, name: 'Odontología', subjectCount: 9, admins: [{ membershipId: 21, userId: 5, name: 'Ana Torres' }] },
    { areaId: 3, name: 'Ciencias de la Salud', subjectCount: 0, admins: [] },
  ],
  admins: [
    { membershipId: 10, userId: 1, name: 'Pedro Gómez', areaId: null, areaName: null },
    { membershipId: 21, userId: 5, name: 'Ana Torres', areaId: 2, areaName: 'Odontología' },
  ],
};

function makeService() {
  return {
    overview: jest.fn(async () => overview),
    candidates: jest.fn(async () => ({
      candidates: [
        { userId: 1, name: 'Pedro Gómez', email: 'pedro@gmail.com' },
        { userId: 5, name: 'Ana Torres', email: 'ana@gmail.com' },
        { userId: 8, name: 'Luis Pérez', email: 'luis@gmail.com' },
      ],
    })),
    members: jest.fn(async () => ({ members: [{ membershipId: 21, userId: 5 }] as Member[] })),
    createArea: jest.fn(async (name: string) => ({ area: { areaId: 9, name } })),
    renameArea: jest.fn(async (areaId: number, name: string) => ({ area: { areaId, name } })),
    deleteArea: jest.fn(async () => undefined),
    assignAdmin: jest.fn(async () => ({ admin: overview.admins[1] })),
    removeAdmin: jest.fn(async () => undefined),
    updateJoin: jest.fn(async () => ({ join: { ...overview.join, joinMode: 'roster' as const } })),
    regenerateCode: jest.fn(async () => ({ join: { ...overview.join, code: 'NEWCODE2' } })),
  };
}

/** Opens the calendar of that field and chooses the day. */
async function pickDate(label: string | RegExp, date: Date) {
  await fireEvent.press(screen.getByRole('button', { name: label }));
  await act(async () => mockPickDate({ type: 'set' }, date));
}

async function renderScreen(service = makeService(), onOpenStep = jest.fn()) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AreasScreen institutionName="UNERG" service={service} onOpenStep={onOpenStep} />
    </SafeAreaProvider>,
  );
  await screen.findByText('UNERGK26');
  return service;
}

describe('AreasScreen (pantalla 34, CU-34, RF-58, RF-61, RF-63)', () => {
  it('shows the texts of design 34', async () => {
    await renderScreen();
    expect(screen.getByText('Administrador de la institución')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'UNERG' })).toBeTruthy();
    expect(screen.getByText('Código de la institución')).toBeTruthy();
    expect(screen.getByText('Ingreso con aprobación · 3 por confirmar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ingreso' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Áreas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nueva área' })).toBeTruthy();
    expect(screen.getByText('12 materias · sin administrador de área')).toBeTruthy();
    expect(screen.getByText('9 materias · administra Ana Torres')).toBeTruthy();
    expect(screen.getByText('Sin administrador de área')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Administradores' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeTruthy();
    expect(screen.getByText('Toda la institución')).toBeTruthy();
    expect(screen.getByText('Área de Odontología')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' })).toBeTruthy();
    // The only institution admin offers no "Quitar rol".
    expect(screen.queryByRole('button', { name: 'Quitar rol a Pedro Gómez' })).toBeNull();
    expect(
      screen.getByText('La institución siempre conserva al menos un administrador: el último no puede quitarse el rol.'),
    ).toBeTruthy();
  });

  it('creates an area and reloads', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva área' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre del área'), '  Medicina ');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar área' }));
    await waitFor(() => expect(service.createArea).toHaveBeenCalledWith('Medicina'));
    await waitFor(() => expect(service.overview).toHaveBeenCalledTimes(2));
  });

  it('shows the server message when the area name is taken (CU-34 3a)', async () => {
    const service = makeService();
    service.createArea.mockRejectedValueOnce(
      new ApiError(409, 'AREA_NAME_TAKEN', 'Ya existe un área con ese nombre en la institución.'),
    );
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva área' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre del área'), 'Odontología');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar área' }));
    expect(await screen.findByText('Ya existe un área con ese nombre en la institución.')).toBeTruthy();
  });

  it('names an area admin from the active members (CU-34 steps 4-6)', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: /^Abrir Ciencias de la Salud/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Asignar administrador' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Luis Pérez. luis@gmail.com' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Nombrar administrador' }));
    await waitFor(() => expect(service.assignAdmin).toHaveBeenCalledWith(8, 3));
  });

  it('names an institution admin with Agregar (6a)', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Agregar' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Luis Pérez. luis@gmail.com' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Nombrar administrador' }));
    await waitFor(() => expect(service.assignAdmin).toHaveBeenCalledWith(8, null));
  });

  it('does not offer who already has that role, and says who has another one', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByRole('radio', { name: 'Ana Torres. ana@gmail.com · ya administra el área Odontología' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /^Pedro Gómez/ })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: /^Abrir Odontología/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Asignar administrador' }));
    expect(await screen.findByRole('radio', { name: 'Pedro Gómez. pedro@gmail.com · ya administra toda la institución' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /^Ana Torres/ })).toBeNull();
  });

  it('says so when nobody else can be named', async () => {
    const service = makeService();
    service.candidates.mockResolvedValue({ candidates: [{ userId: 1, name: 'Pedro Gómez', email: 'pedro@gmail.com' }] });
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByText(/^No hay otra persona activa para nombrar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nombrar administrador' })).toBeDisabled();
  });

  it('explains that whoever has no other role leaves the institution, and removes it only after confirming', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' }));
    expect(screen.getByRole('header', { name: '¿Quitar el rol a Ana Torres?' })).toBeTruthy();
    expect(await screen.findByText(/^Dejará de administrar el área Odontología\. Como no tiene otro rol, saldrá de la institución/)).toBeTruthy();
    expect(service.members).toHaveBeenCalledWith({ q: 'Ana Torres', status: 'active' });
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
    expect(screen.queryByRole('header', { name: /^¿Quitar/ })).toBeNull();
    expect(service.removeAdmin).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, quitar el rol' }));
    await waitFor(() => expect(service.removeAdmin).toHaveBeenCalledWith(21));
    await waitFor(() => expect(screen.queryByRole('header', { name: /^¿Quitar/ })).toBeNull());
  });

  it('says that whoever has another role stays, and does not guess when it cannot be found out', async () => {
    const service = makeService();
    service.members.mockResolvedValueOnce({ members: [{ membershipId: 21, userId: 5 }, { membershipId: 22, userId: 5 }] as Member[] });
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' }));
    expect(await screen.findByText(/Seguirá en la institución con su otro rol/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));

    service.members.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Sin conexión'));
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' }));
    expect(await screen.findByText(/Si no tiene otro rol, saldrá de la institución/)).toBeTruthy();
  });

  it('shows LAST_ADMIN in the question when the server refuses', async () => {
    const service = makeService();
    service.removeAdmin.mockRejectedValueOnce(
      new ApiError(409, 'LAST_ADMIN', 'La institución siempre conserva al menos un administrador: el último no puede quitarse el rol.'),
    );
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar rol a Ana Torres' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, quitar el rol' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sí, quitar el rol' })).toBeEnabled();
  });

  it('changes the join mode and generates a new code (RF-63, CU-37 5a)', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Ingreso' }));
    await fireEvent.press(screen.getByRole('radio', { name: /^Solo inscritos/ }));
    await waitFor(() => expect(service.updateJoin).toHaveBeenCalledWith({ joinMode: 'roster' }));
    expect(await screen.findByLabelText('Guardamos el modo de ingreso.')).toBeTruthy();
    await pickDate('El código vence: no vence', new Date(2027, 0, 31));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar vencimiento' }));
    await waitFor(() => expect(service.updateJoin).toHaveBeenCalledWith({ codeExpiresOn: '2027-01-31' }));
    expect(await screen.findByLabelText('Guardamos el vencimiento.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Generar código nuevo' }));
    expect(screen.getByText(/^El código, el enlace y el QR anteriores dejarán de funcionar/)).toBeTruthy();
    expect(service.regenerateCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, generar código nuevo' }));
    await waitFor(() => expect(service.regenerateCode).toHaveBeenCalled());
    expect(await screen.findByLabelText('Listo: el código nuevo es NEWCODE2.')).toBeTruthy();
  });

  it('without connection offers to try again', async () => {
    const service = makeService();
    service.overview.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <AreasScreen institutionName="UNERG" service={service} />
      </SafeAreaProvider>,
    );
    expect(screen.queryByText(/^Aún no hay áreas/)).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('UNERGK26')).toBeTruthy();
  });

  it('says how naming an administrator ended next to its button', async () => {
    const service = makeService();
    service.assignAdmin.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Agregar' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Luis Pérez. luis@gmail.com' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Nombrar administrador' }));
    expect(await screen.findAllByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toHaveLength(1);
    // The person who was chosen stays chosen.
    await fireEvent.press(screen.getByRole('button', { name: 'Nombrar administrador' }));
    expect(await screen.findByLabelText('Luis Pérez ya administra toda la institución.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nombrar administrador' })).toBeNull();
  });

  it('the screen reader hears the subjects and the admin of each area', async () => {
    await renderScreen();
    expect(screen.getByRole('button', { name: 'Abrir Odontología. 9 materias · administra Ana Torres' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir Ciencias de la Salud. Sin administrador de área' })).toBeTruthy();
  });

  it('an area without a name is marked in its own field and is not sent', async () => {
    const service = await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva área' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar área' }));
    expect(screen.getByText('Escribe el nombre del área.')).toBeTruthy();
    expect(screen.getByLabelText('Nombre del área').props['aria-invalid']).toBe(true);
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));

    await fireEvent.press(screen.getByRole('button', { name: /^Abrir Odontología/ }));
    expect(screen.queryByText('Escribe el nombre del área.')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Nombre del área'), ' ');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar nombre' }));
    expect(screen.getByText('Escribe el nombre del área.')).toBeTruthy();
    expect(service.createArea).not.toHaveBeenCalled();
    expect(service.renameArea).not.toHaveBeenCalled();
  });

  it('a past expiry date says what is wrong in the field, once', async () => {
    const service = makeService();
    const past = 'La fecha de vencimiento debe ser hoy o una fecha futura.';
    service.updateJoin.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { codeExpiresOn: past }));
    await renderScreen(service);
    await fireEvent.press(screen.getByRole('button', { name: 'Ingreso' }));
    await pickDate('El código vence: no vence', new Date(2020, 0, 31));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar vencimiento' }));
    expect(await screen.findByText(past)).toBeTruthy();
    expect(screen.queryByText('Revisa los datos marcados.')).toBeNull();
    // It can also be left without one.
    await fireEvent.press(screen.getByRole('link', { name: 'Quitar la fecha: El código vence' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar vencimiento' }));
    expect(service.updateJoin).toHaveBeenLastCalledWith({ codeExpiresOn: null });
  });

  it('copies the code of the institution, and says it', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Copiar el código de la institución' }));
    expect(Clipboard.setString).toHaveBeenCalledWith('UNERGK26');
    expect(screen.getByRole('button', { name: 'Copiado el código de la institución' })).toBeTruthy();
  });
});

describe('Primeros pasos (34)', () => {
  const none = { type: 'university' as const, terms: 0, subjects: 0, sections: 0, teachers: 0, sectionsWithTeacher: 0, enrollments: 0 };
  const withSetup = (setup: Overview['setup'], areas = overview.areas) => {
    const service = makeService();
    service.overview.mockResolvedValue({ ...overview, areas, setup });
    return service;
  };
  const steps = () => screen.getAllByRole('button', { name: /^Paso \d/ }).map((b) => b.props.accessibilityLabel.replace(/^Paso /, ''));

  it('a new institution sees them in order, each with its way', async () => {
    const open = jest.fn();
    await renderScreen(withSetup(none, []), open);
    expect(screen.getByText('0 de 6 listos')).toBeTruthy();
    expect(steps()).toEqual([
      '1 de 6: Crea un área. Falta',
      '2 de 6: Crea un lapso. Falta',
      '3 de 6: Crea una materia. Falta',
      '4 de 6: Abre una sección. Falta',
      '5 de 6: Asigna un profesor. Falta',
      '6 de 6: Reparte el código de la sección. Falta',
    ]);
    await fireEvent.press(screen.getByRole('button', { name: /^Paso 1/ }));
    expect(screen.getByRole('button', { name: 'Guardar área' })).toBeTruthy();
    for (const n of [2, 3, 4, 5, 6]) await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^Paso ${n}`) }));
    expect(open.mock.calls.map(([target]) => target)).toEqual(['term', 'subject', 'section', 'users', 'sections']);
  });

  it('marks what is done; with a teacher, the next one is choosing them in the section', async () => {
    const open = jest.fn();
    await renderScreen(withSetup({ ...none, terms: 1, subjects: 2, sections: 1, teachers: 1 }), open);
    expect(screen.getByText('4 de 6 listos')).toBeTruthy();
    expect(steps()[3]).toBe('4 de 6: Abre una sección. Listo');
    expect(screen.getByText('Toca la sección, elige su profesor y guarda.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Paso 5/ }));
    expect(open).toHaveBeenCalledWith('sections');
  });

  it('a course starts with the term: its area was created with it', async () => {
    await renderScreen(withSetup({ ...none, type: 'course' }, [{ areaId: 1, name: 'General', subjectCount: 0, admins: [] }]));
    expect(steps()[0]).toBe('1 de 5: Crea un lapso. Falta');
  });

  it('they are gone when all is done, and with a server that does not send them', async () => {
    const done = { ...none, terms: 1, subjects: 1, sections: 1, teachers: 1, sectionsWithTeacher: 1, enrollments: 1 };
    await renderScreen(withSetup(done));
    expect(screen.queryByText('Primeros pasos')).toBeNull();
    await screen.unmount();
    await renderScreen();
    expect(screen.queryByText('Primeros pasos')).toBeNull();
  });
});
