// Pantalla 26 · Invitar a la sección (RF-45, RF-48, RF-63, RF-65, CU-37): code, link
// <address of the server>/u/<CODE> and QR to project in class, join mode, roster CSV, capacity, expiry and a new code.
// The CSV is a file of the phone or pasted text.
// Visual reference: design/pantallas_png/26_Invitar_a_la_seccion.png
import { useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { NewCodeConfirmation } from '../../components/Confirmation';
import { FieldError } from '../../components/form/FieldError';
import { TextField } from '../../components/form/TextField';
import { OptionRow } from '../../components/OptionRow';
import { Outcome, useResult } from '../../components/Outcome';
import { ApiError } from '../../services/api/client';
import type { CsvFile } from '../../services/csvFile';
import type { RosterPreview, SectionHeader } from '../../services/api/teacher';
import { colors, fonts, spacing, typography } from '../../theme';
import { MAX_ERRORS, moreErrors, RosterFile } from '../roster/RosterFile';
import { LoadGate, OutdatedNotice, QrCode, SectionTitle, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { errorMessage, JOIN_MODES, plural, shortDate } from './texts';

type Props = {
  client: TeacherClient;
  sectionId: number;
  onBack: () => void;
  /** Opens the share sheet with the full link (https://<address of the server>/u/<CODE>). */
  onShare: (url: string, code: string) => void;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** To read it: browsers add the https:// themselves. */
const shortLink = (s: SectionHeader) => s.inviteLink.replace(/^https:\/\//, '');
/** It is already large, and cut in two lines it reads as two codes. */
const CODE_FITS = { numberOfLines: 1, maxFontSizeMultiplier: 1.5 } as const;
const place = (s: SectionHeader) => `${s.subjectCode} · ${s.sectionName}`;

function expiryText(s: SectionHeader) {
  if (!s.codeExpiresOn) return 'No vence';
  return `${s.codeExpired ? 'Venció' : 'Vence'} el ${shortDate(s.codeExpiresOn)}`;
}

export function InviteScreen({ client, sectionId, onBack, onShare }: Props) {
  const isLargeLetter = useWindowDimensions().fontScale > 1.4;
  const { state, outdated, reload, refresh, setData } = useLoad(() => client.section(sectionId));
  const { result, show, clear } = useResult();
  const [busy, setBusy] = useState(false);
  const [projecting, setProjecting] = useState(false);
  const [confirmCode, setConfirmCode] = useState(false);
  const [editing, setEditing] = useState(false);
  const [capacityText, setCapacityText] = useState('');
  const [expiryInput, setExpiryInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [rosterOpen, setRosterOpen] = useState(false);
  const [csv, setCsv] = useState('');
  /** Used instead of the pasted text, which stays as it was. */
  const [file, setFile] = useState<CsvFile | null>(null);
  const source = file?.text ?? csv;
  const latest = useRef(source);
  latest.current = source;
  const [preview, setPreview] = useState<RosterPreview | null>(null);

  const ready = state.status === 'ready' ? state.data : null;
  const replaceHeader = (section: SectionHeader) => {
    if (ready) setData({ ...ready, section });
  };
  /** Runs a change; how it ended is read at that place. */
  const run = async (at: string, work: () => Promise<void>) => {
    clear();
    setFieldErrors({});
    setBusy(true);
    try {
      await work();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) setFieldErrors(err.fields);
      show(at, errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const subtitle = (s: SectionHeader) =>
    s.capacity === null
      ? `${place(s)} · ${plural(s.activeCount, 'inscrito', 'inscritos')}`
      : `${place(s)} · ${s.activeCount} de ${s.capacity} cupos`;

  const openEditor = (s: SectionHeader) => {
    setCapacityText(s.capacity === null ? '' : String(s.capacity));
    setExpiryInput(s.codeExpiresOn ?? '');
    setFieldErrors({});
    setEditing(true);
  };

  const saveLimits = () => {
    const capacityRaw = capacityText.trim();
    const expiryRaw = expiryInput.trim();
    const local: Record<string, string> = {};
    if (capacityRaw && !/^\d+$/.test(capacityRaw)) local.capacity = 'Escribe un número entero o deja el campo vacío.';
    if (expiryRaw && !DATE.test(expiryRaw)) local.codeExpiresOn = 'Escribe la fecha como AAAA-MM-DD o deja el campo vacío.';
    setFieldErrors(local);
    if (Object.keys(local).length > 0) return;
    run('limits', async () => {
      const section = await client.updateJoinSettings(sectionId, {
        capacity: capacityRaw ? Number(capacityRaw) : null,
        codeExpiresOn: expiryRaw || null,
      });
      replaceHeader(section);
      setEditing(false);
      show('limits', 'Guardamos el cupo y el vencimiento.');
    });
  };

  return (
    <TeacherFrame title="Invitar" subtitle={ready ? subtitle(ready.section) : undefined} onBack={onBack}>
      <OutdatedNotice reason={outdated} onRetry={refresh} />
      <LoadGate state={state} onRetry={reload}>
        {({ section }) => (
          <>
            <Card3D>
              <View style={[t.cardBody, styles.invitation]}>
                <Text style={t.onLightSecondary}>Código</Text>
                <Text {...CODE_FITS} style={styles.code} accessibilityLabel={`Código ${section.joinCode.split('').join(' ')}`}>
                  {section.joinCode}
                </Text>
                <QrCode value={section.inviteLink} size={180} label={`Código QR para unirse a ${place(section)}`} />
                <Text style={[t.onLightStrong, styles.link]}>{shortLink(section)}</Text>
                <Text style={[t.onLightSecondary, section.codeExpired ? styles.expired : null]}>{expiryText(section)}</Text>
              </View>
            </Card3D>
            <View style={[styles.actions, isLargeLetter && styles.actionsStacked]}>
              <Button3D
                label="Compartir enlace"
                size="secondary"
                tone="amber"
                onPress={() => onShare(section.inviteLink, section.joinCode)}
                style={isLargeLetter ? null : t.grow}
              />
              <Button3D label="Proyectar QR" size="secondary" tone="dark" onPress={() => setProjecting(true)} style={isLargeLetter ? null : t.grow} />
            </View>

            <SectionTitle>¿Quién puede entrar?</SectionTitle>
            {JOIN_MODES.map((mode) => (
              <OptionRow
                key={mode.key}
                title={mode.title}
                description={mode.description}
                selected={section.joinMode === mode.key}
                onPress={() => {
                  if (busy || section.joinMode === mode.key) return;
                  run('joinMode', async () => {
                    replaceHeader(await client.updateJoinSettings(sectionId, { joinMode: mode.key }));
                    show('joinMode', 'Guardamos el modo de ingreso.');
                  });
                }}
              />
            ))}
            <Outcome result={result} at="joinMode" />

            <Card3D tone="dark">
              <View style={t.row}>
                <View style={t.grow}>
                  <Text style={t.onDark}>Lista de inscritos</Text>
                  <Text style={t.onDarkSecondary}>
                    {`${plural(section.invitedCount, 'persona invitada', 'personas invitadas')} · cargada por CSV`}
                  </Text>
                </View>
                <Button3D label="Actualizar" size="secondary" tone="white" onPress={() => setRosterOpen((v) => !v)} />
              </View>
            </Card3D>
            <Outcome result={result} at="imported" />
            {rosterOpen ? (
              <View style={styles.panel}>
                <Text style={t.onDarkSecondary}>
                  Elige un archivo CSV con las columnas cedula, nombres, apellidos y correo, de hasta 2000 filas. Desde aquí
                  solo se cargan estudiantes.
                </Text>
                <RosterFile
                  file={file}
                  disabled={busy}
                  onChange={(f) => {
                    setFile(f);
                    setPreview(null);
                    setFieldErrors({});
                  }}
                />
                {file ? (
                  <FieldError message={fieldErrors.csv} />
                ) : (
                  <>
                    <Text style={t.onDarkSecondary}>También puedes pegar aquí el contenido del archivo.</Text>
                    <TextField
                      label="Contenido del archivo CSV"
                      value={csv}
                      onChangeText={(text) => {
                        setCsv(text);
                        setPreview(null);
                      }}
                      multiline
                      autoCapitalize="none"
                      autoCorrect={false}
                      error={fieldErrors.csv}
                    />
                  </>
                )}
                <Button3D
                  label="Revisar archivo"
                  size="secondary"
                  tone="dark"
                  disabled={busy || source.trim() === ''}
                  onPress={() =>
                    run('preview', async () => {
                      const read = await client.previewRoster(sectionId, source);
                      // It is of what was sent, not of a text changed meanwhile.
                      if (latest.current === source) setPreview(read);
                    })
                  }
                />
                <Outcome result={fieldErrors.csv ? null : result} at="preview" />
                {preview ? (
                  <View style={styles.panel}>
                    <Text style={t.onDark}>
                      {`${plural(preview.validCount, 'fila lista', 'filas listas')} · ${preview.errorCount} con error`}
                    </Text>
                    {preview.rows
                      .filter((r) => r.status === 'error')
                      .slice(0, MAX_ERRORS)
                      .map((r) => (
                        <Text key={r.line} style={styles.rowError}>{`Fila ${r.line}: ${r.error}`}</Text>
                      ))}
                    {moreErrors(preview.errorCount) ? <Text style={styles.rowError}>{moreErrors(preview.errorCount)}</Text> : null}
                    {preview.validCount > 0 ? (
                      <Button3D
                        label={`Cargar ${plural(preview.validCount, 'persona', 'personas')}`}
                        tone="amber"
                        disabled={busy}
                        onPress={() =>
                          run('import', async () => {
                            const loaded = await client.importRoster(sectionId, source);
                            setPreview(null);
                            setCsv('');
                            setFile(null);
                            setRosterOpen(false);
                            await refresh();
                            show(
                              'imported',
                              `Cargamos ${plural(loaded.imported, 'persona', 'personas')}: ${plural(
                                loaded.invited,
                                'invitada',
                                'invitadas',
                              )} y ${plural(loaded.activated, 'ya inscrita', 'ya inscritas')}.`,
                            );
                          })
                        }
                      />
                    ) : null}
                    <Outcome result={fieldErrors.csv ? null : result} at="import" />
                  </View>
                ) : null}
              </View>
            ) : null}

            <Card3D tone="dark">
              <View style={t.row}>
                <View style={t.grow}>
                  <Text style={t.onDark}>Cupo y vencimiento</Text>
                  <Text style={t.onDarkSecondary}>
                    {`${section.capacity === null ? 'Sin límite de cupo' : plural(section.capacity, 'estudiante', 'estudiantes')} · ${
                      section.codeExpiresOn ? `hasta el ${shortDate(section.codeExpiresOn)}` : 'sin vencimiento'
                    }`}
                  </Text>
                </View>
                <Button3D label="Editar" size="secondary" tone="white" onPress={() => openEditor(section)} />
              </View>
            </Card3D>
            {editing ? (
              <View style={styles.panel}>
                <TextField
                  label="Cupo (vacío: sin límite)"
                  value={capacityText}
                  onChangeText={setCapacityText}
                  keyboardType="number-pad"
                  error={fieldErrors.capacity}
                />
                <TextField
                  label="Vence el (AAAA-MM-DD, vacío: no vence)"
                  value={expiryInput}
                  onChangeText={setExpiryInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={fieldErrors.codeExpiresOn}
                />
                <Button3D label="Guardar" size="secondary" tone="amber" disabled={busy} onPress={saveLimits} />
              </View>
            ) : null}
            <Outcome result={fieldErrors.capacity || fieldErrors.codeExpiresOn ? null : result} at="limits" />

            {confirmCode ? (
              <NewCodeConfirmation
                busy={busy}
                error={result?.at === 'code' && result.tone === 'error' ? result.message : null}
                onConfirm={() =>
                  run('code', async () => {
                    const section = await client.regenerateCode(sectionId);
                    replaceHeader(section);
                    setConfirmCode(false);
                    show('code', `Listo: el código nuevo es ${section.joinCode}.`);
                  })
                }
                onCancel={() => setConfirmCode(false)}
              />
            ) : (
              <>
                <Button3D
                  label="Generar código nuevo"
                  tone="dark"
                  onPress={() => {
                    clear();
                    setConfirmCode(true);
                  }}
                />
                <Outcome result={result} at="code" />
              </>
            )}

            <Modal visible={projecting} animationType="fade" onRequestClose={() => setProjecting(false)}>
              <ScrollView style={styles.projectorPage} contentContainerStyle={styles.projector}>
                <Text style={styles.projectorTitle}>{place(section)}</Text>
                <QrCode value={section.inviteLink} size={300} label="Código QR ampliado para proyectar en clase" />
                <Text {...CODE_FITS} style={styles.projectorCode}>{section.joinCode}</Text>
                <Text style={styles.projectorLink}>{shortLink(section)}</Text>
                <Button3D label="Cerrar" tone="dark" onPress={() => setProjecting(false)} />
              </ScrollView>
            </Modal>
          </>
        )}
      </LoadGate>
    </TeacherFrame>
  );
}

const styles = StyleSheet.create({
  invitation: { alignItems: 'center' },
  // The whole width, so a long address continues on the next line.
  link: { alignSelf: 'stretch', textAlign: 'center' },
  code: { fontFamily: fonts.display, fontSize: 40, letterSpacing: 6, color: colors.textOnLight },
  expired: { color: colors.warningOnLight },
  actions: { flexDirection: 'row', gap: 12 },
  actionsStacked: { flexDirection: 'column' },
  panel: { gap: 12 },
  rowError: { ...typography.secondary, color: colors.amber },
  projectorPage: { flex: 1, backgroundColor: colors.white },
  // It scrolls: with a large letter and a long address it is taller than the phone.
  projector: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: spacing.screenX,
    paddingVertical: 48,
  },
  projectorTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.textOnLight, textAlign: 'center' },
  projectorCode: { fontFamily: fonts.display, fontSize: 48, letterSpacing: 8, color: colors.textOnLight },
  projectorLink: { fontFamily: fonts.bodySemi, fontSize: 18, color: colors.textOnLight, alignSelf: 'stretch', textAlign: 'center' },
});
