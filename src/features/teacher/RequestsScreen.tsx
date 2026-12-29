// Pantalla 27 · Solicitudes de ingreso (RF-64, RF-66, CU-37 steps 7-8): people who used the code and wait
// for confirmation, marked "Cédula en la lista" or "No está en la lista", approved or rejected one by one or
// in bulk, always after confirming who. The server notifies each person and records each decision.
// Visual reference: design/pantallas_png/27_Solicitudes_de_ingreso.png
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Notice } from '../../components/Notice';
import type { RequestsSummary } from '../../services/api/teacher';
import { colors, fonts } from '../../theme';
import { type Decision, RequestReview } from '../requests/RequestReview';
import { EmptyState, LoadGate, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { errorMessage, formatNationalId, joinModeLabel, plural } from './texts';

type Props = { client: TeacherClient; sectionId: number; onBack: () => void };

/**
 * Mockup 27 sentence after the big number. The server does not tell who got in alone from who the teacher approved: only
 * how many are in.
 */
export function summaryText(s: RequestsSummary): string {
  const parts: string[] = [];
  if (s.onRoster > 0) {
    parts.push(
      s.onRoster === 1
        ? '1 tiene la cédula en la lista pero usó otro correo'
        : `${s.onRoster} tienen la cédula en la lista pero usaron otro correo`,
    );
  }
  if (s.notOnRoster > 0) parts.push(s.notOnRoster === 1 ? '1 no está en la lista' : `${s.notOnRoster} no están en la lista`);
  const others =
    s.active === 0 ? '' : s.active === 1 ? ' Ya hay 1 estudiante en la sección.' : ` Ya hay ${s.active} estudiantes en la sección.`;
  return `${s.pending === 1 ? 'solicitud' : 'solicitudes'}: ${parts.join(' y ')}.${others}`;
}

export function RequestsScreen({ client, sectionId, onBack }: Props) {
  const { state, reload, refresh } = useLoad(() => client.requests(sectionId));
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = state.status === 'ready' ? state.data : null;

  const decide = async (decision: Decision, ids: number[]) => {
    if (busy) return;
    setBusy(true);
    setInfo(null);
    setError(null);
    try {
      const n = await client.decide(sectionId, decision, ids);
      await reload();
      setInfo(`${decision === 'approve' ? 'Aprobaste' : 'Rechazaste'} ${plural(n, 'solicitud', 'solicitudes')}.`);
    } catch (err) {
      setError(errorMessage(err));
      // Someone in the list may have been decided elsewhere. Without connection the list stays.
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <TeacherFrame
      title="Por confirmar"
      subtitle={
        ready ? `${ready.section.subjectCode} · ${ready.section.sectionName} · modo ${joinModeLabel(ready.section.joinMode)}` : undefined
      }
      onBack={onBack}
    >
      <LoadGate state={state} onRetry={reload}>
        {({ summary, requests }) => {
          const feedback = (
            <>
              {info ? <Notice message={info} /> : null}
              {error ? <Notice tone="error" message={error} /> : null}
            </>
          );
          if (requests.length === 0) {
            return (
              <>
                {feedback}
                <EmptyState
                  title="No hay solicitudes por confirmar"
                  message="Cuando alguien use el código y quede por confirmar, aparecerá aquí."
                />
              </>
            );
          }
          return (
            <>
              <View style={styles.summary}>
                <Text style={styles.bigNumber}>{summary.pending}</Text>
                <Text style={[t.onDark, t.grow]}>{summaryText(summary)}</Text>
              </View>
              {feedback}
              <RequestReview
                people={requests.map((r) => ({
                  id: r.studentId,
                  name: r.name,
                  detail: [formatNationalId(r.nationalId), r.email].filter(Boolean).join(' · '),
                  onRoster: r.onRoster,
                  tag: r.onRoster ? 'Cédula en la lista' : 'No está en la lista',
                }))}
                place="la sección"
                busy={busy}
                onDecide={decide}
              />
            </>
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bigNumber: { fontFamily: fonts.display, fontSize: 56, color: colors.amber },
});
