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
import { LoadGate, OutdatedNotice, useLoad } from '../teacher/parts';
import { plural } from '../teacher/texts';
import { AdminFrame, adminStyles, PillButton, SectionHeader } from './AdminFrame';
import type { AdminService } from './adminService';
import { AUDIT_GROUPS, auditDescription, auditDetail } from './adminText';
import { type DeckGroup, DeckSheet, groupByDeck, ReportedCardView, times } from './ModerationParts';
import { useAction } from './useAction';

type Service = Pick<AdminService, 'reported' | 'moderatedDeck' | 'deckAction' | 'cardAction' | 'audit'>;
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

type DeckAct = 'hide' | 'restore' | 'keep';
const DECK_DONE: Record<DeckAct, string> = { hide: 'Ocultaste', restore: 'Restauraste', keep: 'Mantuviste' };
const CARD_DONE: Record<DeckAct, string> = { hide: 'Ocultaste la tarjeta.', restore: 'Restauraste la tarjeta.', keep: 'Mantuviste la tarjeta.' };

const deckLine = (d: ReportedDeck) =>
  `${d.visibility === 'institution' ? 'Público para toda la institución' : 'Público para su sección'} · ` +
  `${d.cardCount} ${d.cardCount === 1 ? 'tarjeta' : 'tarjetas'} · ` +
  `${d.studentCount} ${d.studentCount === 1 ? 'estudiante lo usa' : 'estudiantes lo usan'}`;

export function ModerationScreen({ institutionName, service, visits = 0, now = () => new Date() }: Props) {
  const { busy, result, run, show, clear } = useAction();
  const [group, setGroup] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const [reading, setReading] = useState<DeckGroup | null>(null);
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
  const actOnDeck = ({ deckId, name }: DeckGroup, what: DeckAct) =>
    act(`deck:${deckId}`, `${DECK_DONE[what]} el mazo ${name}.`, () => service.deckAction(deckId, what));
  const itemGone = (data: { decks: ReportedDeck[]; cards: ReportedCard[] }) =>
    /^(deck|card):/.test(result?.at ?? '') &&
    ![...data.decks, ...data.cards].some((d) => result?.at === `deck:${d.deckId}`) &&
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
            {groupByDeck(decks, cards).map((group) => (
              <View key={group.deckId} style={styles.list}>
                <DeckPanel group={group} disabled={busy} onOpen={() => setReading(group)} onAct={(what) => void actOnDeck(group, what)} />
                <Outcome result={result} at={`deck:${group.deckId}`} />
                {group.cards.map((c) => (
                  <View key={c.cardId} style={styles.list}>
                    <ReportedCardView
                      card={c}
                      disabled={busy}
                      onAct={(what) => void act(`card:${c.cardId}`, CARD_DONE[what], () => service.cardAction(c.cardId, what))}
                    />
                    <Outcome result={result} at={`card:${c.cardId}`} />
                  </View>
                ))}
              </View>
            ))}
            {reading ? <DeckSheet group={reading} service={service} onClose={() => setReading(null)} /> : null}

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

type PanelProps = { group: DeckGroup; disabled: boolean; onOpen: () => void; onAct: (action: DeckAct) => void };

/** The deck and what can be decided about all of it. */
function DeckPanel({ group: { name, deck, cards }, disabled, onOpen, onAct }: PanelProps) {
  const button = (label: string, action: DeckAct, tone?: 'amber') => (
    <PillButton label={label} accessibilityLabel={`${label}: ${name}`} tone={tone} onLight disabled={disabled} onPress={() => onAct(action)} />
  );
  // A server from before does not send the reports and cannot open the deck.
  const canOpen = cards.every((c) => c.reports);
  return (
    <Card3D tone="white">
      <View style={styles.deck}>
        <Text style={styles.reported}>
          {!deck
            ? `Con ${plural(cards.length, 'tarjeta oculta', 'tarjetas ocultas')} por moderación`
            : deck.isHidden
              ? 'Oculto por moderación'
              : `Reportado ${times(deck.reportCount)} · contenido inapropiado`}
        </Text>
        <Text accessibilityRole="header" style={styles.deckName}>
          {name}
        </Text>
        {deck ? <Text style={styles.deckLine}>{deckLine(deck)}</Text> : null}
        <View style={adminStyles.actions}>
          {canOpen ? <PillButton label="Abrir el mazo" accessibilityLabel={`Abrir el mazo: ${name}`} onLight onPress={onOpen} /> : null}
          {!deck ? null : deck.isHidden ? (
            button('Restaurar mazo', 'restore')
          ) : (
            <>
              {button('Mantener mazo', 'keep')}
              {button('Ocultar mazo', 'hide', 'amber')}
            </>
          )}
        </View>
      </View>
    </Card3D>
  );
}

const styles = StyleSheet.create({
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
