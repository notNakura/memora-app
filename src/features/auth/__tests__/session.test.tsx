import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ApiError, type AuthApi, type MembershipRole, type Session, type User } from '../../../services/api/client';
import type { ActiveInstitutionStore } from '../../../services/activeInstitutionStore';
import type { OnboardingApi } from '../../../services/api/onboarding';
import type { SignupChoice, SignupChoiceStore } from '../../../services/signupChoiceStore';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { createSavedUserStore, type SavedUserStore } from '../../../services/savedUserStore';
import type { TokenStore } from '../../../services/tokenStore';
import { SessionProvider, useSession } from '../session';

jest.mock('expo-secure-store', () => ({}));

const verifiedUser: User = {
  id: 7,
  email: 'ana@unerg.edu.ve',
  emailVerified: true,
  profileComplete: true,
  nationalId: 'V-27123456',
  firstNames: 'Ana',
  lastNames: 'Torres',
  birthDate: null,
  sex: null,
  onboardingCompleted: false,
  memberships: [],
};
const newUser: User = {
  ...verifiedUser,
  emailVerified: false,
  profileComplete: false,
  nationalId: null,
  firstNames: null,
  lastNames: null,
};
const session = (refreshToken: string, user: User = verifiedUser, accessToken = 'access'): Session => ({
  user,
  accessToken,
  refreshToken,
});

function memoryStore(initial: string | null = null): TokenStore & { value: string | null } {
  const store = {
    value: initial,
    get: async () => store.value,
    set: async (t: string) => {
      store.value = t;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

function memoryChoice(initial: SignupChoice | null = null): SignupChoiceStore & { value: SignupChoice | null } {
  const store = {
    value: initial,
    get: async () => store.value,
    set: async (c: SignupChoice) => {
      store.value = c;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

function fakeApi(overrides: Partial<AuthApi> = {}): AuthApi {
  return {
    login: jest.fn(async () => session('refresh-login')),
    register: jest.fn(async () => session('refresh-register', newUser, 'access-register')),
    verifyEmail: jest.fn(async () => session('refresh-verified', { ...newUser, emailVerified: true }, 'access-verified')),
    resendCode: jest.fn(async () => undefined),
    updateProfile: jest.fn(async () => session('refresh-profile', verifiedUser, 'access-profile')),
    forgotPassword: jest.fn(async () => undefined),
    resetPassword: jest.fn(async () => undefined),
    refresh: jest.fn(async () => session('refresh-rotated')),
    me: jest.fn(async () => ({ user: verifiedUser })),
    ...overrides,
  };
}

let ctx: ReturnType<typeof useSession>;
function Probe() {
  ctx = useSession();
  const who = ctx.status === 'signedIn' ? `in:${ctx.user?.email}:${ctx.user?.emailVerified ? 'v' : 'nv'}` : ctx.status;
  return <Text>{who}</Text>;
}

/** The encrypted storage of the phone, shared by the launches of a test. */
function phone() {
  const items = new Map<string, string>();
  const users = createSavedUserStore((key) => ({
    get: async () => items.get(key) ?? null,
    set: async (value) => void items.set(key, value),
    clear: async () => void items.delete(key),
  }));
  return { items, users };
}

const mount = (api: AuthApi, store: TokenStore, choices: SignupChoiceStore = memoryChoice(), users: SavedUserStore = phone().users) =>
  render(
    <SessionProvider api={api} store={store} choiceStore={choices} userStore={users}>
      <Probe />
    </SessionProvider>,
  );

describe('a session that ends by itself is told apart from signing out', () => {
  const expired = () => new ApiError(401, 'SESSION_EXPIRED', 'x');

  it('while the app is open, with whose it was, until someone signs in', async () => {
    const api = fakeApi();
    await mount(api, memoryStore('refresh-1'));
    await screen.findByText('in:ana@unerg.edu.ve:v');
    (api.refresh as jest.Mock).mockRejectedValue(expired());
    await act(async () => void (await ctx.withAccess(async () => { throw expired(); }).catch(() => undefined)));
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(ctx.ended).toEqual({ userId: 7 });
    await act(() => ctx.signIn('ana@unerg.edu.ve', 'clave'));
    expect(ctx.ended).toBeNull();
    await act(() => ctx.signOut());
    expect(ctx.ended).toBeNull();
  });

  it('when the app opens; without connection it did not end', async () => {
    const view = await mount(fakeApi({ refresh: jest.fn(async () => { throw expired(); }) }), memoryStore('refresh-1'));
    await screen.findByText('signedOut');
    expect(ctx.ended).toEqual({ userId: null });
    await view.unmount();
    await mount(fakeApi({ refresh: jest.fn(async () => { throw new ApiError(0, 'NETWORK', 'x'); }) }), memoryStore('refresh-1'));
    await screen.findByText('signedOut');
    expect(ctx.ended).toBeNull();
  });
});

describe('who the person is, read again after a sync', () => {
  const inSection: User = { ...verifiedUser, memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null }] };
  const inside = async (api: AuthApi) => {
    await mount(api, memoryStore('refresh-1'));
    await screen.findByText('in:ana@unerg.edu.ve:v');
  };

  it('shows that they were let in, and changes nothing when all is the same or the server does not answer', async () => {
    const api = fakeApi();
    await inside(api);
    const before = ctx.user;
    await act(() => ctx.refreshUser());
    (api.me as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x'));
    await act(() => ctx.refreshUser());
    expect(ctx.user).toBe(before);
    (api.me as jest.Mock).mockResolvedValue({ user: inSection });
    await act(() => ctx.refreshUser());
    expect(ctx.user?.memberships).toHaveLength(1);
  });

  it('an answer older than what was just saved is ignored', async () => {
    let answer: (r: { user: User }) => void = () => undefined;
    await inside(fakeApi({ me: jest.fn(() => new Promise<{ user: User }>((resolve) => (answer = resolve))) }));
    let reading: Promise<void> = Promise.resolve();
    await act(async () => void (reading = ctx.refreshUser()));
    await act(() => ctx.applyUser({ ...inSection, firstNames: 'Ana María' }));
    await act(async () => answer({ user: verifiedUser }));
    await act(() => reading);
    expect(ctx.user?.firstNames).toBe('Ana María');
  });
});

describe('changing the password from Ajustes', () => {
  const other: User = { ...verifiedUser, id: 8, email: 'luis@unerg.edu.ve' };
  /** Ana is inside; `reset` and `login` answer when the test says. */
  async function inside() {
    let reset: () => void = () => undefined;
    let login: (s: Session) => void = () => undefined;
    const api = fakeApi({ resetPassword: jest.fn(() => new Promise<void>((resolve) => (reset = resolve))) });
    const store = memoryStore('refresh-1');
    await mount(api, store);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    (api.login as jest.Mock).mockImplementation(() => new Promise<Session>((resolve) => (login = resolve)));
    let changing: Promise<void> = Promise.resolve();
    await act(async () => void (changing = ctx.changePassword('482015', 'clave-nueva')));
    const settle = (answer: () => void) => act(async () => answer());
    return { api, store, reset: () => settle(() => reset()), login: (s: Session) => settle(() => login(s)), done: () => act(() => changing) };
  }

  it('signs in again with the new one, because the change ended every session', async () => {
    const { api, store, reset, login, done } = await inside();
    await reset();
    expect(api.login).toHaveBeenCalledWith('ana@unerg.edu.ve', 'clave-nueva');
    await login(session('refresh-new'));
    await done();
    expect(store.value).toBe('refresh-new');
  });

  it('signing out while the password is saved does not open the account again', async () => {
    const { api, store, reset, done } = await inside();
    await act(() => ctx.signOut());
    await reset();
    await done();
    expect(api.login).not.toHaveBeenCalled();
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(store.value).toBeNull();
  });

  it('nor does an answer that arrives when someone else is inside', async () => {
    const { api, store, reset, login, done } = await inside();
    await reset();
    await act(() => ctx.signOut());
    (api.register as jest.Mock).mockResolvedValue(session('refresh-luis', other));
    await act(() => ctx.register('luis@unerg.edu.ve', 'clave', 'student'));
    await login(session('refresh-new'));
    await done();
    expect(screen.getByText('in:luis@unerg.edu.ve:v')).toBeTruthy();
    expect(store.value).toBe('refresh-luis');
  });

  it('it is changed even if signing in again fails; a wrong code is told', async () => {
    const api = fakeApi();
    await mount(api, memoryStore('refresh-1'));
    await screen.findByText('in:ana@unerg.edu.ve:v');
    (api.login as jest.Mock).mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
    await act(() => ctx.changePassword('482015', 'clave-nueva'));
    const wrong = new ApiError(400, 'CODE_INVALID', 'x');
    (api.resetPassword as jest.Mock).mockRejectedValue(wrong);
    let failed: unknown;
    await act(async () => void (await ctx.changePassword('000000', 'clave-nueva').catch((e: unknown) => (failed = e))));
    expect(failed).toBe(wrong);
  });
});

describe('opening the application again', () => {
  const failing = (err: Error) => fakeApi({ refresh: jest.fn(() => Promise.reject(err)) });
  const offline = new ApiError(0, 'NETWORK', 'x');
  /** Someone signed in on this phone and closed the application. */
  async function closed() {
    const { items, users } = phone();
    const store = memoryStore();
    const view = await mount(fakeApi(), store, undefined, users);
    await screen.findByText('signedOut');
    await act(() => ctx.signIn('ana@unerg.edu.ve', 'clave'));
    await view.unmount();
    return { items, users, store, open: (api: AuthApi) => mount(api, store, undefined, users) };
  }

  it.each([
    ['without a connection', offline],
    ['with the server failing', new ApiError(503, 'INTERNAL', 'x')],
    ['with too many requests', new ApiError(429, 'TOO_MANY_ATTEMPTS', 'x')],
    ['in a network that asks to sign in', new ApiError(403, 'UNKNOWN', 'x')],
  ])('%s the person is still inside, and the session is renewed when it can', async (_, err) => {
    const { store, open } = await closed();
    const api = failing(err);
    await open(api);
    expect(await screen.findByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    let failed: unknown;
    await act(async () => void (await ctx.withAccess(async (token) => token).catch((e: unknown) => (failed = e))));
    expect(failed).toBe(err);
    expect(screen.getByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    expect(store.value).toBe('refresh-login');

    (api.refresh as jest.Mock).mockResolvedValue(session('refresh-2', { ...verifiedUser, email: 'nueva@unerg.edu.ve' }, 'access-2'));
    let token = '';
    await act(async () => void (token = await ctx.withAccess(async (t) => t)));
    expect(token).toBe('access-2');
    expect(screen.getByText('in:nueva@unerg.edu.ve:v')).toBeTruthy();
    expect(store.value).toBe('refresh-2');
  });

  it('opens before the server answers, and everyone waits for the same renewal', async () => {
    const { open } = await closed();
    let answer: (s: Session) => void = () => undefined;
    const api = fakeApi({ refresh: jest.fn(() => new Promise<Session>((resolve) => (answer = resolve))) });
    await open(api);
    expect(await screen.findByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    const calls = Promise.all([1, 2, 3].map(() => ctx.withAccess(async (token) => token)));
    await act(async () => answer(session('refresh-2', verifiedUser, 'access-2')));
    expect(await calls).toEqual(['access-2', 'access-2', 'access-2']);
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([[new ApiError(401, 'SESSION_EXPIRED', 'x')], [new ApiError(403, 'ACCOUNT_DISABLED', 'x')]])('ends it when the server says so (%p)', async (err) => {
    const { items, store, open } = await closed();
    await open(failing(err));
    expect(await screen.findByText('signedOut')).toBeTruthy();
    expect(ctx.ended).toEqual({ userId: 7 });
    expect(store.value).toBeNull();
    expect([...items]).toEqual([]);
  });

  it('blocking the account ends it at the first answer that says so, and not when it is about someone else', async () => {
    const { items, users } = phone();
    const store = memoryStore('refresh-1');
    const api = fakeApi();
    await mount(api, store, undefined, users);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    const answer = (status: number, code: string) => act(async () => void (await ctx.withAccess(() => Promise.reject(new ApiError(status, code, 'x'))).catch(() => undefined)));
    await answer(403, 'FORBIDDEN');
    await answer(409, 'ACCOUNT_DISABLED');
    expect(screen.getByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    await answer(403, 'ACCOUNT_DISABLED');
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(ctx.ended).toEqual({ userId: 7 });
    expect(store.value).toBeNull();
    expect([...items]).toEqual([]);
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  it('signing out leaves nothing of the person to open with', async () => {
    const { items, open } = await closed();
    const view = await open(failing(offline));
    await screen.findByText('in:ana@unerg.edu.ve:v');
    expect(items.size).toBeGreaterThan(0);
    await act(() => ctx.signOut());
    expect([...items]).toEqual([]);
    await view.unmount();
    await open(failing(offline));
    expect(await screen.findByText('signedOut')).toBeTruthy();
  });
});

describe('SessionProvider', () => {
  it('starts signed out when no token is saved', async () => {
    await mount(fakeApi(), memoryStore());
    expect(await screen.findByText('signedOut')).toBeTruthy();
  });

  it('restores the session from the saved refresh token and stores the new one', async () => {
    const store = memoryStore('refresh-1');
    const api = fakeApi();
    await mount(api, store, memoryChoice('teacher'));
    expect(await screen.findByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    expect(api.refresh).toHaveBeenCalledWith('refresh-1');
    expect(store.value).toBe('refresh-rotated');
    expect(ctx.signupChoice).toBe('teacher');
  });

  it('applyUser replaces the signed-in user with the one a route returned (profile, preferences)', async () => {
    await mount(fakeApi(), memoryStore('refresh-1'));
    expect(await screen.findByText('in:ana@unerg.edu.ve:v')).toBeTruthy();
    const current = ctx.status === 'signedIn' ? ctx.user! : null;
    await act(() => ctx.applyUser({ ...current!, email: 'ana.nueva@unerg.edu.ve' }));
    expect(await screen.findByText('in:ana.nueva@unerg.edu.ve:v')).toBeTruthy();
  });

  it('forgets a token the server rejects (expired or account disabled)', async () => {
    const store = memoryStore('refresh-1');
    await mount(fakeApi({ refresh: jest.fn(() => Promise.reject(new ApiError(403, 'ACCOUNT_DISABLED', 'x'))) }), store);
    expect(await screen.findByText('signedOut')).toBeTruthy();
    expect(store.value).toBeNull();
  });

  it('keeps the token when the phone is offline', async () => {
    const store = memoryStore('refresh-1');
    await mount(fakeApi({ refresh: jest.fn(() => Promise.reject(new ApiError(0, 'NETWORK', 'x'))) }), store);
    expect(await screen.findByText('signedOut')).toBeTruthy();
    expect(store.value).toBe('refresh-1');
  });

  it('register saves the choice on the phone, sends only email and password and starts an unverified session', async () => {
    const store = memoryStore();
    const choices = memoryChoice();
    const api = fakeApi();
    await mount(api, store, choices);
    await screen.findByText('signedOut');

    await act(() => ctx.register(' ana@unerg.edu.ve ', 'clave-segura', 'teacher'));

    expect(api.register).toHaveBeenCalledWith({ email: 'ana@unerg.edu.ve', password: 'clave-segura' });
    expect(choices.value).toBe('teacher');
    expect(ctx.signupChoice).toBe('teacher');
    expect(store.value).toBe('refresh-register');
    expect(screen.getByText('in:ana@unerg.edu.ve:nv')).toBeTruthy();
  });

  it('verifyEmail, resendCode and completeProfile use the access token in memory and keep the newest refresh token', async () => {
    const store = memoryStore();
    const api = fakeApi();
    await mount(api, store);
    await screen.findByText('signedOut');
    await act(() => ctx.register('ana@unerg.edu.ve', 'clave-segura', 'student'));

    await act(() => ctx.resendCode());
    expect(api.resendCode).toHaveBeenCalledWith('access-register');

    await act(() => ctx.verifyEmail('482015'));
    expect(api.verifyEmail).toHaveBeenCalledWith('access-register', '482015');
    expect(store.value).toBe('refresh-verified');
    expect(screen.getByText('in:ana@unerg.edu.ve:v')).toBeTruthy();

    const profile = { nationalId: 'V-27123456', firstNames: 'Ana', lastNames: 'Torres', birthDate: null, sex: null };
    await act(() => ctx.completeProfile(profile));
    expect(api.updateProfile).toHaveBeenCalledWith('access-verified', profile);
    expect(store.value).toBe('refresh-profile');
    expect(ctx.user?.profileComplete).toBe(true);
  });

  it('renews an expired access token once and retries', async () => {
    const store = memoryStore('refresh-1');
    const verifyEmail = jest
      .fn()
      .mockRejectedValueOnce(new ApiError(401, 'SESSION_EXPIRED', 'x'))
      .mockResolvedValueOnce(session('refresh-verified'));
    const api = fakeApi({ refresh: jest.fn(async () => session('refresh-2', newUser, 'access-2')), verifyEmail });
    await mount(api, store);
    await screen.findByText('in:ana@unerg.edu.ve:nv');

    await act(() => ctx.verifyEmail('482015'));

    expect(verifyEmail).toHaveBeenNthCalledWith(2, 'access-2', '482015');
    expect(store.value).toBe('refresh-verified');
  });

  it('a call of the previous account never uses the session of the next one, nor closes or reopens a session', async () => {
    const store = memoryStore('refresh-ana');
    const luis: User = { ...verifiedUser, id: 8, email: 'luis@unerg.edu.ve' };
    const api = fakeApi({ login: jest.fn(async () => session('refresh-luis', luis, 'access-luis')) });
    await mount(api, store);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    const expired = new ApiError(401, 'SESSION_EXPIRED', 'x');

    // The token of Ana expires in the middle of a call, and Luis signs in before the answer.
    let answer: (err: Error) => void = () => undefined;
    const call = jest.fn((_token: string) => new Promise<void>((_, reject) => (answer = reject)));
    const pending = ctx.withAccess(call);
    await act(() => ctx.signOut());
    await act(() => ctx.signIn('luis@unerg.edu.ve', 'clave-segura'));
    answer(expired);
    await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(call.mock.calls).toEqual([['access']]);
    expect(api.refresh).toHaveBeenCalledTimes(1);
    expect(store.value).toBe('refresh-luis');

    // The sync of Ana asks for her session by name.
    await expect(ctx.withAccess(call, verifiedUser.id)).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(call).toHaveBeenCalledTimes(1);
    await expect(ctx.withAccess(async (token) => token, luis.id)).resolves.toBe('access-luis');

    // Luis signs out while his token is being renewed.
    let renew: (s: Session) => void = () => undefined;
    (api.refresh as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (renew = resolve)));
    const renewing = ctx.withAccess(() => Promise.reject(expired));
    await act(async () => undefined);
    await act(() => ctx.signOut());
    renew(session('refresh-luis-2', luis, 'access-luis-2'));
    await expect(act(() => renewing)).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(store.value).toBeNull();
  });

  it('clears the stored choice once the user has an active membership', async () => {
    const choices = memoryChoice('student');
    const member = {
      ...verifiedUser,
      memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student' as const, status: 'active' as const, areaId: null }],
    };
    await mount(fakeApi({ refresh: jest.fn(async () => session('refresh-2', member)) }), memoryStore('refresh-1'), choices);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    expect(choices.value).toBeNull();
    expect(ctx.signupChoice).toBeNull();
  });

  it('signIn starts a session; signOut deletes the token from the device', async () => {
    const store = memoryStore();
    const api = fakeApi();
    await mount(api, store);
    await screen.findByText('signedOut');

    await act(() => ctx.signIn(' ana@unerg.edu.ve ', 'clave-segura'));
    expect(api.login).toHaveBeenCalledWith('ana@unerg.edu.ve', 'clave-segura');
    expect(store.value).toBe('refresh-login');

    await act(() => ctx.signOut());
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(store.value).toBeNull();
    expect(ctx.lastEmail).toBeNull();
  });

  it('signOut keeping the email remembers it and the choice for step 1 (Cambiar correo)', async () => {
    const store = memoryStore();
    await mount(fakeApi(), store);
    await screen.findByText('signedOut');
    await act(() => ctx.register('ana@unerg.edu.ve', 'clave-segura', 'teacher'));

    await act(() => ctx.signOut({ keepEmail: true }));

    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(store.value).toBeNull();
    expect(ctx.lastEmail).toBe('ana@unerg.edu.ve');
    expect(ctx.signupChoice).toBe('teacher');
  });
});

// Every onboarding route refreshes the stored user from the response's `user`.
describe('SessionProvider · onboarding and joining', () => {
  const adminMembership = {
    institutionId: 3,
    institutionName: 'UNERG',
    role: 'institution_admin' as const,
    status: 'active' as const,
    areaId: null,
  };
  const section = {
    code: 'SK3A26',
    institutionName: 'UNERG',
    areaName: 'Ingeniería de Sistemas',
    subjectName: 'Sistemas de Información III',
    sectionName: 'Sección 1',
    termName: '2026-II',
    teacherName: 'María Hernández',
    deckCount: 2,
    assessmentCount: 1,
    outcome: 'active' as const,
  };

  function fakeOnboarding(overrides: Partial<OnboardingApi> = {}): OnboardingApi {
    return {
      completeOnboarding: jest.fn(async () => ({ user: { ...verifiedUser, onboardingCompleted: true } })),
      sectionByCode: jest.fn(async () => ({ section })),
      joinSection: jest.fn(async () => ({ result: 'pending' as const, user: { ...verifiedUser, firstNames: 'Pendiente' } })),
      institutionByCode: jest.fn(async () => ({
        institution: { code: 'K7M2P9QA', name: 'UNERG', type: 'university' as const, outcome: 'pending' as const },
      })),
      joinInstitution: jest.fn(async () => ({ result: 'active' as const, user: { ...verifiedUser, memberships: [adminMembership] } })),
      registerInstitution: jest.fn(async () => ({
        institution: { id: 3, name: 'UNERG', type: 'university' as const, joinCode: 'K7M2P9QA' },
        user: { ...verifiedUser, memberships: [adminMembership] },
      })),
      ...overrides,
    };
  }

  function memoryActive(
    initial: number | null = null,
    initialRole: MembershipRole | null = null,
  ): ActiveInstitutionStore & { value: number | null; role: MembershipRole | null } {
    const store = {
      value: initial,
      role: initialRole,
      get: async () => store.value,
      getRole: async () => store.role,
      set: async (id: number | null, role?: MembershipRole | null) => {
        store.value = id;
        store.role = role ?? null;
      },
      clear: async () => {
        store.value = null;
        store.role = null;
      },
    };
    return store;
  }

  const mountWith = (onboarding: OnboardingApi, choices = memoryChoice(), active = memoryActive()) =>
    render(
      <SessionProvider
        api={fakeApi()}
        store={memoryStore('refresh-1')}
        choiceStore={choices}
        onboardingApi={onboarding}
        activeStore={active}
      >
        <Probe />
      </SessionProvider>,
    );

  it('completeOnboarding sends PATCH /me with the access token and keeps the returned user', async () => {
    const onboarding = fakeOnboarding();
    await mountWith(onboarding);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    await act(() => ctx.completeOnboarding());

    expect(onboarding.completeOnboarding).toHaveBeenCalledWith('access');
    expect(ctx.user?.onboardingCompleted).toBe(true);
  });

  it('previewSection returns the preview; joinSection returns the result and refreshes the user', async () => {
    const onboarding = fakeOnboarding();
    await mountWith(onboarding);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    let preview: unknown;
    await act(async () => {
      preview = await ctx.previewSection('SK3A26');
    });
    expect(preview).toEqual(section);
    expect(onboarding.sectionByCode).toHaveBeenCalledWith('access', 'SK3A26');

    let result: unknown;
    await act(async () => {
      result = await ctx.joinSection('SK3A26');
    });
    expect(result).toBe('pending');
    expect(onboarding.joinSection).toHaveBeenCalledWith('access', 'SK3A26');
    expect(ctx.user?.firstNames).toBe('Pendiente');
  });

  it('joinInstitution sends the role; an active membership clears the stored signup choice', async () => {
    const onboarding = fakeOnboarding();
    const choices = memoryChoice('teacher');
    await mountWith(onboarding, choices);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    let result: unknown;
    await act(async () => {
      result = await ctx.joinInstitution('K7M2P9QA', 'teacher');
    });

    expect(result).toBe('active');
    expect(onboarding.joinInstitution).toHaveBeenCalledWith('access', 'K7M2P9QA', 'teacher');
    expect(ctx.user?.memberships).toEqual([adminMembership]);
    expect(choices.value).toBeNull();
    expect(ctx.signupChoice).toBeNull();
  });

  it('chooseSignup changes the stored choice; asking to join drops the one of registering an institution', async () => {
    const choices = memoryChoice('institution');
    await mountWith(fakeOnboarding(), choices);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    await act(async () => void (await ctx.joinSection('SK3A26')));
    expect(choices.value).toBe('student');
    expect(ctx.signupChoice).toBe('student');

    await act(() => ctx.chooseSignup('teacher'));
    expect(choices.value).toBe('teacher');
    await act(async () => void (await ctx.joinSection('SK3A26')));
    expect(ctx.signupChoice).toBe('teacher');
  });

  it('registerInstitution posts the input, refreshes the user and makes the new institution active', async () => {
    const onboarding = fakeOnboarding();
    const active = memoryActive();
    await mountWith(onboarding, memoryChoice('institution'), active);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    await act(async () => {
      await ctx.registerInstitution({ name: 'UNERG', type: 'university', confirmDuplicate: true });
    });

    expect(onboarding.registerInstitution).toHaveBeenCalledWith('access', {
      name: 'UNERG',
      type: 'university',
      confirmDuplicate: true,
    });
    expect(ctx.user?.memberships).toEqual([adminMembership]);
    expect(active.value).toBe(3);
    expect(ctx.activeInstitutionId).toBe(3);
  });

  it('loads the stored active institution and saves a new choice on the phone', async () => {
    const active = memoryActive(5);
    await mountWith(fakeOnboarding(), memoryChoice(), active);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    expect(ctx.activeInstitutionId).toBe(5);

    await act(() => ctx.setActiveInstitution(3));

    expect(active.value).toBe(3);
    expect(ctx.activeInstitutionId).toBe(3);
  });

  it('loads the stored active role and saves a role chosen with the institution', async () => {
    const active = memoryActive(5, 'teacher');
    await mountWith(fakeOnboarding(), memoryChoice(), active);
    await screen.findByText('in:ana@unerg.edu.ve:v');
    expect(ctx.activeRole).toBe('teacher');

    await act(() => ctx.setActiveInstitution(3, 'institution_admin'));
    expect(active.value).toBe(3);
    expect(active.role).toBe('institution_admin');
    expect(ctx.activeInstitutionId).toBe(3);
    expect(ctx.activeRole).toBe('institution_admin');

    await act(() => ctx.setActiveInstitution(4));
    expect(active.role).toBeNull();
    expect(ctx.activeRole).toBeNull();
  });

  it('studying on their own is kept on the phone, and is not left to who enters next after the session ended', async () => {
    const active = memoryActive(5, 'teacher');
    const teacher: User = { ...verifiedUser, memberships: [{ institutionId: 5, institutionName: 'UNERG', role: 'teacher', status: 'active', areaId: null }] };
    const api = fakeApi({ refresh: jest.fn(async () => session('refresh-t', teacher)), login: jest.fn(async () => session('refresh-t', teacher)) });
    await render(
      <SessionProvider api={api} store={memoryStore('refresh-1')} choiceStore={memoryChoice()} onboardingApi={fakeOnboarding()} activeStore={active}>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText('in:ana@unerg.edu.ve:v');
    await act(() => ctx.studyOnTheirOwn());
    expect(active).toMatchObject({ value: null, role: 'student' });
    expect(ctx).toMatchObject({ activeInstitutionId: null, activeRole: 'student' });

    await act(() => ctx.signIn('otra@unerg.edu.ve', 'clave-12345'));
    expect(active).toMatchObject({ value: null, role: null });
    expect(ctx.activeRole).toBeNull();
  });

  it('who studied on their own while waiting goes on to the screens of their role once confirmed', async () => {
    const as = (status: 'pending' | 'active'): User => ({ ...verifiedUser, memberships: [{ institutionId: 5, institutionName: 'UNERG', role: 'teacher', status, areaId: null }] });
    const active = memoryActive();
    const api = fakeApi({ refresh: jest.fn(async () => session('refresh-t', as('pending'))) });
    await render(
      <SessionProvider api={api} store={memoryStore('refresh-1')} choiceStore={memoryChoice()} onboardingApi={fakeOnboarding()} activeStore={active}>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText('in:ana@unerg.edu.ve:v');
    await act(() => ctx.studyOnTheirOwn());
    await act(() => ctx.applyUser(as('pending')));
    expect(active).toMatchObject({ value: null, role: 'student' });

    await act(() => ctx.applyUser(as('active')));
    expect(active).toMatchObject({ value: null, role: null });
    expect(ctx.activeRole).toBeNull();
  });

  it('signing out forgets the active institution and role', async () => {
    const active = memoryActive(5, 'teacher');
    await mountWith(fakeOnboarding(), memoryChoice(), active);
    await screen.findByText('in:ana@unerg.edu.ve:v');

    await act(() => ctx.signOut());

    expect(active.value).toBeNull();
    expect(active.role).toBeNull();
    expect(ctx.activeInstitutionId).toBeNull();
    expect(ctx.activeRole).toBeNull();
  });

  describe('sync after joining (CU-04)', () => {
    const joined = { ...verifiedUser, memberships: [adminMembership] };
    let run: jest.Mock<Promise<unknown>, []>;
    let unregister: () => void;
    beforeEach(() => {
      run = jest.fn(async () => undefined);
      unregister = registerSyncRunner(run);
    });
    afterEach(() => unregister());

    it('entering a section or an institution syncs right away', async () => {
      await mountWith(fakeOnboarding({ joinSection: jest.fn(async () => ({ result: 'active' as const, user: joined })) }));
      await screen.findByText('in:ana@unerg.edu.ve:v');

      await act(async () => void (await ctx.joinSection('SK3A26')));
      expect(run).toHaveBeenCalledTimes(1);
      await act(async () => void (await ctx.joinInstitution('K7M2P9QA', 'teacher')));
      expect(run).toHaveBeenCalledTimes(2);
      await act(async () => void (await ctx.registerInstitution({ name: 'UNERG', type: 'university' })));
      expect(run).toHaveBeenCalledTimes(3);
    });

    it('a request left to confirm does not sync', async () => {
      await mountWith(fakeOnboarding());
      await screen.findByText('in:ana@unerg.edu.ve:v');
      await act(async () => void (await ctx.joinSection('SK3A26')));
      expect(run).not.toHaveBeenCalled();
    });

    it('neither a failed sync nor one that never ends affects the join', async () => {
      await mountWith(fakeOnboarding({ joinSection: jest.fn(async () => ({ result: 'active' as const, user: joined })) }));
      await screen.findByText('in:ana@unerg.edu.ve:v');
      run.mockRejectedValueOnce(new Error('sin red')).mockReturnValueOnce(new Promise(() => undefined));

      for (let i = 0; i < 2; i += 1) {
        let result: unknown;
        await act(async () => {
          result = await ctx.joinSection('SK3A26');
        });
        expect(result).toBe('active');
        expect(ctx.user?.memberships).toEqual([adminMembership]);
      }
    });
  });

  it('passes server errors through unchanged', async () => {
    const err = new ApiError(404, 'JOIN_CODE_NOT_FOUND', 'No encontramos ese código. Revísalo e intenta de nuevo.');
    await mountWith(fakeOnboarding({ joinSection: jest.fn(() => Promise.reject(err)) }));
    await screen.findByText('in:ana@unerg.edu.ve:v');

    await expect(act(() => ctx.joinSection('ZZZZZZ'))).rejects.toBe(err);
    expect(ctx.user?.email).toBe('ana@unerg.edu.ve');
  });
});
