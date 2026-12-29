import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { API_URL, ApiError, type User } from '../../../services/api/client';
import type { JoinOutcome, SectionPreview } from '../../../services/api/onboarding';
import { AS_STUDENT, INSTITUTION_CODE_HINT, JoinSectionScreen, TYPING_PAUSE_MS } from '../JoinSectionScreen';
import { QR_TEXTS } from '../QrScanner';

jest.mock('expo-haptics', () => ({
  selectionAsync: async () => undefined,
  notificationAsync: async () => undefined,
  NotificationFeedbackType: {},
}));

jest.mock('expo-secure-store', () => ({}));

type CameraProps = { onBarcodeScanned: (result: { data: string }) => void; onMountError: () => void };
const mockCamera = {
  props: null as CameraProps | null,
  permission: { granted: true, canAskAgain: true },
  request: jest.fn(async () => undefined),
  check: jest.fn(async () => undefined),
};
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [mockCamera.permission, mockCamera.request, mockCamera.check],
  CameraView: (props: CameraProps) => {
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    mockCamera.props = props;
    return <View accessibilityLabel="Cámara" />;
  },
}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const user: User = {
  id: 1,
  email: 'luis.perez@gmail.com',
  emailVerified: true,
  profileComplete: true,
  nationalId: 'V-20000001',
  firstNames: 'Luis',
  lastNames: 'Pérez',
  birthDate: null,
  sex: null,
  onboardingCompleted: true,
  memberships: [],
  enrollments: [],
};

const preview: SectionPreview = {
  code: 'SK3A26',
  institutionName: 'UNERG',
  areaName: 'Ingeniería de Sistemas',
  subjectName: 'Sistemas de Información III',
  sectionName: 'Sección 1',
  termName: '2026-II',
  teacherName: 'María Hernández',
  deckCount: 2,
  assessmentCount: 1,
  outcome: 'active',
};

type Props = Parameters<typeof JoinSectionScreen>[0];
async function renderScreen(props: Partial<Props> = {}) {
  const handlers: Props = {
    user,
    onPreview: jest.fn(async () => preview),
    onJoin: jest.fn(async (): Promise<JoinOutcome> => 'active'),
    onOpenInstitutions: jest.fn(),
    onInstitutionCode: jest.fn(),
    onCheckRequests: jest.fn(async () => true),
    isTeacher: false,
    ...props,
  };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <JoinSectionScreen {...handlers} />
    </SafeAreaProvider>,
  );
  return handlers;
}

const typeCode = (code: string) => fireEvent.changeText(screen.getByLabelText('Código de tu sección o institución'), code);

describe('JoinSectionScreen (pantalla 05, RF-04, CU-35)', () => {
  it('tells a teacher, and nobody else, that a section code makes them a student', async () => {
    await renderScreen({ isTeacher: true, initialCode: preview.code });
    expect(await screen.findByText(AS_STUDENT)).toBeTruthy();
    await screen.unmount();
    await renderScreen({ initialCode: preview.code });
    expect(await screen.findByText(preview.subjectName)).toBeTruthy();
    expect(screen.queryByText(AS_STUDENT)).toBeNull();
  });

  it('shows the texts of the design, the link to Mis instituciones and no Volver when it is the start screen', async () => {
    const { onOpenInstitutions } = await renderScreen();
    expect(screen.getByRole('header', { name: 'Unirme a una sección' })).toBeTruthy();
    expect(
      screen.getByText('Escribe el código que te dieron, abre el enlace que te enviaron o escanea el QR que proyecta tu profesor.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escanear código QR' })).toBeTruthy();
    expect(screen.getByText('UNIRME')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Volver' })).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Mis instituciones' }));
    expect(onOpenInstitutions).toHaveBeenCalled();
  });

  it('shows Volver when opened from another screen', async () => {
    const onBack = jest.fn();
    await renderScreen({ onBack });
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(onBack).toHaveBeenCalled();
  });

  describe('Escanear código QR', () => {
    const scan = () => fireEvent.press(screen.getByRole('button', { name: 'Escanear código QR' }));
    const read = (data: string) => act(async () => mockCamera.props!.onBarcodeScanned({ data }));
    const permission = (granted: boolean, canAskAgain = true) => {
      mockCamera.permission = { granted, canAskAgain };
    };
    beforeEach(() => {
      mockCamera.props = null;
      mockCamera.request.mockClear();
      permission(true);
    });

    it('fills the code of the invitation in, turns the camera off and still waits for Unirme', async () => {
      const { onPreview, onJoin } = await renderScreen();
      expect(mockCamera.props).toBeNull();
      await scan();
      const { onBarcodeScanned } = mockCamera.props!;
      await act(async () => {
        onBarcodeScanned({ data: `${API_URL}/u/SK3A26` });
        onBarcodeScanned({ data: `${API_URL}/u/SK3A26` });
      });
      expect(screen.queryByLabelText('Cámara')).toBeNull();
      expect(await screen.findByText('Sistemas de Información III')).toBeTruthy();
      expect(onPreview).toHaveBeenCalledTimes(1);
      expect(onPreview).toHaveBeenCalledWith('SK3A26');
      expect(onJoin).not.toHaveBeenCalled();
    });

    it('says that another QR is not of Memora and goes on reading', async () => {
      const { onPreview } = await renderScreen();
      await scan();
      await read('https://example.com/u/SK3A26');
      expect(screen.getByText(QR_TEXTS.other)).toBeTruthy();
      expect(onPreview).not.toHaveBeenCalled();
      await read(`${API_URL}/u/SK3A26`);
      expect(onPreview).toHaveBeenCalledWith('SK3A26');
    });

    it('asks for the permission once, and without it leads to the settings or back to writing the code', async () => {
      permission(false);
      await renderScreen();
      await scan();
      expect(mockCamera.request).toHaveBeenCalledTimes(1);
      expect(screen.getByText(QR_TEXTS.why)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Escribir el código' }));
      expect(screen.queryByText(QR_TEXTS.why)).toBeNull();

      permission(false, false);
      const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
      await scan();
      expect(screen.getByText(QR_TEXTS.denied)).toBeTruthy();
      expect(mockCamera.props).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Abrir ajustes del teléfono' }));
      expect(openSettings).toHaveBeenCalled();
    });

    it('says when the camera does not open', async () => {
      await renderScreen();
      await scan();
      await act(async () => mockCamera.props!.onMountError());
      expect(screen.getByText(QR_TEXTS.broken)).toBeTruthy();
    });
  });

  it('loads the preview a moment after the 6th character is typed (upper-cased)', async () => {
    const { onPreview } = await renderScreen();
    await typeCode('sk3a2');
    await typeCode('sk3a26');
    expect(onPreview).not.toHaveBeenCalled();
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith('SK3A26'));
    expect(await screen.findByText('UNERG · Ingeniería de Sistemas')).toBeTruthy();
    expect(screen.getByText('Sistemas de Información III')).toBeTruthy();
    expect(screen.getByText('Sección 1 · Lapso 2026-II')).toBeTruthy();
    expect(screen.getByText('Docente: María Hernández')).toBeTruthy();
    expect(screen.getByText('2 mazos asignados · 1 evaluación programada')).toBeTruthy();
    expect(screen.getByText('Entras de inmediato')).toBeTruthy();
  });

  it('starts the preview from a code given by another screen', async () => {
    const { onPreview } = await renderScreen({ initialCode: 'SK3A26' });
    expect(onPreview).toHaveBeenCalledWith('SK3A26');
    expect(await screen.findByText('Sistemas de Información III')).toBeTruthy();
  });

  it('says the person is on the roster when an invited enrollment matches the section', async () => {
    const invited = {
      sectionId: 4,
      institutionId: 1,
      subjectName: 'Sistemas de Información III',
      sectionName: 'Sección 1',
      status: 'invited' as const,
    };
    await renderScreen({ user: { ...user, enrollments: [invited] } });
    await typeCode('SK3A26');
    expect(await screen.findByText('Estás en la lista de inscritos: entras de inmediato')).toBeTruthy();
  });

  it('says the request stays pending for approval sections', async () => {
    await renderScreen({
      onPreview: jest.fn(async () => ({ ...preview, outcome: 'pending' as const, deckCount: 1, assessmentCount: 0 })),
    });
    await typeCode('SK3A26');
    expect(await screen.findByText('Tu solicitud queda por confirmar')).toBeTruthy();
    expect(screen.getByText('1 mazo asignado · 0 evaluaciones programadas')).toBeTruthy();
  });

  it('rejects characters outside the code alphabet without calling the server (RNF-14)', async () => {
    const { onPreview } = await renderScreen();
    await typeCode('SK3AO6');
    expect(onPreview).not.toHaveBeenCalled();
    expect(screen.getByText('El código solo usa los números del 2 al 9 y letras sin I ni O.')).toBeTruthy();
  });

  it('Unirme without a full code says what is missing', async () => {
    const { onJoin } = await renderScreen();
    await typeCode('SK3');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(onJoin).not.toHaveBeenCalled();
    expect(screen.getByText('Escribe un código de 6 u 8 caracteres.')).toBeTruthy();
  });

  it('Unirme joins with the code and says the outcome', async () => {
    const { onJoin } = await renderScreen({ onJoin: jest.fn(async (): Promise<JoinOutcome> => 'pending') });
    await typeCode('SK3A26');
    await screen.findByText('Sistemas de Información III');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(onJoin).toHaveBeenCalledWith('SK3A26');
    expect(await screen.findByText('Tu solicitud quedó por confirmar. Tu profesor o la institución la revisará.')).toBeTruthy();
    // Sent: the code is not left there as if something were missing.
    expect(screen.getByLabelText('Código de tu sección o institución').props.value).toBe('');
  });

  it('an institution code is not cut, does not spend an attempt with its first 6 characters and opens Mis instituciones', async () => {
    const { onPreview, onInstitutionCode, onJoin } = await renderScreen();
    for (const code of ['K7M2P', 'K7M2P9', 'K7M2P9Q', 'K7M2P9QA']) await typeCode(code);
    expect(screen.getAllByTestId('code-box', { includeHiddenElements: true })).toHaveLength(8);
    expect(screen.getByText(INSTITUTION_CODE_HINT)).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, TYPING_PAUSE_MS + 50)));
    expect(onPreview).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(onInstitutionCode).toHaveBeenCalledWith('K7M2P9QA');
    expect(onJoin).not.toHaveBeenCalled();

    await typeCode(' k7m2-p9qa ');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(onInstitutionCode).toHaveBeenCalledTimes(2);
  });

  it('without a code it says who has it, and lets the person sign out when there is no other way', async () => {
    const onSignOut = jest.fn();
    await renderScreen({ onSignOut });
    expect(screen.getByRole('header', { name: '¿No tienes un código?' })).toBeTruthy();
    expect(screen.getByText(/^Pídeselo a tu profesor/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cerrar sesión' }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it('Unirme for a section the person already belongs to says so (CU-35 6b)', async () => {
    await renderScreen({ onJoin: jest.fn(async (): Promise<JoinOutcome> => 'already') });
    await typeCode('SK3A26');
    await screen.findByText('Sistemas de Información III');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(await screen.findByText('Ya perteneces a esta sección.')).toBeTruthy();
  });

  it('calls onJoined when the person enters right away', async () => {
    const onJoined = jest.fn();
    await renderScreen({ onJoined });
    await typeCode('SK3A26');
    await screen.findByText('Sistemas de Información III');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith('active'));
  });

  it.each([
    ['JOIN_CODE_NOT_FOUND', 404, 'No encontramos ese código. Revísalo e intenta de nuevo.'],
    ['JOIN_CODE_EXPIRED', 410, 'Ese código ya venció. Pide uno nuevo a tu institución.'],
    ['INSTITUTION_SUSPENDED', 403, 'Esta institución no está disponible por ahora.'],
    ['TOO_MANY_ATTEMPTS', 429, 'Demasiados intentos. Espera unos minutos.'],
  ])('shows the server message for %s on the preview (CU-35 3a)', async (code, status, message) => {
    await renderScreen({ onPreview: jest.fn(() => Promise.reject(new ApiError(status, code, message))) });
    await typeCode('SK3A26');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText('Sistemas de Información III')).toBeNull();
  });

  it('shows SECTION_FULL when joining', async () => {
    await renderScreen({
      onJoin: jest.fn(() => Promise.reject(new ApiError(409, 'SECTION_FULL', 'Esta sección ya no tiene cupo.'))),
    });
    await typeCode('SK3A26');
    await screen.findByText('Sistemas de Información III');
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme' }));
    expect(await screen.findByText('Esta sección ya no tiene cupo.')).toBeTruthy();
  });

  it('lists pending requests with "Por confirmar" once each, and says what to expect', async () => {
    const pending = {
      sectionId: 9,
      institutionId: 1,
      subjectName: 'Cálculo I',
      sectionName: 'Sección 2',
      status: 'pending' as const,
    };
    const active = { ...pending, sectionId: 10, subjectName: 'Física I', status: 'active' as const };
    const asks = (institutionId: number, institutionName: string, role: 'student' | 'teacher') =>
      ({ institutionId, institutionName, role, status: 'pending', areaId: null }) as const;
    // The institution of the section was asked for with it; the other one, with its own code.
    const memberships = [asks(1, 'UNERG', 'student'), asks(2, 'IUTAG', 'teacher')];
    await renderScreen({ user: { ...user, memberships, enrollments: [pending, active] } });
    expect(screen.getByText('Cálculo I · Sección 2')).toBeTruthy();
    expect(screen.getByText('IUTAG · Profesor')).toBeTruthy();
    expect(screen.getAllByText('Por confirmar')).toHaveLength(2);
    expect(screen.getByText(/podrás entrar con solo abrir Memora: no hace falta enviar el código otra vez/)).toBeTruthy();
    expect(screen.queryByText('¿No tienes un código?')).toBeNull();
    expect(screen.queryByText(/Física I/)).toBeNull();
    expect(screen.getByText('Si tienes el código de otra sección, puedes enviarlo también.')).toBeTruthy();
    // Without a section asked for, there is no «otra».
    await screen.unmount();
    await renderScreen({ user: { ...user, memberships: [asks(2, 'IUTAG', 'teacher')] } });
    expect(screen.getByText('Si tienes el código de una sección, puedes enviarlo también.')).toBeTruthy();
  });
});
