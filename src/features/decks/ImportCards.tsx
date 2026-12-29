// "Importar archivo" of Nuevo mazo and Editar mazo (RF-06, CU-05 step 4a): what the file has to be like, and what is in it
// before adding anything. Nothing changes in the form until "Agregar". Everything happens on the phone.
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { FieldError } from '../../components/form/FieldError';
import { Notice } from '../../components/Notice';
import { type CsvFile, fileErrorMessage, pickCsv } from '../../services/csvFile';
import { colors, radius, spacing, typography } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { saveCsv } from '../teacher-grades/saveCsv';
import { plural } from '../teacher/texts';
import { type CardFile, MAX_ROWS, readCardFile } from './cardCsv';
import { type FormCard, type FormSubject, GAP, MAX_CARDS } from './deckForm';
import { EXAMPLE_CSV, EXAMPLE_NAME } from './exampleFile';

const COLUMNS = [
  { name: 'anverso', text: `La pregunta. En «completar», marca el espacio con ${GAP}.` },
  { name: 'reverso', text: 'La respuesta. En «ordenar», los pasos separados por |.' },
  { name: 'tipo', text: 'Opcional: pregunta, completar u ordenar. Sin ella, todas son preguntas.' },
  { name: 'incorrecta_1, incorrecta_2, incorrecta_3', text: 'Opcionales. Respuestas falsas para elegir entre varias.' },
  { name: 'unidad', text: 'Opcional. El número de la unidad de la materia.' },
];

const STEPS = [
  'Cambia las tarjetas del ejemplo por las tuyas y deja la primera fila como está.',
  'Guárdalo como CSV. En Excel elige «CSV UTF-8 (delimitado por comas)», para que se vean bien los acentos. En Google Sheets: Archivo, Descargar, «Valores separados por comas (.csv)».',
  'Vuelve aquí y toca «Elegir archivo». Verás las tarjetas antes de agregarlas.',
];

type Props = {
  /** Of the subject of the deck; null when it is not chosen yet. */
  units: FormSubject['units'] | null;
  countThatFit: (cards: FormCard[]) => { count: number; limit: 'cards' | 'size' | null };
  /** Before the phone shows its files: it may close the app meanwhile. */
  onPickFile: () => Promise<void>;
  onAdd: (cards: FormCard[]) => void;
  onClose: () => void;
};

type Item = { row: number; front: string; back?: string; reason?: string };

function limitText(limit: 'cards' | 'size', count: number, lastRow?: number) {
  const why = limit === 'cards' ? `Un mazo puede tener hasta ${MAX_CARDS} tarjetas` : 'Con todas, el mazo pesaría demasiado para guardarse';
  if (count === 0) return `${why}: no cabe ninguna más. Impórtalas en otro mazo.`;
  return `${why}: solo ${count === 1 ? 'cabe 1' : `caben ${count}`}, hasta la fila ${lastRow}. Importa las demás en otro mazo.`;
}

export function ImportCards({ units, countThatFit, onPickFile, onAdd, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const [file, setFile] = useState<(CardFile & Pick<CsvFile, 'name'>) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Changes at once, unlike the state: the phone cannot show its files twice. */
  const picking = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const choose = async () => {
    if (picking.current) return;
    picking.current = true;
    setBusy(true);
    try {
      await onPickFile();
      const picked = open.current ? await pickCsv() : null;
      if (!picked || !open.current) return; // As it was.
      setFile(null);
      setError(null);
      setFile({ name: picked.name, ...readCardFile(picked.text, units) });
    } catch (err) {
      setFile(null);
      setError(fileErrorMessage(err));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  };

  const { count, limit } = useMemo(() => (file ? countThatFit(file.cards.map((c) => c.card)) : { count: 0, limit: null }), [file, countThatFit]);
  const add = () => {
    if (!file) return;
    onAdd(file.cards.slice(0, count).map((c) => c.card));
    onClose();
  };
  const items: Item[] = file
    ? [...file.problems, ...file.cards.map(({ row, card }) => ({ row, front: card.front, back: card.back }))]
    : [];

  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          {/* A list: only the rows in view are drawn. */}
          <FlatList
            data={items}
            keyExtractor={(item) => String(item.row)}
            renderItem={({ item }) => <Row {...item} />}
            style={styles.list}
            contentContainerStyle={styles.content}
            ListHeaderComponent={
              <View style={styles.header}>
                <ScreenHeader title="Importar tarjetas" onBack={onClose} />
                {error ? <Notice tone="error" message={error} /> : null}
                {file ? (
                  <View style={styles.header} accessibilityLiveRegion="polite">
                    <Text style={typography.secondary}>{file.name}</Text>
                    <Text accessibilityRole="header" style={typography.heading}>
                      {plural(file.cards.length, 'tarjeta válida', 'tarjetas válidas')}
                    </Text>
                    {file.problems.length > 0 ? (
                      <Text style={typography.body}>
                        {`${plural(file.problems.length, 'fila tiene', 'filas tienen')} errores y no se ${file.problems.length === 1 ? 'agregará' : 'agregarán'}. Puedes corregir el archivo y elegirlo otra vez.`}
                      </Text>
                    ) : null}
                    {limit ? <Notice message={limitText(limit, count, file.cards[count - 1]?.row)} /> : null}
                  </View>
                ) : (
                  <Help />
                )}
              </View>
            }
          />
          <View style={styles.footer}>
            {count > 0 ? <Button3D label={`Agregar ${plural(count, 'tarjeta', 'tarjetas')}`} disabled={busy} onPress={add} /> : null}
            <Button3D
              label={busy ? 'Abriendo…' : file ? 'Elegir otro archivo' : 'Elegir archivo'}
              size={count > 0 ? 'secondary' : 'primary'}
              tone={count > 0 ? 'dark' : undefined}
              disabled={busy}
              onPress={() => void choose()}
            />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

function Help() {
  const [result, setResult] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const download = async () => {
    setResult(null);
    try {
      if (await saveCsv(EXAMPLE_NAME, EXAMPLE_CSV)) setResult({ tone: 'info', text: `Guardamos «${EXAMPLE_NAME}». Ábrelo con Excel o Google Sheets.` });
    } catch {
      setResult({ tone: 'error', text: 'No pudimos guardar el ejemplo ahí. Elige otra carpeta.' });
    }
  };
  return (
    <>
      <Text style={typography.body}>
        Escribe tus tarjetas en una hoja de cálculo, como Excel o Google Sheets: una fila por tarjeta. Lo más fácil es empezar con el ejemplo.
      </Text>
      <Button3D label="Descargar ejemplo" size="secondary" tone="dark" onPress={() => void download()} />
      {result ? <Notice tone={result.tone} message={result.text} /> : null}
      {STEPS.map((step, i) => (
        <Text key={step} style={typography.body}>{`${i + 1}. ${step}`}</Text>
      ))}
      <Text accessibilityRole="header" style={typography.heading}>
        Qué va en cada columna
      </Text>
      {COLUMNS.map(({ name, text }) => (
        <View key={name} accessible style={styles.row}>
          <Text style={typography.label}>{name}</Text>
          <Text style={typography.body}>{text}</Text>
        </View>
      ))}
      <Text style={typography.secondary}>
        {`También sirve un archivo de solo dos columnas sin nombres: primero la pregunta y después la respuesta. Caben hasta ${MAX_ROWS} filas.`}
      </Text>
    </>
  );
}

function Row({ row, front, back, reason }: Item) {
  return (
    <View accessible style={[styles.row, reason ? styles.rowError : null]}>
      <Text style={typography.label}>{`Fila ${row}`}</Text>
      {front ? (
        <Text numberOfLines={2} style={typography.body}>
          {front}
        </Text>
      ) : null}
      {back ? (
        <Text numberOfLines={2} style={typography.secondary}>
          {back}
        </Text>
      ) : null}
      <FieldError message={reason} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  list: { flex: 1 },
  content: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 20, gap: 10 },
  header: { gap: 14 },
  row: { gap: 4, paddingVertical: 10, paddingHorizontal: 16, borderRadius: radius.field, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.surface },
  rowError: { borderColor: colors.amber },
  footer: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingTop: 12, paddingHorizontal: spacing.screenX, paddingBottom: 16, gap: 12 },
});
