// Evaluaciones, Crear evaluación (30) and Revisar preguntas (31) of the teacher, connected to the session, the local database and Expo Router.
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Notice } from '../../components/Notice';
import type { Assessment, AssessmentSummary, NewAssessment } from '../../services/api/teacherAssessments';
import { onSyncFinished, requestSync } from '../../services/sync';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { useOpenOnce } from '../decks/routes';
import { useLeaveGuard } from '../decks/useLeaveGuard';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { useVisits } from '../shell/useVisits';
import { teacherHrefs, toId } from '../teacher/routes';
import { teacherInstitutionFor } from '../teacher/teacherClient';
import { whileTeacher } from '../teacher/whileTeacher';
import { AssessmentFormScreen } from './AssessmentFormScreen';
import { ArchivedScreen } from './ArchivedScreen';
import { AssessmentsScreen } from './AssessmentsScreen';
import { type AssessmentsClient, bindAssessments, isUncertain } from './client';
import { type AssessmentForm, changesOf, formOf, type FormSection, inputOf, isDraftOf, lockedFields, newForm, readSections } from './form';
import { ReviewScreen } from './ReviewScreen';
import { adjustedText } from './texts';
import { useAssessmentForm } from './useAssessmentForm';
import { useReview } from './useReview';

const reviewHref = (assessmentId: number, created = '') => `/teacher-assessment/${assessmentId}${created}` as Href;
export const editHref = (assessmentId: number) => `/teacher-assessment/${assessmentId}/edit` as Href;
const gradesHref = (assessmentId: number) => `/teacher-assessment/${assessmentId}/grades` as Href;
const archivedHref = '/teacher-assessment/archived' as Href;

type Scope = { userId: number; institutionId: number; client: AssessmentsClient };

/** The teacher and their active institution, or null while there is none. */
export function useScope(): Scope | null {
  const { user, activeInstitutionId, withAccess } = useSession();
  const institutionId = user ? teacherInstitutionFor(user.memberships, activeInstitutionId) : null;
  const userId = user?.id;
  return useMemo(
    () => (userId === undefined || institutionId === null ? null : { userId, institutionId, client: bindAssessments(withAccess, institutionId) }),
    [withAccess, institutionId, userId],
  );
}

/** A draft that was kept, told by the tab: `at` tells one time from the next. */
const keptDraftHref = () => `/teacher/evaluations?saved=draft&at=${Date.now()}` as Href;
const DRAFT_KEPT = 'Tu borrador quedó guardado. Tus estudiantes no lo ven hasta que lo publiques.';

/** Evaluaciones tab. */
export function AssessmentsRoute() {
  const scope = useScope();
  const open = useOpenOnce();
  const visits = useVisits();
  const { saved, at } = useLocalSearchParams<{ saved?: string; at?: string }>();
  // Once the person leaves the tab, what they did before is no longer news.
  const [told, setTold] = useState<string>();
  useFocusEffect(useCallback(() => () => setTold(at), [at]));
  if (!scope) return null;
  return (
    <AssessmentsScreen
      // Drops the previous institution's assessments at once.
      key={scope.institutionId}
      client={scope.client}
      notice={saved === 'draft' && at !== told ? DRAFT_KEPT : null}
      visits={visits}
      onNew={() => open(teacherHrefs.newAssessment())}
      onOpen={(id) => open(reviewHref(id))}
      onGrades={(id) => open(gradesHref(id))}
      onArchived={() => open(archivedHref)}
    />
  );
}

/** Assessments of the archived sections. */
export const ArchivedAssessmentsRoute = whileTeacher('Secciones archivadas', function ArchivedAssessments() {
  const scope = useScope();
  const open = useOpenOnce();
  const goBack = useGoBack();
  return scope ? <ArchivedScreen key={scope.institutionId} client={scope.client} onBack={goBack} onGrades={(id) => open(gradesHref(id))} /> : null;
});

export function useGoBack() {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(teacherHrefs.evaluations));
}

/** Crear evaluación (30). `section` is the one that was open in Panel docente. */
export const NewAssessmentRoute = whileTeacher('Nueva evaluación', function NewAssessment() {
  const scope = useScope();
  const wanted = toId(useLocalSearchParams<{ section?: string }>().section);
  return scope ? <NewAssessmentScreen key={scope.institutionId} scope={scope} wanted={wanted} /> : null;
});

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
 * The server cannot tell a repeated creation, so after a lost answer the retry first looks for the draft it may have left.
 * Only one newer than all that were there before that try can be it: nothing is sent until those are known. When the
 * server said no there is nothing to look for.
 */
function useCreate(client: AssessmentsClient) {
  /** The newest one before the first try whose answer was lost. */
  const newestBefore = useRef<number | null>(null);
  return async (input: NewAssessment): Promise<AssessmentSummary> => {
    const all = await client.list();
    const lost = newestBefore.current;
    const left = lost === null ? undefined : all.find((a) => a.assessmentId > lost && isDraftOf(a, input));
    if (left) return left;
    try {
      return await client.create(input);
    } catch (err) {
      if (isUncertain(err)) newestBefore.current ??= Math.max(0, ...all.map((a) => a.assessmentId));
      throw err;
    }
  };
}

function NewForm({ client, sections, wanted }: { client: AssessmentsClient; sections: FormSection[]; wanted: number | null }) {
  const router = useRouter();
  const create = useCreate(client);
  const created = useRef<Href>(teacherHrefs.evaluations);
  const [initial] = useState(() => newForm(sections, wanted));
  const state = useAssessmentForm(initial, sections, async (form) => {
    const input = inputOf(form);
    const { assessmentId, questionCount } = await create(input);
    created.current = reviewHref(assessmentId, `?created=${questionCount}&requested=${input.questionCount}`);
  });
  return (
    <GuardedForm
      title="Nueva evaluación"
      submitLabel="Revisar preguntas"
      sections={sections}
      state={state}
      onSaved={() => router.replace(created.current)}
    />
  );
}

/** Settings of an assessment that exists: it starts from what the server has now. */
export const EditAssessmentRoute = whileTeacher('Datos de la evaluación', function EditPage() {
  const scope = useScope();
  const id = toId(useLocalSearchParams<{ assessmentId: string }>().assessmentId);
  return scope && id !== null ? <EditAssessment key={`${scope.institutionId}:${id}`} client={scope.client} id={id} /> : null;
});

function EditAssessment({ client, id }: { client: AssessmentsClient; id: number }) {
  const goBack = useGoBack();
  const { state, reload } = useLoad(() => client.detail(id));
  if (state.status === 'ready' && state.data.phase !== 'closed') return <EditForm client={client} assessment={state.data} />;
  return (
    <TeacherFrame title="Datos de la evaluación" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => <Notice message="Esta evaluación ya cerró. Reábrela para cambiar sus datos." />}
      </LoadGate>
    </TeacherFrame>
  );
}

function EditForm({ client, assessment }: { client: AssessmentsClient; assessment: AssessmentSummary }) {
  const goBack = useGoBack();
  const [initial] = useState(() => formOf(assessment));
  const save = async (form: AssessmentForm) => {
    const changes = changesOf(initial, form);
    if (!changes) return;
    await client.update(assessment.assessmentId, changes);
    if (assessment.status === 'published') void requestSync();
  };
  const state = useAssessmentForm(initial, null, save, assessment.status === 'published');
  const { sectionName, subjectName, deckName } = assessment;
  return (
    <GuardedForm
      title="Datos de la evaluación"
      subtitle={`${sectionName} · ${subjectName} · mazo ${deckName}`}
      submitLabel="Guardar cambios"
      sections={null}
      locked={lockedFields(assessment)}
      state={state}
      onSaved={goBack}
    />
  );
}

/** Revisar preguntas (31), and the assessment once it is published. */
export const ReviewRoute = whileTeacher('Revisar preguntas', function Review() {
  const scope = useScope();
  const params = useLocalSearchParams<{ assessmentId: string; created?: string; requested?: string }>();
  const id = toId(params.assessmentId);
  const created = toId(params.created);
  const requested = toId(params.requested);
  const notice = created && requested ? adjustedText(created, requested) : null;
  return scope && id !== null ? <LoadedReview key={`${scope.institutionId}:${id}`} client={scope.client} id={id} notice={notice} /> : null;
});

type ReviewProps = { client: AssessmentsClient; id: number; notice: string | null };

function LoadedReview({ client, id, notice }: ReviewProps) {
  const goBack = useGoBack();
  // Back from changing its settings, what was shown is old.
  const { state, outdated, reload, refresh, setData } = useLoad(() => client.detail(id), useVisits());
  if (state.status === 'ready') {
    return <ReviewForm client={client} id={id} notice={notice} assessment={state.data} onChange={setData} outdated={outdated} onRefresh={refresh} />;
  }
  return (
    <TeacherFrame title="Revisar preguntas" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => null}
      </LoadGate>
    </TeacherFrame>
  );
}

type LoadedProps = ReviewProps & { assessment: Assessment; onChange: (assessment: Assessment) => void; outdated: string | null; onRefresh: () => void };

function ReviewForm({ client, id, notice, assessment, onChange, outdated, onRefresh }: LoadedProps) {
  const router = useRouter();
  const open = useOpenOnce();
  const goBack = useGoBack();
  const review = useReview({ client, assessment, onChange, onRefresh, notice });
  const { asking, stay, leave } = useLeaveGuard(review.dirty);
  const keepDraft = async () => {
    if (await review.flush()) leave(() => router.dismissTo(keptDraftHref()));
  };
  return (
    <>
      <ReviewScreen
        assessment={assessment}
        review={review}
        outdated={outdated}
        onRefresh={onRefresh}
        loadCards={review.loadCards}
        onBack={goBack}
        onSettings={() => open(editHref(id))}
        onKeepDraft={() => void keepDraft()}
      />
      <LeaveSheet visible={asking} onStay={stay} onLeave={() => leave()} />
    </>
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
      <LeaveSheet visible={asking} onStay={stay} onLeave={() => leave()} />
    </>
  );
}

export function LeaveSheet({ visible, onStay, onLeave }: { visible: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <Sheet visible={visible} title="No has guardado los cambios" onClose={onStay}>
      <Text style={typography.body}>Si sales ahora, se pierde lo que cambiaste y no guardaste.</Text>
      <Button3D label="Seguir aquí" onPress={onStay} />
      <Button3D label="Salir sin guardar" size="secondary" tone="dark" onPress={onLeave} />
    </Sheet>
  );
}
