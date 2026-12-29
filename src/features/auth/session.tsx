// Session state for the whole app. The access token lives only in memory; the refresh token
// is persisted so the user stays signed in, and with it who the person is, so the application opens without a connection.
// Signing out deletes both from the device.
// The signup choice (student/teacher/institution) is kept only on the phone until the user has an active
// membership. The active institution (screen 22) is also kept only on the phone, with the role chosen
// there when that institution gives the person several roles.
// Onboarding routes (guide, joining, registering an institution) refresh the user from each response's `user`.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  activeInstitutionStore as defaultActiveStore,
  type ActiveInstitutionStore,
} from '../../services/activeInstitutionStore';
import {
  ApiError,
  authApi,
  type AuthApi,
  type MembershipRole,
  type ProfileInput,
  type Session,
  type User,
} from '../../services/api/client';
import {
  onboardingApi as defaultOnboardingApi,
  type InstitutionPreview,
  type JoinOutcome,
  type JoinRole,
  type OnboardingApi,
  type RegisteredInstitution,
  type RegisterInstitutionInput,
  type SectionPreview,
} from '../../services/api/onboarding';
import {
  signupChoiceStore as defaultChoiceStore,
  type SignupChoice,
  type SignupChoiceStore,
} from '../../services/signupChoiceStore';
import { savedUserStore as defaultUserStore, type SavedUserStore } from '../../services/savedUserStore';
import { requestSync } from '../../services/sync/requestSync';
import { tokenStore as defaultTokenStore, type TokenStore } from '../../services/tokenStore';
import { hasActiveMembership, isOnTheirOwn } from './startRoute';

type SessionState =
  | { status: 'loading'; user: null }
  | { status: 'signedOut'; user: null }
  | { status: 'signedIn'; user: User };

type SessionContextValue = SessionState & {
  /**
   * Calls the API with the access token, renewing it once on 401. It never uses the token of another person: with
   * `userId` (the sync engine) the call is only made in their session; without it, in the session that asked.
   */
  withAccess<T>(call: (token: string) => Promise<T>, userId?: number): Promise<T>;
  /** Keeps the user a route returned (preferences, leaving a section…) as the signed-in user. */
  applyUser(user: User): Promise<void>;
  /** Choice saved in step 1 on this phone, or null. */
  signupChoice: SignupChoice | null;
  /** Changes that choice: the start screen follows it. */
  chooseSignup(choice: SignupChoice): Promise<void>;
  /**
   * The session ended by itself (expired or revoked) and nobody has signed in since; null otherwise. `userId` is null when
   * it had already ended when the app opened and the phone did not know whose it was.
   */
  ended: { userId: number | null } | null;
  /** Email to prefill in step 1 after "Cambiar correo". */
  lastEmail: string | null;
  register(email: string, password: string, choice: SignupChoice): Promise<void>;
  verifyEmail(code: string): Promise<void>;
  resendCode(): Promise<void>;
  completeProfile(data: ProfileInput): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  /** Password recovery (RF-36). Neither the code nor the password is kept by the session. */
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(email: string, code: string, password: string): Promise<void>;
  /** Of the signed-in person, with a code sent to their email. Rejects only when the password did not change. */
  changePassword(code: string, password: string): Promise<void>;
  /** Reads again who the person is, whose roles and sections others can change. Without a connection nothing changes. */
  refreshUser(): Promise<void>;
  signOut(options?: { keepEmail?: boolean }): Promise<void>;
  /** Institution chosen on screen 22, or null (the widest role decides). */
  activeInstitutionId: number | null;
  /** Role chosen on screen 22 for the active institution, or null (the widest role decides). */
  activeRole: MembershipRole | null;
  /** Makes the institution active; `role` picks one of its roles (one row per role on screen 22). */
  setActiveInstitution(institutionId: number, role?: MembershipRole): Promise<void>;
  /** Opens the student's screens without an institution, to study with their own decks (see isOnTheirOwn). */
  studyOnTheirOwn(): Promise<void>;
  /** Finishing or skipping the guide (screen 4, RF-53). */
  completeOnboarding(): Promise<void>;
  previewSection(code: string): Promise<SectionPreview>;
  joinSection(code: string): Promise<JoinOutcome>;
  previewInstitution(code: string, role: JoinRole): Promise<InstitutionPreview>;
  joinInstitution(code: string, role: JoinRole): Promise<JoinOutcome>;
  /** Registers an institution (screen 33) and makes it the active one. */
  registerInstitution(input: RegisterInstitutionInput): Promise<RegisteredInstitution>;
};

/** Phone-only preferences must never break the session: a failing store (sync or async) is ignored. */
const quietly = <T,>(call: () => Promise<T>, fallback: T): Promise<T> =>
  Promise.resolve()
    .then(call)
    .catch(() => fallback);

/** Downloads the decks and sections just joined (CU-04). Not awaited: the person is already in, whatever happens to it. */
const syncIfInside = (outcome: JoinOutcome) => {
  if (outcome !== 'pending') void requestSync();
};

/**
 * Whether the server says that the session is over (expired, revoked, disabled), and not that it could not answer: a 5xx,
 * too many requests, or a page of the network that asks to sign in.
 */
const isSessionOver = (err: unknown) => err instanceof ApiError && err.code !== 'UNKNOWN' && [400, 401, 403].includes(err.status);

const sessionChanged = () => new ApiError(401, 'SESSION_CHANGED', 'La sesión cambió. Intenta de nuevo.');

const SessionContext = createContext<SessionContextValue | null>(null);

type Props = {
  children: ReactNode;
  api?: AuthApi;
  store?: TokenStore;
  userStore?: SavedUserStore;
  choiceStore?: SignupChoiceStore;
  onboardingApi?: OnboardingApi;
  activeStore?: ActiveInstitutionStore;
};

export function SessionProvider({
  children,
  api = authApi,
  store = defaultTokenStore,
  userStore = defaultUserStore,
  choiceStore = defaultChoiceStore,
  onboardingApi = defaultOnboardingApi,
  activeStore = defaultActiveStore,
}: Props) {
  const [state, setState] = useState<SessionState>({ status: 'loading', user: null });
  const [signupChoice, setSignupChoice] = useState<SignupChoice | null>(null);
  const [lastEmail, setLastEmail] = useState<string | null>(null);
  const [ended, setEnded] = useState<SessionContextValue['ended']>(null);
  const [activeInstitutionId, setActiveInstitutionId] = useState<number | null>(null);
  const [activeRole, setActiveRole] = useState<MembershipRole | null>(null);
  const accessToken = useRef<string | null>(null);
  /** The last one applied, to know whether an answer is older. */
  const shownUser = useRef<User | null>(null);
  /** Whose the access token is. Changes at once, unlike the state: calls in progress check it. */
  const signedInId = useRef<number | null>(null);

  const forgetActiveInstitution = useCallback(async () => {
    await quietly(() => activeStore.clear(), undefined);
    setActiveInstitutionId(null);
    setActiveRole(null);
  }, [activeStore]);

  /** Keeps the newest user; the signup choice is no longer needed once a membership is active. */
  const applyUser = useCallback(
    async (user: User) => {
      if (hasActiveMembership(user)) {
        await choiceStore.clear().catch(() => undefined);
        setSignupChoice(null);
        // Who studied on their own while waiting goes on to the screens of their role once they are let in.
        const before = shownUser.current;
        if (before?.id === user.id && !hasActiveMembership(before)) {
          const [id, role] = await quietly(() => Promise.all([activeStore.get(), activeStore.getRole()]), [null, null] as const);
          if (isOnTheirOwn(id, role)) await forgetActiveInstitution();
        }
      }
      // An answer that arrives after signing out must not open the session again.
      if (signedInId.current !== user.id) return;
      shownUser.current = user;
      setState({ status: 'signedIn', user });
      await quietly(() => userStore.set(user), undefined);
    },
    [choiceStore, userStore, activeStore, forgetActiveInstitution],
  );

  const chooseSignup = useCallback(
    async (choice: SignupChoice) => {
      await quietly(() => choiceStore.set(choice), undefined);
      setSignupChoice(choice);
    },
    [choiceStore],
  );

  /** Who asked to join did not want to register an institution: their start screen is the one of that role. */
  const afterRequest = useCallback(
    async (outcome: JoinOutcome, role: JoinRole) => {
      if (outcome === 'pending' && signupChoice === 'institution') await chooseSignup(role);
    },
    [signupChoice, chooseSignup],
  );

  const start = useCallback(
    async (session: Session) => {
      accessToken.current = session.accessToken;
      signedInId.current = session.user.id;
      await store.set(session.refreshToken);
      setLastEmail(null);
      setEnded(null);
      await applyUser(session.user);
    },
    [store, applyUser],
  );

  /** Session a route answered for the signed-in person: ignored if they signed out meanwhile. */
  const keepSession = useCallback(
    async (session: Session) => {
      if (signedInId.current === session.user.id) await start(session);
    },
    [start],
  );

  const chooseActiveInstitution = useCallback(
    async (institutionId: number | null, role?: MembershipRole) => {
      await quietly(() => activeStore.set(institutionId, role ?? null), undefined);
      setActiveInstitutionId(institutionId);
      setActiveRole(role ?? null);
    },
    [activeStore],
  );

  /** After writing an email and a password: who studied on their own here may have been someone else, whose session expired. */
  const enter = useCallback(
    async (session: Session) => {
      if (isOnTheirOwn(activeInstitutionId, activeRole)) await forgetActiveInstitution();
      await start(session);
    },
    [activeInstitutionId, activeRole, forgetActiveInstitution, start],
  );

  /** `byItself`: the person did not ask for it. */
  const endSession = useCallback(async (byItself: boolean) => {
    const userId = signedInId.current;
    accessToken.current = null;
    signedInId.current = null;
    await quietly(() => userStore.clear(), undefined);
    await store.clear();
    setEnded(byItself ? { userId } : null);
    setState({ status: 'signedOut', user: null });
  }, [store, userStore]);

  const renewing = useRef<{ owner: number | null; work: Promise<void> } | null>(null);
  /** Renews the access token of `owner`. Those who ask meanwhile wait for the same answer. */
  const renew = useCallback(
    (owner: number | null): Promise<void> => {
      if (renewing.current?.owner === owner) return renewing.current.work;
      const assertSameSession = () => {
        if (signedInId.current !== owner) throw sessionChanged();
      };
      const work = (async () => {
        const saved = await store.get();
        assertSameSession();
        if (!saved) {
          await endSession(true);
          throw new ApiError(401, 'SESSION_EXPIRED', 'Tu sesión terminó. Inicia sesión de nuevo.');
        }
        let renewed: Session;
        try {
          renewed = await api.refresh(saved);
        } catch (err) {
          assertSameSession();
          // Not when they signed in again meanwhile: the token refused is the old one.
          if (isSessionOver(err) && (await store.get()) === saved) await endSession(true);
          throw err;
        }
        assertSameSession();
        await start(renewed);
      })();
      const current = { owner, work };
      renewing.current = current;
      const done = () => {
        if (renewing.current === current) renewing.current = null;
      };
      work.then(done, done);
      return work;
    },
    [api, store, start, endSession],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const choice = await choiceStore.get().catch(() => null);
      if (!cancelled) setSignupChoice(choice);
      const activeId = await quietly(() => activeStore.get(), null);
      if (!cancelled) setActiveInstitutionId(activeId);
      const role = await quietly(() => activeStore.getRole(), null);
      if (!cancelled) setActiveRole(role);
      const saved = await store.get().catch(() => null);
      if (!saved) {
        if (!cancelled) setState({ status: 'signedOut', user: null });
        return;
      }
      const user = await quietly(() => userStore.get(), null);
      if (cancelled) return;
      if (user) {
        // It opens at once with what the phone has, with or without a connection, and the server confirms it after. If it
        // cannot answer now, the next sync renews the session.
        signedInId.current = user.id;
        shownUser.current = user;
        setState({ status: 'signedIn', user });
        void renew(user.id).catch(() => undefined);
        return;
      }
      try {
        const session = await api.refresh(saved);
        if (!cancelled) await start(session);
      } catch (err) {
        const isOver = isSessionOver(err);
        if (isOver) await store.clear();
        if (cancelled) return;
        if (isOver) setEnded({ userId: null });
        setState({ status: 'signedOut', user: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, store, userStore, choiceStore, activeStore, start, renew]);

  /** Calls the API with the access token; when it expired (401), renews it once with the refresh token. */
  const withAccess = useCallback(
    async <T,>(call: (token: string) => Promise<T>, userId?: number): Promise<T> => {
      const owner = userId ?? signedInId.current;
      const assertSameSession = () => {
        if (signedInId.current !== owner) throw sessionChanged();
      };
      assertSameSession();
      const token = accessToken.current;
      if (token) {
        try {
          return await call(token);
        } catch (err) {
          if (!(err instanceof ApiError)) throw err;
          // Renewing would say the same, but only once the access token expires. With a 409 it is the account of someone
          // else, whose password an administrator wants to reset.
          if (err.status === 403 && err.code === 'ACCOUNT_DISABLED' && signedInId.current === owner) await endSession(true);
          if (err.status !== 401) throw err;
        }
      }
      await renew(owner);
      assertSameSession();
      return call(accessToken.current as string);
    },
    [renew, endSession],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      withAccess,
      applyUser,
      signupChoice,
      chooseSignup,
      ended,
      lastEmail,
      register: async (email, password, choice) => {
        await choiceStore.set(choice);
        setSignupChoice(choice);
        await enter(await api.register({ email: email.trim(), password }));
      },
      verifyEmail: async (code) => keepSession(await withAccess((token) => api.verifyEmail(token, code))),
      resendCode: async () => withAccess((token) => api.resendCode(token)),
      completeProfile: async (data) => keepSession(await withAccess((token) => api.updateProfile(token, data))),
      signIn: async (email, password) => enter(await api.login(email.trim(), password)),
      requestPasswordReset: (email) => api.forgotPassword(email.trim()),
      resetPassword: (email, code, password) => api.resetPassword(email.trim(), code, password),
      changePassword: async (code, password) => {
        const { user } = state;
        if (!user) throw new ApiError(401, 'SESSION_CHANGED', 'La sesión cambió. Intenta de nuevo.');
        await api.resetPassword(user.email, code, password);
        // It ended every session of the account, so this phone signs in again: only if they are still inside, before asking
        // and when it answers. If that fails, the server says that the session is over and Ingreso asks for the new one.
        if (signedInId.current !== user.id) return;
        await quietly(async () => keepSession(await api.login(user.email, password)), undefined);
      },
      refreshUser: async () => {
        const before = shownUser.current;
        await quietly(async () => {
          const { user } = await withAccess((token) => api.me(token));
          // Something newer may have arrived meanwhile, such as a preference just saved.
          const isOld = shownUser.current !== before;
          if (!isOld && JSON.stringify(user) !== JSON.stringify(before)) await applyUser(user);
        }, undefined);
      },
      signOut: async (options) => {
        const email = options?.keepEmail ? (state.user?.email ?? null) : null;
        await endSession(false);
        await forgetActiveInstitution();
        setLastEmail(email);
      },
      activeInstitutionId,
      activeRole,
      setActiveInstitution: chooseActiveInstitution,
      studyOnTheirOwn: () => chooseActiveInstitution(null, 'student'),
      completeOnboarding: async () => {
        const { user } = await withAccess((token) => onboardingApi.completeOnboarding(token));
        await applyUser(user);
      },
      previewSection: async (code) => (await withAccess((token) => onboardingApi.sectionByCode(token, code))).section,
      joinSection: async (code) => {
        const { result, user } = await withAccess((token) => onboardingApi.joinSection(token, code));
        await applyUser(user);
        await afterRequest(result, 'student');
        syncIfInside(result);
        return result;
      },
      previewInstitution: async (code, role) =>
        (await withAccess((token) => onboardingApi.institutionByCode(token, code, role))).institution,
      joinInstitution: async (code, role) => {
        const { result, user } = await withAccess((token) => onboardingApi.joinInstitution(token, code, role));
        await applyUser(user);
        await afterRequest(result, role);
        syncIfInside(result);
        return result;
      },
      registerInstitution: async (input) => {
        const { institution, user } = await withAccess((token) => onboardingApi.registerInstitution(token, input));
        await chooseActiveInstitution(institution.id);
        await applyUser(user);
        void requestSync();
        return institution;
      },
    }),
    [
      state,
      signupChoice,
      ended,
      lastEmail,
      activeInstitutionId,
      activeRole,
      api,
      choiceStore,
      onboardingApi,
      enter,
      forgetActiveInstitution,
      keepSession,
      applyUser,
      chooseSignup,
      afterRequest,
      chooseActiveInstitution,
      withAccess,
      endSession,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}
