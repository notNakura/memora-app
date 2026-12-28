// Evaluaciones and Crear evaluación (30) of the teacher, connected to the session, the local database and Expo Router.
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { AssessmentSummary, NewAssessment } from '../../services/api/teacherAssessments';
import { onSyncFinished, requestSync } from '../../services/sync';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { useOpenOnce } from '../decks/routes';
import { useLeaveGuard } from '../decks/useLeaveGuard';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { teacherHrefs, toId, useVisits } from '../teacher/routes';
import { teacherInstitutionFor } from '../teacher/teacherClient';
import { plural } from '../teacher/texts';
import { AssessmentFormScreen } from './AssessmentFormScreen';
import { AssessmentsScreen } from './AssessmentsScreen';
import { type AssessmentsClient, bindAssessments } from './client';
import { changesOf, formOf, type FormSection, inputOf, isDraftOf, newForm, readSections } from './form';
import { adjustedText } from './texts';
import { useAssessmentForm } from './useAssessmentForm';

const editHref = (assessmentId: number) => `/teacher-assessment/${assessmentId}/edit` as Href;

type Scope = { userId: number; institutionId: number; client: AssessmentsClient };

/** The teacher and their active institution, or null while there is none. */
function useScope(): Scope | null {
  const { user, activeInstitutionId, withAccess } = useSession();
  const institutionId = user ? teacherInstitutionFor(user.memberships, activeInstitutionId) : null;
  const userId = user?.id;
  return useMemo(
    () => (userId === undefined || institutionId === null ? null : { userId, institutionId, client: bindAssessments(withAccess, institutionId) }),
    [withAccess, institutionId, userId],
  );
}

/** What a form did, told by the tab it goes back to: `at` tells one time from the next. */
type Saved = { saved?: string; questions?: string; requested?: string; at?: string };
const savedHref = (saved: Record<string, string | number>) =>
  `/teacher/evaluations?${Object.entries({ ...saved, at: Date.now() }).map((pair) => pair.join('=')).join('&')}` as Href;

function savedText({ saved, questions, requested }: Saved): string | null {
  if (saved === 'changes') return 'Guardaste los cambios del borrador.';
  const count = toId(questions);
  if (saved !== 'draft' || count === null) return null;
  const text = `Tu borrador quedó guardado con ${plural(count, 'pregunta', 'preguntas')}. Tus estudiantes no lo ven.`;
  return [text, adjustedText(count, toId(requested) ?? count)].filter(Boolean).join(' ');
}

/** Evaluaciones tab. */
export function AssessmentsRoute() {
  const scope = useScope();
  const open = useOpenOnce();
  const visits = useVisits();
  const params = useLocalSearchParams<Saved>();
  // Once the person leaves the tab, what they did before is no longer news.
  const [told, setTold] = useState<string>();
  const { at } = params;
  useFocusEffect(useCallback(() => () => setTold(at), [at]));
  if (!scope) return null;
  return (
    <AssessmentsScreen
      // Drops the previous institution's assessments at once.
      key={scope.institutionId}
      client={scope.client}
      notice={at === told ? null : savedText(params)}
      visits={visits}
      onNew={() => open(teacherHrefs.newAssessment())}
      onEdit={(id) => open(editHref(id))}
    />
  );
}

function useGoBack() {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(teacherHrefs.evaluations));
}

/** Crear evaluación (30). `section` is the one that was open in Panel docente. */
export function NewAssessmentRoute() {
  const scope = useScope();
  const wanted = toId(useLocalSearchParams<{ section?: string }>().section);
  return scope ? <NewAssessmentScreen key={scope.institutionId} scope={scope} wanted={wanted} /> : null;
}

function NewAssessmentScreen({ scope, wanted }: { scope: Scope; wanted: number | null }) {
  const db = useSQLiteContext();
  const goBack = useGoBack();
  const { userId, institutionId } = scope;
  const { state, reload, setData } = useLoad(() => readSections(db, userId, institutionId));
  const refresh = useRef(setData);
  refresh.current = setData;
  // The decks may have changed on another phone.
  useEffect(() => {
    const stop = onSyncFinished(() => void readSections(db, userId, institutionId).then((s) => refresh.current(s), () => undefined));
    void requestSync();
    return stop;
  }, [db, userId, institutionId]);
  if (state.status === 'ready' && state.data.length > 0) return <NewForm client={scope.client} sections={state.data} wanted={wanted} />;
  return (
    <TeacherFrame title="Nueva evaluación" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => <EmptyState title="Aún no tienes secciones" message="Cuando tu institución te asigne una sección, podrás crear evaluaciones para ella." />}
      </LoadGate>
    </TeacherFrame>
  );
}

/**
 * The server cannot tell a repeated creation, so a retry first looks for the draft that a lost answer may have left. Only
 * one newer than all that were there before the first try can be it: nothing is sent until those are known.
 */
function useCreate(client: AssessmentsClient) {
  const newestBefore = useRef<number | null>(null);
  return async (input: NewAssessment): Promise<AssessmentSummary> => {
    const all = await client.list();
    const newest = (newestBefore.current ??= Math.max(0, ...all.map((a) => a.assessmentId)));
    return all.find((a) => a.assessmentId > newest && isDraftOf(a, input)) ?? client.create(input);
  };
}

function NewForm({ client, sections, wanted }: { client: AssessmentsClient; sections: FormSection[]; wanted: number | null }) {
  const router = useRouter();
  const create = useCreate(client);
  const created = useRef<Href>(teacherHrefs.evaluations);
  const [initial] = useState(() => newForm(sections, wanted));
  const state = useAssessmentForm(initial, sections, async (form) => {
    const input = inputOf(form);
    const { questionCount } = await create(input);
    created.current = savedHref({ saved: 'draft', questions: questionCount, requested: input.questionCount });
  });
  return (
    <GuardedForm
      title="Nueva evaluación"
      submitLabel="Guardar borrador"
      sections={sections}
      state={state}
      onSaved={() => router.dismissTo(created.current)}
    />
  );
}

/** Settings of an assessment that exists: it starts from what the server has now. */
export function EditAssessmentRoute() {
  const scope = useScope();
  const id = toId(useLocalSearchParams<{ assessmentId: string }>().assessmentId);
  return scope && id !== null ? <EditAssessment key={`${scope.institutionId}:${id}`} client={scope.client} id={id} /> : null;
}

function EditAssessment({ client, id }: { client: AssessmentsClient; id: number }) {
  const goBack = useGoBack();
  const { state, reload } = useLoad(() => client.detail(id));
  if (state.status === 'ready') return <EditForm client={client} assessment={state.data} />;
  return (
    <TeacherFrame title="Datos de la evaluación" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => null}
      </LoadGate>
    </TeacherFrame>
  );
}

function EditForm({ client, assessment }: { client: AssessmentsClient; assessment: AssessmentSummary }) {
  const router = useRouter();
  const [initial] = useState(() => formOf(assessment));
  const state = useAssessmentForm(initial, null, async (form) => {
    const changes = changesOf(initial, form);
    if (changes) await client.update(assessment.assessmentId, changes);
  });
  const { sectionName, subjectName, deckName, questionCount } = assessment;
  return (
    <GuardedForm
      title="Datos de la evaluación"
      subtitle={`${sectionName} · ${subjectName} · mazo ${deckName} · ${plural(questionCount, 'pregunta', 'preguntas')}`}
      submitLabel="Guardar cambios"
      sections={null}
      state={state}
      onSaved={() => router.dismissTo(savedHref({ saved: 'changes' }))}
    />
  );
}

type GuardedProps = Omit<Parameters<typeof AssessmentFormScreen>[0], 'onBack' | 'onSubmit'> & { onSaved: () => void };

/** The form, which asks before leaving with changes that are not saved. */
function GuardedForm({ onSaved, ...form }: GuardedProps) {
  const goBack = useGoBack();
  const { asking, stay, leave } = useLeaveGuard(form.state.dirty);
  const submit = async () => {
    if (await form.state.submit()) leave(onSaved);
  };
  return (
    <>
      <AssessmentFormScreen {...form} onBack={goBack} onSubmit={() => void submit()} />
      <Sheet visible={asking} title="No has guardado los cambios" onClose={stay}>
        <Text style={typography.body}>Si sales ahora, se pierde lo que escribiste.</Text>
        <Button3D label="Seguir escribiendo" onPress={stay} />
        <Button3D label="Salir sin guardar" size="secondary" tone="dark" onPress={() => leave()} />
      </Sheet>
    </>
  );
}
