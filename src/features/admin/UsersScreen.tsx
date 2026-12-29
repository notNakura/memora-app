// Pantalla 36 · Usuarios (CU-02, CU-37, RF-02, RF-48, RF-50, RF-56, RF-64, RF-67). Members search, roster import
// from CSV, requests to confirm (one by one or in bulk) and options per member. Area admins only see the
// requests that name their area. The password reset (RF-50) emails a code to the member; the admin never sees it.
// The CSV is a file of the phone or pasted text.
// Visual reference: design/pantallas_png/36_Usuarios.png
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Confirmation } from '../../components/Confirmation';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { TabSwitch } from '../../components/TabSwitch';
import { TextLink } from '../../components/TextLink';
import type { CsvFile } from '../../services/csvFile';
import type { JoinRequest, LastImport, Member, MemberFilters, RosterResult } from '../../services/api/admin';
import { colors, fonts } from '../../theme';
import { consequence, type Decision, RequestReview } from '../requests/RequestReview';
import { MAX_ERRORS, moreErrors, RosterFile } from '../roster/RosterFile';
import { useOnReturn } from '../shell/useVisits';
import { AdminFrame, AdminRow, adminStyles, ErrorNotice, PillButton, SectionHeader } from './AdminFrame';
import type { AdminService } from './adminService';
import { agoText, importSummary, memberLine, requestLine } from './adminText';
import { StudentStats } from './StudentStats';
import { useAction } from './useAction';

type Service = Pick<
  AdminService,
  | 'members'
  | 'requests'
  | 'decide'
  | 'changeRole'
  | 'removeMember'
  | 'reinstateMember'
  | 'correctEmail'
  | 'resetMemberPassword'
  | 'previewRoster'
  | 'importRoster'
  | 'lastImport'
  | 'studentStats'
>;

type Props = {
  institutionName: string;
  service: Service;
  /** Institution admins manage members; area admins only handle the requests of their areas. */
  canManageMembers: boolean;
  /** Grows each time the person is back on this tab. */
  visits?: number;
  now?: () => Date;
};

type Filter = 'all' | 'student' | 'teacher' | 'removed';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'student', label: 'Estudiantes' },
  { key: 'teacher', label: 'Profesores' },
  { key: 'removed', label: 'Retirados' },
];
const filterQuery = (filter: Filter, q: string): MemberFilters => ({
  q: q.trim() || undefined,
  role: filter === 'student' || filter === 'teacher' ? filter : undefined,
  status: filter === 'removed' ? 'removed' : undefined,
});

/** By the new role. */
const ROLE_CHANGE = {
  teacher: 'Verá las pantallas del profesor en lugar de las del estudiante. Podrás devolverle su rol cuando quieras.',
  student: 'Dejará de ver el panel del profesor y no podrá atender sus secciones. Podrás devolverle su rol cuando quieras.',
};
const rosterTag = (r: JoinRequest) => (r.inRoster ? 'En la lista' : 'No está en la lista');

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function UsersScreen({ institutionName, service, canManageMembers, visits = 0, now = () => new Date() }: Props) {
  const { busy, error, run, clearError } = useAction();
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [lastImport, setLastImport] = useState<LastImport | null>(null);
  const [showImportErrors, setShowImportErrors] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [bulk, setBulk] = useState(false);
  const [openMember, setOpenMember] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  /** What the open member's options ask to confirm. */
  const [confirming, setConfirming] = useState<'reset' | 'remove' | 'role' | null>(null);
  /** The request that is about to be rejected. */
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  /** Used instead of the pasted text, which stays as it was. */
  const [file, setFile] = useState<CsvFile | null>(null);
  const source = file?.text ?? csv;
  const latest = useRef(source);
  latest.current = source;
  const [preview, setPreview] = useState<RosterResult | null>(null);

  const loadRequests = useCallback(async () => {
    const result = await run(() => service.requests());
    if (result) setRequests(result.requests);
  }, [run, service]);

  /** Only the latest answer is shown: the filter may change while the screen is loaded again. */
  const latestMembers = useRef(0);
  const loadMembers = useCallback(
    async (f: Filter, q: string) => {
      if (!canManageMembers) return;
      const turn = ++latestMembers.current;
      const result = await run(() => service.members(filterQuery(f, q)));
      if (result && turn === latestMembers.current) setMembers(result.members);
    },
    [run, service, canManageMembers],
  );

  const loadLastImport = useCallback(async () => {
    if (!canManageMembers) return;
    const result = await run(() => service.lastImport());
    if (result) setLastImport(result.lastImport);
  }, [run, service, canManageMembers]);

  useEffect(() => {
    void loadRequests();
    void loadMembers('all', '');
    void loadLastImport();
  }, [loadRequests, loadMembers, loadLastImport]);

  const shown = useRef({ filter, query });
  shown.current = { filter, query };
  const reload = async () => {
    await loadRequests();
    await loadMembers(shown.current.filter, shown.current.query);
  };
  useOnReturn(visits, () => void reload());

  /** Runs a change; on success closes the open options and reloads. */
  const change = async (work: () => Promise<unknown>) => {
    setNotice(null);
    const done = await run(async () => {
      await work();
      return true;
    });
    if (done) {
      setOpenMember(null);
      await reload();
    }
    return done === true;
  };

  const askAbout = (what: 'reset' | 'remove' | 'role') => {
    clearError();
    setConfirming(what);
  };
  const decide = async (decision: Decision, ids: number[]) => {
    if (await change(() => service.decide(ids, decision))) return setRejecting(null);
    // Someone may have been decided elsewhere: the list says it, and the reason stays on screen.
    await service.requests().then((result) => setRequests(result.requests), () => undefined);
  };
  /** The question that is open says by itself why it failed. */
  const isAsking =
    requests.some((r) => r.membershipId === rejecting) || (openMember !== null && (confirming === 'role' || confirming === 'remove'));

  const validRows = preview ? preview.totalRows - preview.errorCount : 0;

  return (
    <AdminFrame overline={`Administrador · ${institutionName}`} title="Usuarios">
      <ErrorNotice message={isAsking ? null : error} />
      {notice ? <Notice message={notice} /> : null}

      {canManageMembers ? (
        <>
          <TextField
            label="Buscar usuario"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void loadMembers(filter, query)}
            returnKeyType="search"
            placeholder="Nombre, correo o cédula"
            autoCapitalize="none"
          />
          <Button3D label="Importar CSV" size="secondary" tone="dark" onPress={() => setImporting((v) => !v)} />

          {importing ? (
            <View style={adminStyles.panel}>
              <Text style={adminStyles.muted}>
                Columnas: cedula, nombres, apellidos, correo y, si quieres, rol (estudiante o profesor) y seccion.
                Hasta 2000 filas.
              </Text>
              <RosterFile
                file={file}
                disabled={busy}
                onChange={(f) => {
                  setFile(f);
                  setPreview(null);
                }}
              />
              {file ? null : (
                <>
                  <Text style={adminStyles.muted}>También puedes pegar aquí el contenido del archivo.</Text>
                  <TextField
                    label="Contenido del archivo CSV"
                    value={csv}
                    onChangeText={(t) => {
                      setCsv(t);
                      setPreview(null);
                    }}
                    multiline
                    placeholder="cedula;nombres;apellidos;correo;rol;seccion"
                    autoCapitalize="none"
                  />
                  <TextField
                    label="Nombre del archivo"
                    value={fileName}
                    onChangeText={setFileName}
                    placeholder="inscritos_SI3_2026-II.csv"
                    autoCapitalize="none"
                  />
                </>
              )}
              <PillButton
                label="Vista previa"
                disabled={busy || !source.trim()}
                onPress={async () => {
                  const result = await run(() => service.previewRoster(source));
                  // It is of what was sent, not of a text changed meanwhile.
                  if (result && latest.current === source) setPreview(result.roster);
                }}
              />
              {preview ? (
                <View style={styles.list}>
                  <Text style={adminStyles.strong}>
                    {`${plural(validRows, 'fila válida', 'filas válidas')}, ${preview.errorCount} con error.`}
                  </Text>
                  {preview.rows
                    .filter((r) => r.error)
                    .slice(0, MAX_ERRORS)
                    .map((r) => (
                      <Text key={r.line} style={adminStyles.muted}>{`Fila ${r.line}${r.nationalId ? ` (${r.nationalId})` : ''}: ${r.error}`}</Text>
                    ))}
                  {moreErrors(preview.errorCount) ? <Text style={adminStyles.muted}>{moreErrors(preview.errorCount)}</Text> : null}
                  {validRows > 0 ? (
                    <Button3D
                      label={`Importar ${plural(validRows, 'fila válida', 'filas válidas')}`}
                      size="secondary"
                      tone="amber"
                      disabled={busy}
                      onPress={async () => {
                        const result = await run(() => service.importRoster(source, file ? file.name : fileName.trim() || null));
                        if (result) {
                          setImporting(false);
                          setPreview(null);
                          setCsv('');
                          setFile(null);
                          setNotice(
                            importSummary({
                              fileName: result.roster.fileName,
                              created: result.roster.created,
                              loaded: result.roster.loaded,
                              errors: result.roster.errorCount,
                            }),
                          );
                          await loadLastImport();
                          await reload();
                        }
                      }}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {lastImport ? (
            <Card3D tone="mint">
              <Text style={styles.importTitle}>{`Última importación · ${agoText(lastImport.occurredAt, now())}`}</Text>
              <Text style={styles.importLine}>
                {importSummary({
                  fileName: lastImport.fileName,
                  created: lastImport.created,
                  loaded: lastImport.loaded,
                  errors: lastImport.errors.length,
                })}
              </Text>
              {lastImport.errors.length ? (
                <TextLink
                  label={showImportErrors ? 'Ocultar filas con error' : 'Ver filas con error'}
                  onPress={() => setShowImportErrors((v) => !v)}
                  style={styles.darkLink}
                />
              ) : null}
              {showImportErrors
                ? lastImport.errors.map((e) => (
                    <Text key={e.line} style={styles.importLine}>{`Fila ${e.line} (${e.nationalId}): ${e.message}`}</Text>
                  ))
                : null}
            </Card3D>
          ) : null}

          <StudentStats service={service} />
        </>
      ) : null}

      <SectionHeader
        title={`Por confirmar (${requests.length})`}
        action={requests.length ? (bulk ? 'Terminar revisión' : 'Revisar en bloque') : undefined}
        onAction={() => {
          setBulk((v) => !v);
          setRejecting(null);
        }}
      />
      {requests.length === 0 ? <Text style={adminStyles.muted}>No hay solicitudes por confirmar.</Text> : null}
      {bulk && requests.length > 0 ? (
        <RequestReview
          people={requests.map((r) => ({
            id: r.membershipId,
            name: r.name,
            detail: requestLine(r.role),
            onRoster: r.inRoster,
            tag: rosterTag(r),
          }))}
          place="la institución"
          busy={busy}
          onDecide={decide}
          canApproveAll
        />
      ) : (
        requests.map((r) => (
          <View key={r.membershipId} style={styles.list}>
            <AdminRow title={r.name} line={`${requestLine(r.role)} · ${rosterTag(r)}`}>
              <PillButton
                label="Confirmar"
                tone="amber"
                accessibilityLabel={`Confirmar a ${r.name}`}
                disabled={busy}
                onPress={() => void decide('approve', [r.membershipId])}
              />
              <PillButton
                label="Rechazar"
                accessibilityLabel={`Rechazar a ${r.name}`}
                disabled={busy}
                onPress={() => {
                  clearError();
                  setRejecting(r.membershipId);
                }}
              />
            </AdminRow>
            {rejecting === r.membershipId ? (
              <Confirmation
                title={`¿Rechazar a ${r.name}?`}
                message={consequence('reject', 1, 'la institución')}
                confirmLabel="Sí, rechazar"
                busy={busy}
                error={error}
                onConfirm={() => void decide('reject', [r.membershipId])}
                onCancel={() => setRejecting(null)}
              />
            ) : null}
          </View>
        ))
      )}

      {canManageMembers ? (
        <>
          <SectionHeader title="Todos" />
          <TabSwitch
            tabs={FILTERS}
            value={filter}
            accessibilityLabel="Filtrar miembros"
            onChange={(next) => {
              setFilter(next);
              void loadMembers(next, query);
            }}
          />
          {members.length === 0 ? <Text style={adminStyles.muted}>No encontramos miembros con ese filtro.</Text> : null}
          {members.map((m) => (
            <View key={m.membershipId} style={styles.list}>
              <AdminRow title={m.name} line={memberLine(m.role, m.status, m.areaName)}>
                {m.status === 'removed' ? (
                  <PillButton
                    label="Reincorporar"
                    accessibilityLabel={`Reincorporar a ${m.name}`}
                    disabled={busy}
                    onPress={() => void change(() => service.reinstateMember(m.membershipId))}
                  />
                ) : (
                  <PillButton
                    label="Opciones"
                    accessibilityLabel={`Opciones de ${m.name}`}
                    onPress={() => {
                      setNotice(null);
                      setEmailDraft(m.email);
                      setConfirming(null);
                      setOpenMember(openMember === m.membershipId ? null : m.membershipId);
                    }}
                  />
                )}
              </AdminRow>
              {openMember === m.membershipId ? (
                <View style={adminStyles.panel}>
                  <Text style={adminStyles.muted}>{m.nationalId ? `${m.email} · ${m.nationalId}` : m.email}</Text>
                  <View style={adminStyles.actions}>
                    {m.role === 'student' || m.role === 'teacher' ? (
                      <PillButton
                        label={m.role === 'student' ? 'Cambiar a profesor' : 'Cambiar a estudiante'}
                        disabled={busy}
                        onPress={() => askAbout('role')}
                      />
                    ) : null}
                    <PillButton label="Restablecer contraseña" disabled={busy} onPress={() => askAbout('reset')} />
                    <PillButton label="Retirar de la institución" disabled={busy} onPress={() => askAbout('remove')} />
                  </View>
                  {confirming === 'role' ? (
                    <Confirmation
                      title={`¿Cambiar el rol de ${m.name} a ${m.role === 'student' ? 'profesor' : 'estudiante'}?`}
                      message={ROLE_CHANGE[m.role === 'student' ? 'teacher' : 'student']}
                      confirmLabel="Sí, cambiar el rol"
                      busy={busy}
                      error={error}
                      onConfirm={() =>
                        void change(() => service.changeRole(m.membershipId, m.role === 'student' ? 'teacher' : 'student'))
                      }
                      onCancel={() => setConfirming(null)}
                    />
                  ) : null}
                  {confirming === 'remove' ? (
                    <Confirmation
                      title={`¿Retirar a ${m.name} de la institución?`}
                      message="Dejará de ver sus secciones, mazos y evaluaciones. Lo que ya hizo se conserva, y puedes reincorporar a esta persona cuando quieras."
                      confirmLabel={busy ? 'Retirando…' : 'Sí, retirar'}
                      busy={busy}
                      error={error}
                      onConfirm={() => void change(() => service.removeMember(m.membershipId))}
                      onCancel={() => setConfirming(null)}
                    />
                  ) : null}
                  {confirming === 'reset' ? (
                    <PasswordReset
                      member={m}
                      onSend={() => service.resetMemberPassword(m.membershipId)}
                      onClose={() => setConfirming(null)}
                    />
                  ) : null}
                  {m.emailEditable ? (
                    <>
                      <TextField
                        label="Correo de la lista de inscritos"
                        value={emailDraft}
                        onChangeText={setEmailDraft}
                        keyboardType="email-address"
                        autoCapitalize="none"
                      />
                      <PillButton
                        label="Corregir correo"
                        disabled={busy || !emailDraft.trim()}
                        onPress={() => void change(() => service.correctEmail(m.userId, emailDraft.trim()))}
                      />
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
        </>
      ) : null}
    </AdminFrame>
  );
}

/**
 * Confirmation of "Restablecer contraseña" (RF-50), inside the member's options so its result is read next to
 * the button. The code goes only to the member's email.
 */
function PasswordReset({ member, onSend, onClose }: { member: Member; onSend: () => Promise<void>; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);

  const send = async () => {
    const done = await run(async () => {
      await onSend();
      return true;
    });
    if (done) setSent(true);
  };

  if (sent) {
    return (
      <View style={styles.list} accessibilityLiveRegion="polite">
        <Notice
          message={`Enviamos un código a ${member.email}. Vence en 15 minutos. ${member.name} debe tocar «¿Olvidaste tu contraseña?» en Ingreso y luego «Ya tengo un código».`}
        />
        <PillButton label="Entendido" onPress={onClose} />
      </View>
    );
  }
  return (
    <View style={styles.list} accessibilityLiveRegion="polite">
      <Text accessibilityRole="header" style={adminStyles.strong}>
        {`¿Restablecer la contraseña de ${member.name}?`}
      </Text>
      <Text style={adminStyles.muted}>
        {`Enviaremos un código a su correo, ${member.email}, para que elija una contraseña nueva. Tú no verás el código. Su contraseña actual sirve hasta que la cambie.`}
      </Text>
      <ErrorNotice message={error} />
      <View style={adminStyles.actions}>
        <PillButton label={busy ? 'Enviando código…' : 'Enviar código'} tone="amber" disabled={busy} onPress={() => void send()} />
        <PillButton label="Cancelar" disabled={busy} onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  importTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  importLine: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  darkLink: { alignSelf: 'flex-start' },
});
