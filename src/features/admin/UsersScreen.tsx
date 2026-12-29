// Pantalla 36 · Usuarios (CU-02, CU-37, RF-02, RF-48, RF-50, RF-56, RF-64, RF-67). Members search, roster import
// from CSV, requests to confirm (one by one or in bulk) and options per member. Area admins only see the
// requests that name their area. The password reset (RF-50) emails a code to the member; the admin never sees it.
// The CSV is a file of the phone or pasted text.
// Visual reference: design/pantallas_png/36_Usuarios.png
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Confirmation } from '../../components/Confirmation';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { Outcome } from '../../components/Outcome';
import { TabSwitch } from '../../components/TabSwitch';
import { TextLink } from '../../components/TextLink';
import type { CsvFile } from '../../services/csvFile';
import type { JoinRequest, Member, MemberFilters, RosterResult } from '../../services/api/admin';
import { colors, fonts } from '../../theme';
import { consequence, type Decision, RequestReview } from '../requests/RequestReview';
import { MAX_ERRORS, moreErrors, RosterFile } from '../roster/RosterFile';
import { LoadGate, OutdatedNotice, useLoad } from '../teacher/parts';
import { AdminFrame, AdminRow, adminStyles, PillButton, SectionHeader } from './AdminFrame';
import type { AdminService } from './adminService';
import { agoText, importSummary, memberLine, requestLine, ROLE_TITLES } from './adminText';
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

/** The most the server sends. */
const MAX_MEMBERS = 200;
/** Under the filters, so an empty list says of what. */
function foundText(n: number, q: string, filter: Filter): string {
  if (n >= MAX_MEMBERS) return `Las primeras ${MAX_MEMBERS} personas. Escribe más datos para encontrar a alguien.`;
  const place = filter === 'all' ? '' : ` en ${FILTERS.find((f) => f.key === filter)?.label}`;
  if (q) return n === 0 ? `No encontramos a nadie con «${q}»${place}.` : `${plural(n, 'persona', 'personas')} con «${q}»${place}.`;
  return n === 0 ? `No hay nadie${place || ' en la institución'}.` : `${plural(n, 'persona', 'personas')}${place}.`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Time without typing before asking the server. */
const TYPING_MS = 300;

export function UsersScreen({ institutionName, service, canManageMembers, visits = 0, now = () => new Date() }: Props) {
  const { busy, result, errorAt, run, show, clear } = useAction();
  const [showImportErrors, setShowImportErrors] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [bulk, setBulk] = useState(false);
  const [openMember, setOpenMember] = useState<number | null>(null);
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

  const page = useLoad(async () => {
    const [{ requests }, last] = await Promise.all([service.requests(), canManageMembers ? service.lastImport() : null]);
    return { requests, lastImport: last?.lastImport ?? null };
  }, visits);
  const q = query.trim();
  /** With what was asked: the answer may be of a text or a filter that already changed. */
  const people = useLoad(
    async () => ({ q, filter, members: canManageMembers ? (await service.members(filterQuery(filter, q))).members : [] }),
    visits,
  );
  const found = people.state.status === 'ready' ? people.state.data : null;
  const isSearching = found !== null && (found.q !== q || found.filter !== filter);

  // It searches while the person types. A filter and an empty field do not wait.
  const asked = useRef({ q, filter });
  const askPeople = people.reload;
  useEffect(() => {
    const before = asked.current;
    if (before.q === q && before.filter === filter) return;
    asked.current = { q, filter };
    const wait = setTimeout(() => void askPeople(), q && before.filter === filter ? TYPING_MS : 0);
    return () => clearTimeout(wait);
  }, [q, filter, askPeople]);

  const refresh = async () => {
    await Promise.all([page.refresh(), people.refresh()]);
  };

  /** Runs a change and loads the screen again when it worked. The error is read at that place. */
  const change = async (at: string, work: () => Promise<unknown>) => {
    const done = await run(at, async () => {
      await work();
      await refresh();
      return true;
    });
    return done === true;
  };
  const changeMember = async (m: Member, done: string, work: () => Promise<unknown>) => {
    if (!(await change(`member:${m.membershipId}`, work))) return;
    setOpenMember(null);
    show(`member:${m.membershipId}`, done);
  };
  /** Its row left the list: how it ended is read above it. */
  const memberGone = result?.at.startsWith('member:') && !found?.members.some((m) => result.at === `member:${m.membershipId}`);

  const askAbout = (what: 'reset' | 'remove' | 'role') => {
    clear();
    setConfirming(what);
  };
  /** `name`: of the only person it is about, whose error is read next to them. */
  const decide = async (decision: Decision, ids: number[], name?: string) => {
    if (await change(name ? `request:${ids[0]}` : 'requests', () => service.decide(ids, decision))) {
      setRejecting(null);
      const what = name ? `la solicitud de ${name}` : plural(ids.length, 'solicitud', 'solicitudes');
      return show('requests', `${decision === 'approve' ? 'Aprobaste' : 'Rechazaste'} ${what}.`);
    }
    // Someone may have been decided elsewhere: the list says it, and the reason stays on screen.
    await page.refresh();
  };

  const validRows = preview ? preview.totalRows - preview.errorCount : 0;

  const membersSection = canManageMembers ? (
    <>
      <SectionHeader title={q ? 'Resultados' : 'Todos'} />
      <TabSwitch tabs={FILTERS} value={filter} accessibilityLabel="Filtrar miembros" onChange={setFilter} />
      {memberGone ? <Outcome result={result} at={result?.at ?? ''} /> : null}
      <LoadGate state={people.state} onRetry={people.reload}>
        {({ members }) => (
          <>
            <Text accessibilityLiveRegion="polite" style={adminStyles.muted}>
              {isSearching ? 'Buscando…' : foundText(members.length, q, filter)}
            </Text>
            {members.map((m) => (
              <View key={m.membershipId} style={styles.list}>
                <AdminRow title={m.name} line={memberLine(m.role, m.status, m.areaName)}>
                  {m.status === 'removed' ? (
                    <PillButton
                      label="Reincorporar"
                      accessibilityLabel={`Reincorporar a ${m.name}`}
                      disabled={busy}
                      onPress={() => void changeMember(m, `Reincorporaste a ${m.name}.`, () => service.reinstateMember(m.membershipId))}
                    />
                  ) : (
                    <PillButton
                      label="Opciones"
                      accessibilityLabel={`Opciones de ${m.name}`}
                      onPress={() => {
                        clear();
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
                        error={errorAt(`member:${m.membershipId}`)}
                        onConfirm={() => {
                          const role = m.role === 'student' ? 'teacher' : 'student';
                          void changeMember(m, `${m.name} ya tiene el rol de ${ROLE_TITLES[role].toLowerCase()}.`, () =>
                            service.changeRole(m.membershipId, role),
                          );
                        }}
                        onCancel={() => setConfirming(null)}
                      />
                    ) : null}
                    {confirming === 'remove' ? (
                      <Confirmation
                        title={`¿Retirar a ${m.name} de la institución?`}
                        message="Dejará de ver sus secciones, mazos y evaluaciones. Lo que ya hizo se conserva, y puedes reincorporar a esta persona cuando quieras."
                        confirmLabel={busy ? 'Retirando…' : 'Sí, retirar'}
                        busy={busy}
                        error={errorAt(`member:${m.membershipId}`)}
                        onConfirm={() =>
                          void changeMember(m, `Retiraste a ${m.name} de la institución.`, () => service.removeMember(m.membershipId))
                        }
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
                          onPress={() => {
                            setConfirming(null);
                            const email = emailDraft.trim();
                            void changeMember(m, `Guardamos el correo ${email}.`, () => service.correctEmail(m.userId, email));
                          }}
                        />
                      </>
                    ) : null}
                  </View>
                ) : null}
                {/* The open questions say by themselves why they failed. */}
                {openMember === m.membershipId && confirming ? null : <Outcome result={result} at={`member:${m.membershipId}`} />}
              </View>
            ))}
          </>
        )}
      </LoadGate>
    </>
  ) : null;

  return (
    <AdminFrame overline={`Administrador · ${institutionName}`} title="Usuarios">
      <OutdatedNotice reason={page.outdated ?? people.outdated} onRetry={() => void refresh()} />
      <LoadGate state={page.state} onRetry={() => void Promise.all([page.reload(), people.reload()])}>
        {({ requests, lastImport }) => (
          <>
            {canManageMembers ? (
              <>
                <TextField
                  label="Buscar usuario"
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  placeholder="Nombre, correo o cédula"
                  maxLength={120}
                  autoCapitalize="none"
                />
                {q ? membersSection : null}
                <Button3D label="Importar CSV" size="secondary" tone="dark" onPress={() => setImporting((v) => !v)} />
                <Outcome result={result} at="imported" />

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
                        const sent = await run('preview', () => service.previewRoster(source));
                        // It is of what was sent, not of a text changed meanwhile.
                        if (sent && latest.current === source) setPreview(sent.roster);
                      }}
                    />
                    <Outcome result={result} at="preview" />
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
                              const sent = await run('importing', async () => {
                                const answer = await service.importRoster(source, file ? file.name : fileName.trim() || null);
                                await refresh();
                                return answer;
                              });
                              if (!sent) return;
                              setImporting(false);
                              setPreview(null);
                              setCsv('');
                              setFile(null);
                              show(
                                'imported',
                                importSummary({
                                  fileName: sent.roster.fileName,
                                  created: sent.roster.created,
                                  loaded: sent.roster.loaded,
                                  errors: sent.roster.errorCount,
                                }),
                              );
                            }}
                          />
                        ) : null}
                        <Outcome result={result} at="importing" />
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
                clear();
                setBulk((v) => !v);
                setRejecting(null);
              }}
            />
            <Outcome result={result} at="requests" />
            {/* Someone else decided it and its row left the list: the reason is read here. */}
            {result?.at.startsWith('request:') && !requests.some((r) => result.at === `request:${r.membershipId}`) ? (
              <Outcome result={result} at={result.at} />
            ) : null}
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
                      onPress={() => void decide('approve', [r.membershipId], r.name)}
                    />
                    <PillButton
                      label="Rechazar"
                      accessibilityLabel={`Rechazar a ${r.name}`}
                      disabled={busy}
                      onPress={() => {
                        clear();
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
                      error={errorAt(`request:${r.membershipId}`)}
                      onConfirm={() => void decide('reject', [r.membershipId], r.name)}
                      onCancel={() => setRejecting(null)}
                    />
                  ) : (
                    <Outcome result={result} at={`request:${r.membershipId}`} />
                  )}
                </View>
              ))
            )}

            {q ? null : membersSection}
          </>
        )}
      </LoadGate>
    </AdminFrame>
  );
}

/**
 * Confirmation of "Restablecer contraseña" (RF-50), inside the member's options so its result is read next to
 * the button. The code goes only to the member's email.
 */
function PasswordReset({ member, onSend, onClose }: { member: Member; onSend: () => Promise<void>; onClose: () => void }) {
  const { busy, result, run } = useAction();
  const [sent, setSent] = useState(false);

  const send = async () => {
    const done = await run('send', async () => {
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
      <View style={adminStyles.actions}>
        <PillButton label={busy ? 'Enviando código…' : 'Enviar código'} tone="amber" disabled={busy} onPress={() => void send()} />
        <PillButton label="Cancelar" disabled={busy} onPress={onClose} />
      </View>
      <Outcome result={result} at="send" />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  importTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  importLine: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  darkLink: { alignSelf: 'flex-start' },
});
