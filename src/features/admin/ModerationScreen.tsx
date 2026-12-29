// Pantalla 37 · Moderación y bitácora (CU-29, CU-32, RF-49, RF-54). Public decks and cards reported as
// inappropriate (hide, restore or keep) and the audit log of the institution. The log is read from the
// server only; it is never stored on the phone (docs/07_sincronizacion.md).
// Visual reference: design/pantallas_png/37_Moderacion_y_bitacora.png
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { SelectField } from '../../components/form/SelectField';
import { Outcome } from '../../components/Outcome';
import { TextLink } from '../../components/TextLink';
import type { AuditEntry, ReportedCard, ReportedDeck } from '../../services/api/admin';
import { colors, fonts } from '../../theme';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { type CardPicture, pictureOf } from '../cardImages/zones';
import { LoadGate, OutdatedNotice, useLoad } from '../teacher/parts';
import { AdminFrame, AdminRow, adminStyles, PillButton, SectionHeader } from './AdminFrame';
import type { AdminService } from './adminService';
import { AUDIT_GROUPS, auditDescription, auditDetail } from './adminText';
import { useAction } from './useAction';

type Service = Pick<AdminService, 'reported' | 'deckAction' | 'cardAction' | 'audit'>;
type Props = {
  institutionName: string;
  service: Service;
  /** Grows each time the person is back on this tab. */
  visits?: number;
  now?: () => Date;
};

const PAGE = 30;
const ALL = 'all';
const GROUP_OPTIONS = [{ value: ALL, label: 'Todas las acciones' }, ...AUDIT_GROUPS.map((g) => ({ value: g.title, label: g.title }))];

type LogPage = { entries: AuditEntry[]; nextBefore: string | null };
const newestFirst = (a: AuditEntry, b: AuditEntry) => Number(b.auditId) - Number(a.auditId);

/**
 * A page of the log. The server filters by one action: a group is the newest of the pages of its actions, all read from the
 * same cursor, so no entry is skipped or repeated.
 */
async function readLog(service: Pick<AdminService, 'audit'>, group: string, action: string, before?: string): Promise<LogPage> {
  const actions = AUDIT_GROUPS.find((g) => g.title === group)?.actions;
  if (!actions || action !== ALL) return service.audit({ action: action === ALL ? undefined : action, before, limit: PAGE });
  const pages = await Promise.all(actions.map((a) => service.audit({ action: a.value, before, limit: PAGE })));
  const all = pages.flatMap((p) => p.entries).sort(newestFirst);
  const entries = all.slice(0, PAGE);
  const isMore = all.length > PAGE || pages.some((p) => p.nextBefore !== null);
  return { entries, nextBefore: isMore ? entries[entries.length - 1].auditId : null };
}

const times = (n: number) => (n === 1 ? '1 vez' : `${n} veces`);
const deckLine = (d: ReportedDeck) =>
  `${d.visibility === 'institution' ? 'Público para toda la institución' : 'Público para su sección'} · ` +
  `${d.cardCount} ${d.cardCount === 1 ? 'tarjeta' : 'tarjetas'} · ` +
  `${d.studentCount} ${d.studentCount === 1 ? 'estudiante lo usa' : 'estudiantes lo usan'}`;

export function ModerationScreen({ institutionName, service, visits = 0, now = () => new Date() }: Props) {
  const { busy, result, run, show, clear } = useAction();
  const [group, setGroup] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const reported = useLoad(() => service.reported(), visits);
  const filter = `${group}/${action}`;
  /** With its filter: the answer may be of one that already changed. What was done in the other tabs is in the log. */
  const log = useLoad(async () => ({ filter, ...(await readLog(service, group, action)) }), visits);
  const logState = log.state.status === 'ready' && log.state.data.filter !== filter ? { status: 'loading' as const } : log.state;
  const shownFilter = useRef(filter);
  shownFilter.current = filter;

  const askLog = log.reload;
  const asked = useRef(filter);
  useEffect(() => {
    if (asked.current === filter) return;
    asked.current = filter;
    void askLog();
  }, [filter, askLog]);

  const chosen = AUDIT_GROUPS.find((g) => g.title === group);
  const chooseGroup = (value: string) => {
    clear();
    setGroup(value);
    setAction(ALL);
  };
  const seeMore = async (shown: LogPage) => {
    const next = await run('more', () => readLog(service, group, action, shown.nextBefore ?? undefined));
    if (next && shownFilter.current === filter) log.setData({ filter, entries: [...shown.entries, ...next.entries], nextBefore: next.nextBefore });
  };

  const refresh = async () => {
    await Promise.all([reported.refresh(), log.refresh()]);
  };
  /** The result is read next to the deck or card, or above the list when it left. */
  const act = async (at: string, done: string, work: () => Promise<unknown>) => {
    const worked = await run(at, async () => {
      await work();
      await refresh();
      return true;
    });
    if (worked) show(at, done);
  };
  const itemGone = (data: { decks: ReportedDeck[]; cards: ReportedCard[] }) =>
    /^(deck|card):/.test(result?.at ?? '') &&
    !data.decks.some((d) => result?.at === `deck:${d.deckId}`) &&
    !data.cards.some((c) => result?.at === `card:${c.cardId}`);

  return (
    <AdminFrame overline={`Administrador · ${institutionName}`} title="Moderación">
      <OutdatedNotice reason={reported.outdated ?? log.outdated} onRetry={() => void refresh()} />
      <LoadGate state={reported.state} onRetry={() => void Promise.all([reported.reload(), log.reload()])}>
        {({ decks, cards }) => (
          <>
            {itemGone({ decks, cards }) ? <Outcome result={result} at={result?.at ?? ''} /> : null}
            {decks.length === 0 && cards.length === 0 ? (
              <Text style={adminStyles.muted}>No hay mazos ni tarjetas reportados.</Text>
            ) : null}
            {decks.map((d) => (
              <View key={d.deckId} style={styles.list}>
                <Card3D tone="white">
                  <View style={styles.deck}>
                    <Text style={styles.reported}>
                      {d.isHidden ? 'Oculto por moderación' : `Reportado ${times(d.reportCount)} · contenido inapropiado`}
                    </Text>
                    <Text style={styles.deckName}>{d.name}</Text>
                    <Text style={styles.deckLine}>{deckLine(d)}</Text>
                    <View style={adminStyles.actions}>
                      {d.isHidden ? (
                        <PillButton label="Restaurar mazo" onLight disabled={busy} onPress={() => void act(`deck:${d.deckId}`, `Restauraste el mazo ${d.name}.`, () => service.deckAction(d.deckId, 'restore'))} />
                      ) : (
                        <>
                          <PillButton label="Mantener" onLight disabled={busy} onPress={() => void act(`deck:${d.deckId}`, `Mantuviste el mazo ${d.name}.`, () => service.deckAction(d.deckId, 'keep'))} />
                          <PillButton label="Ocultar mazo" tone="amber" disabled={busy} onPress={() => void act(`deck:${d.deckId}`, `Ocultaste el mazo ${d.name}.`, () => service.deckAction(d.deckId, 'hide'))} />
                        </>
                      )}
                    </View>
                  </View>
                </Card3D>
                <Outcome result={result} at={`deck:${d.deckId}`} />
              </View>
            ))}
            {cards.map((c) => (
              <View key={c.cardId} style={styles.list}>
                <AdminRow
                  title={c.front}
                  line={
                    c.isHidden
                      ? `Tarjeta oculta de ${c.deckName}`
                      : `Tarjeta de ${c.deckName} · reportada ${times(c.reportCount)} · contenido inapropiado`
                  }
                >
                  <PillButton
                    label={c.isHidden ? 'Restaurar tarjeta' : 'Ocultar tarjeta'}
                    disabled={busy}
                    onPress={() =>
                      void act(`card:${c.cardId}`, c.isHidden ? 'Restauraste la tarjeta.' : 'Ocultaste la tarjeta.', () =>
                        service.cardAction(c.cardId, c.isHidden ? 'restore' : 'hide'),
                      )
                    }
                  />
                </AdminRow>
                <Outcome result={result} at={`card:${c.cardId}`} />
                <ReportedImage picture={pictureOf(c)} front={c.front} />
              </View>
            ))}

            <SectionHeader title="Bitácora" />
            <View style={styles.filter}>
              <SelectField label="Mostrar" value={group} options={GROUP_OPTIONS} onChange={chooseGroup} />
            </View>
            {chosen ? (
              <>
                <View style={styles.filter}>
                  <SelectField
                    label="Acción"
                    value={action}
                    options={[{ value: ALL, label: 'Todas las del grupo' }, ...chosen.actions]}
                    onChange={setAction}
                  />
                </View>
                <Text accessibilityLiveRegion="polite" style={adminStyles.strong}>
                  {`Filtro activo: ${[chosen.title, chosen.actions.find((a) => a.value === action)?.label].filter(Boolean).join(' · ')}`}
                </Text>
                <TextLink label="Quitar el filtro" onPress={() => chooseGroup(ALL)} style={styles.unfilter} />
              </>
            ) : null}
            <LoadGate state={logState} onRetry={log.reload}>
              {(shown) => (
                <>
                  {shown.entries.length === 0 ? (
                    <Text style={adminStyles.muted}>
                      {chosen ? 'No hay acciones registradas con ese filtro.' : 'No hay acciones registradas.'}
                    </Text>
                  ) : null}
                  {shown.entries.map((e) => (
                    <View key={e.auditId} style={styles.entry}>
                      <Text style={adminStyles.strong}>{e.actorName}</Text>
                      <Text style={styles.entryText}>{auditDescription(e)}</Text>
                      <Text style={adminStyles.muted}>{auditDetail(e, now())}</Text>
                    </View>
                  ))}
                  {shown.nextBefore ? <PillButton label="Ver más" disabled={busy} onPress={() => void seeMore(shown)} /> : null}
                  <Outcome result={result} at="more" />
                </>
              )}
            </LoadGate>
          </>
        )}
      </LoadGate>
    </AdminFrame>
  );
}

/** Shown only when asked: it uses mobile data, and it was reported as inappropriate. */
function ReportedImage({ picture, front }: { picture: CardPicture | null; front: string }) {
  const [isShown, setShown] = useState(false);
  if (!picture) return null;
  const label = isShown ? 'Ocultar la imagen' : 'Ver la imagen';
  return (
    <>
      <PillButton label={label} accessibilityLabel={`${label} de ${front}`} onPress={() => setShown((shown) => !shown)} />
      {isShown ? (
        <Card3D tone="white" contentStyle={styles.picture}>
          <CardImage picture={picture} revealed />
          <ZoneList zones={picture.zones} />
        </Card3D>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  picture: { gap: 12, padding: 16 },
  list: { gap: 10 },
  /** The field takes the width that is left of a row. */
  filter: { flexDirection: 'row' },
  unfilter: { alignSelf: 'flex-start' },
  deck: { gap: 6 },
  reported: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.warningOnLight },
  deckName: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnLight },
  deckLine: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnLight },
  entry: { gap: 2, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.surfaceEdge },
  entryText: { fontFamily: fonts.body, fontSize: 15, color: colors.textOnDark },
});
