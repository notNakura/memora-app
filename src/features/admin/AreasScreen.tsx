// Pantalla 34 · Áreas y administradores (CU-34, RF-58, RF-61, RF-63; CU-37 5a). The institution code with
// its join mode, the areas with their admins and the admins of the institution. The last institution admin
// cannot drop the role (tr_keep_one_institution_admin); the server answers LAST_ADMIN.
// Visual reference: design/pantallas_png/34_Areas_y_administradores.png
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Confirmation, NewCodeConfirmation } from '../../components/Confirmation';
import { DateField } from '../../components/form/DateField';
import { TextField } from '../../components/form/TextField';
import { OptionRow } from '../../components/OptionRow';
import { Outcome } from '../../components/Outcome';
import { Revealed } from '../../components/Reveal';
import { TextLink } from '../../components/TextLink';
import { useCopy } from '../../components/useCopy';
import type { AdminEntry, AreaEntry, Candidate, JoinMode } from '../../services/api/admin';
import { colors, fonts } from '../../theme';
import { LoadGate, OutdatedNotice, useLoad } from '../teacher/parts';
import { AdminFrame, AdminRow, adminStyles, PillButton, SectionHeader } from './AdminFrame';
import { AdminPicker } from './AdminPicker';
import type { AdminService } from './adminService';
import { adminScope, areaLine, JOIN_MODES, joinLine, removalText } from './adminText';
import { FirstSteps } from './FirstSteps';
import { firstSteps, type StepTarget } from './setupSteps';
import { useAction } from './useAction';

export const LAST_ADMIN_NOTE =
  'La institución siempre conserva al menos un administrador: el último no puede quitarse el rol.';

type Service = Pick<
  AdminService,
  | 'overview'
  | 'candidates'
  | 'members'
  | 'createArea'
  | 'renameArea'
  | 'deleteArea'
  | 'assignAdmin'
  | 'removeAdmin'
  | 'updateJoin'
  | 'regenerateCode'
>;

type Props = {
  institutionName: string;
  service: Service;
  /** Opens the first step that is done in another tab. */
  onOpenStep?: (target: Exclude<StepTarget, 'area'>) => void;
  /** Grows each time the person is back on this tab. */
  visits?: number;
  /** At the right of the title. */
  action?: ReactNode;
};

type Form = 'join' | 'newArea' | 'rename';
const AREA_NAME_REQUIRED = 'Escribe el nombre del área.';

/** Who is being named admin: an area (areaId) or the whole institution (null). */
type Picking = { areaId: number | null } | null;

export function AreasScreen({ institutionName, service, onOpenStep, visits = 0, action }: Props) {
  // The subjects of each area and who can be an admin change in other tabs.
  const { state, outdated, reload, refresh } = useLoad(() => service.overview(), visits);
  const data = state.status === 'ready' ? state.data : null;
  const { busy, result, errorAt, fields, run, show, clear } = useAction();
  /** The form sent last: its errors go under its fields. */
  const [sent, setSent] = useState<Form | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [newArea, setNewArea] = useState<string | null>(null);
  const [openArea, setOpenArea] = useState<number | null>(null);
  const [rename, setRename] = useState('');
  const [picking, setPicking] = useState<Picking>(null);
  const [confirmCode, setConfirmCode] = useState(false);
  /** Whose role is about to be removed. `stays`: they have another role here; null while it is not known. */
  const [removing, setRemoving] = useState<{ admin: AdminEntry; stays: boolean | null } | null>(null);

  const copy = useCopy(data?.join.code ?? '', 'el código de la institución');

  /** Runs a change and loads the screen again when it worked. The error is read at that place, or in its field. */
  const change = async <T,>(at: string, work: () => Promise<T>, form: Form | null = null): Promise<T | undefined> => {
    setSent(form);
    setLocalError(null);
    return run(at, async () => {
      const done = await work();
      await refresh();
      return done;
    });
  };

  /** Marks a field of the form without asking the server. */
  const refuse = (form: Form, message: string) => {
    clear();
    setSent(form);
    setLocalError(message);
  };
  const fieldError = (form: Form, field: string) => (sent === form ? (localError ?? fields[field]) : undefined);
  /** Nothing here when the field already says it. */
  const formResult = (form: Form, field: string) => (fieldError(form, field) ? null : result);

  const saveJoinMode = async (joinMode: JoinMode) => {
    if (busy || joinMode === data?.join.joinMode) return;
    if (await change('joinMode', () => service.updateJoin({ joinMode }))) show('joinMode', 'Guardamos el modo de ingreso.');
  };
  const saveExpiry = async () => {
    if (await change('expiry', () => service.updateJoin({ codeExpiresOn: expiry }), 'join'))
      show('expiry', expiry ? 'Guardamos el vencimiento.' : 'Guardado: el código no vence.');
  };
  const newCode = async () => {
    const done = await change('code', () => service.regenerateCode());
    if (!done) return;
    setConfirmCode(false);
    show('code', `Listo: el código nuevo es ${done.join.code}.`);
  };
  const saveNewArea = async () => {
    const name = (newArea ?? '').trim();
    if (!name) return refuse('newArea', AREA_NAME_REQUIRED);
    if (!(await change('newArea', () => service.createArea(name), 'newArea'))) return;
    setNewArea(null);
    show('areas', `Creamos el área ${name}.`);
  };
  const saveRename = async (areaId: number) => {
    const name = rename.trim();
    if (!name) return refuse('rename', AREA_NAME_REQUIRED);
    if (await change('area', () => service.renameArea(areaId, name), 'rename')) show('area', 'Guardamos el nombre.');
  };
  const removeArea = async (area: AreaEntry) => {
    const done = await change('area', async () => {
      await service.deleteArea(area.areaId);
      return true;
    });
    if (!done) return;
    setOpenArea(null);
    show('areas', `Eliminamos el área ${area.name}.`);
  };
  const assign = async (person: Candidate, area: AreaEntry | null) => {
    if (!(await change('assign', () => service.assignAdmin(person.userId, area?.areaId ?? null)))) return;
    setPicking(null);
    show(area ? 'areaAdmin' : 'admins', `${person.name} ya administra ${area ? `el área ${area.name}` : 'toda la institución'}.`);
  };
  const removeRole = async (admin: AdminEntry) => {
    const done = await change('removal', async () => {
      await service.removeAdmin(admin.membershipId);
      return true;
    });
    if (!done) return;
    setRemoving(null);
    show('admins', `${admin.name} ya no administra ${adminScope(admin)}.`);
  };

  const askToRemove = async (admin: AdminEntry) => {
    clear();
    const other = data?.admins.some((a) => a.userId === admin.userId && a.membershipId !== admin.membershipId) ?? false;
    setRemoving({ admin, stays: other || null });
    if (other) return;
    const found = await service.members({ q: admin.name, status: 'active' }).catch(() => null);
    if (!found) return;
    const stays = found.members.some((m) => m.userId === admin.userId && m.membershipId !== admin.membershipId);
    setRemoving((now) => (now?.admin === admin ? { admin, stays } : now));
  };

  const startNewArea = () => {
    clear();
    setNewArea('');
    setSent(null);
  };
  const startPicking = (areaId: number | null) => {
    clear();
    setPicking({ areaId });
  };

  const institutionAdmins = data?.admins.filter((a) => a.areaId === null) ?? [];

  const picker = (area: AreaEntry | null) =>
    picking && picking.areaId === (area?.areaId ?? null) ? (
      <AdminPicker
        key={picking.areaId ?? 'institution'}
        service={service}
        areaId={picking.areaId}
        admins={data?.admins ?? []}
        busy={busy}
        result={result}
        onPick={(person) => void assign(person, area)}
        onCancel={() => setPicking(null)}
      />
    ) : null;

  return (
    <AdminFrame overline="Administrador de la institución" title={institutionName} action={action}>
      <OutdatedNotice reason={outdated} onRetry={refresh} />
      <LoadGate state={state} onRetry={reload}>
        {(data) => (
          <>
            <Card3D tone="amber">
              <View style={styles.codeCard}>
                <View style={styles.codeText}>
                  <Text style={styles.codeLabel}>Código de la institución</Text>
                  {/* Cut in two lines it would read as two codes. */}
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={styles.code} accessibilityLabel={`Código ${data.join.code.split('').join(' ')}`}>
                    {data.join.code}
                  </Text>
                  <Text style={styles.codeLine}>{joinLine(data.join.joinMode, data.join.pendingCount)}</Text>
                  {data.join.codeExpired ? <Text style={styles.codeLine}>El código venció.</Text> : null}
                </View>
                <PillButton onLight {...copy} />
                <PillButton
                  label="Ingreso"
                  onLight
                  onPress={() => {
                    setJoinOpen((v) => !v);
                    setExpiry(data.join.codeExpiresOn);
                    setConfirmCode(false);
                    clear();
                  }}
                />
              </View>
            </Card3D>

            {joinOpen ? (
              <View style={adminStyles.panel}>
                <View accessibilityRole="radiogroup" accessibilityLabel="Modo de ingreso" style={styles.list}>
                  {JOIN_MODES.map((m) => (
                    <OptionRow
                      key={m.value}
                      title={m.title}
                      description={m.description}
                      selected={data.join.joinMode === m.value}
                      onPress={() => void saveJoinMode(m.value)}
                    />
                  ))}
                </View>
                <Outcome result={result} at="joinMode" />
                <View style={styles.date}>
                  <DateField
                    label="El código vence"
                    value={expiry}
                    onChange={setExpiry}
                    onClear={() => setExpiry(null)}
                    empty="No vence"
                    minimumDate={new Date()}
                    error={fieldError('join', 'codeExpiresOn')}
                  />
                </View>
                <View style={adminStyles.actions}>
                  <PillButton label="Guardar vencimiento" disabled={busy} onPress={() => void saveExpiry()} />
                </View>
                <Outcome result={formResult('join', 'codeExpiresOn')} at="expiry" />
                {confirmCode ? (
                  <NewCodeConfirmation
                    busy={busy}
                    error={errorAt('code')}
                    onConfirm={() => void newCode()}
                    onCancel={() => setConfirmCode(false)}
                  />
                ) : (
                  <>
                    <View style={adminStyles.actions}>
                      <PillButton
                        label="Generar código nuevo"
                        disabled={busy}
                        onPress={() => {
                          clear();
                          setConfirmCode(true);
                        }}
                      />
                    </View>
                    <Outcome result={result} at="code" />
                  </>
                )}
              </View>
            ) : null}

            <FirstSteps
              steps={firstSteps(data)}
              onOpen={({ target }) => (target === 'area' ? startNewArea() : onOpenStep?.(target))}
            />

            <SectionHeader title="Áreas" action="Nueva área" onAction={startNewArea} />
            <Outcome result={result} at="areas" />
            {newArea !== null ? (
              <Revealed style={adminStyles.panel}>
                <TextField
                  label="Nombre del área"
                  value={newArea}
                  onChangeText={setNewArea}
                  placeholder="Odontología"
                  error={fieldError('newArea', 'name')}
                />
                <Button3D
                  label="Guardar área"
                  size="secondary"
                  tone="amber"
                  disabled={busy}
                  onPress={() => void saveNewArea()}
                />
                <Outcome result={formResult('newArea', 'name')} at="newArea" />
                <TextLink label="Cancelar" onPress={() => setNewArea(null)} />
              </Revealed>
            ) : null}
            {data.areas.length === 0 ? (
              <Text style={adminStyles.muted}>
                Aún no hay áreas. Crea facultades, escuelas o programas para organizar las materias.
              </Text>
            ) : null}
            {data.areas.map((area) => (
              <View key={area.areaId} style={styles.list}>
                <Card3D
                  tone="white"
                  accessibilityLabel={`Abrir ${area.name}. ${areaLine(area)}`}
                  onPress={() => {
                    clear();
                    setOpenArea(openArea === area.areaId ? null : area.areaId);
                    setRename(area.name);
                    setSent(null);
                    setPicking(null);
                  }}
                >
                  <Text style={styles.areaName}>{area.name}</Text>
                  <Text style={styles.areaLine}>{areaLine(area)}</Text>
                </Card3D>
                {openArea === area.areaId ? (
                  <View style={adminStyles.panel}>
                    <PillButton
                      label="Asignar administrador"
                      tone="amber"
                      disabled={busy}
                      onPress={() => startPicking(area.areaId)}
                    />
                    <Outcome result={result} at="areaAdmin" />
                    {picker(area)}
                    <TextField label="Nombre del área" value={rename} onChangeText={setRename} error={fieldError('rename', 'name')} />
                    <View style={adminStyles.actions}>
                      <PillButton label="Guardar nombre" disabled={busy} onPress={() => void saveRename(area.areaId)} />
                      <PillButton label="Eliminar área" disabled={busy} onPress={() => void removeArea(area)} />
                    </View>
                    <Outcome result={formResult('rename', 'name')} at="area" />
                  </View>
                ) : null}
              </View>
            ))}

            <SectionHeader title="Administradores" action="Agregar" onAction={() => startPicking(null)} />
            <Outcome result={result} at="admins" />
            {picker(null)}
            {data.admins.map((admin) => {
              const lastOne = admin.areaId === null && institutionAdmins.length === 1;
              return (
                <View key={admin.membershipId} style={styles.list}>
                  <AdminRow title={admin.name} line={admin.areaName ? `Área de ${admin.areaName}` : 'Toda la institución'}>
                    {lastOne ? null : (
                      <PillButton
                        label="Quitar rol"
                        accessibilityLabel={`Quitar rol a ${admin.name}`}
                        disabled={busy}
                        onPress={() => void askToRemove(admin)}
                      />
                    )}
                  </AdminRow>
                  {removing?.admin.membershipId === admin.membershipId ? (
                    <Confirmation
                      title={`¿Quitar el rol a ${admin.name}?`}
                      message={removalText(admin, removing.stays)}
                      confirmLabel="Sí, quitar el rol"
                      busy={busy}
                      error={errorAt('removal')}
                      onConfirm={() => void removeRole(admin)}
                      onCancel={() => setRemoving(null)}
                    />
                  ) : null}
                </View>
              );
            })}
            <Text style={adminStyles.muted}>{LAST_ADMIN_NOTE}</Text>
          </>
        )}
      </LoadGate>
    </AdminFrame>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  // The field takes the width of its row.
  date: { flexDirection: 'row' },
  codeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  codeText: { flex: 1, minWidth: 180, gap: 2 },
  codeLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textOnLight },
  code: { fontFamily: fonts.display, fontSize: 30, letterSpacing: 2, color: colors.textOnLight },
  codeLine: { fontFamily: fonts.body, fontSize: 14, color: colors.textOnLight },
  areaName: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnLight },
  areaLine: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnLight },
});
