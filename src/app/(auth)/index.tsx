import { useState } from 'react';
import { AuthScreen } from '../../features/auth/AuthScreen';
import { RecoverPasswordScreen } from '../../features/auth/RecoverPasswordScreen';
import { useSession } from '../../features/auth/session';
import { useSessionEndedNotice } from '../../features/auth/useSessionEndedNotice';

const PASSWORD_CHANGED = 'Tu contraseña ya cambió. Inicia sesión con la nueva.';

/**
 * Screen 01 and its password recovery (RF-36). The recovery is a state of this route and not another one,
 * so the email never travels in the URL. Creating the account opens screen 02 by itself: the root guards
 * follow the session.
 */
export default function AccessRoute() {
  const { signIn, register, requestPasswordReset, resetPassword, lastEmail, signupChoice } = useSession();
  const ended = useSessionEndedNotice();
  const [recovering, setRecovering] = useState(false);
  const [recovery, setRecovery] = useState<{ email: string; changed: boolean } | null>(null);

  if (recovering) {
    return (
      <RecoverPasswordScreen
        initialEmail={recovery?.email}
        onRequestCode={requestPasswordReset}
        onReset={async (email, code, password) => {
          await resetPassword(email, code, password);
          try {
            await signIn(email, password);
          } catch {
            // The password did change: signing in is what failed (e.g. no connection), so it is retried on 01.
            setRecovery({ email, changed: true });
            setRecovering(false);
          }
        }}
        onExit={(email) => {
          setRecovery({ email, changed: false });
          setRecovering(false);
        }}
      />
    );
  }

  return (
    <AuthScreen
      initialMode={recovery || ended ? 'login' : undefined}
      initialEmail={recovery?.email ?? lastEmail}
      // Only after "Cambiar correo": the phone may be of someone else after signing out.
      initialChoice={lastEmail ? signupChoice : null}
      notice={recovery?.changed ? PASSWORD_CHANGED : ended}
      onSignIn={signIn}
      onRegister={register}
      onForgotPassword={(email) => {
        setRecovery({ email, changed: false });
        setRecovering(true);
      }}
    />
  );
}
