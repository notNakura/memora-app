// The teacher screens opened over the tabs show data of students: only while the person teaches in that institution.
import { useRouter, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import { Notice } from '../../components/Notice';
import { useOpenedTeacherInstitution } from '../auth/keptScope';
import { TeacherFrame } from './parts';

export const NO_LONGER_TEACHER =
  'Ya no das clases en esta institución, así que no puedes ver esta información. Si es un error, habla con su administrador.';

/** The route while they teach there; afterwards what it had loaded is dropped, and a notice with the way back takes its place. */
export function whileTeacher(title: string, Screen: ComponentType) {
  return function TeacherOnlyRoute() {
    const { institutionId, left } = useOpenedTeacherInstitution();
    const router = useRouter();
    if (left) {
      return (
        <TeacherFrame title={title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/' as Href))}>
          <Notice tone="error" message={NO_LONGER_TEACHER} />
        </TeacherFrame>
      );
    }
    return institutionId === null ? null : <Screen key={institutionId} />;
  };
}
