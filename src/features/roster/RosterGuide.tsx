// What the file with the list of people has to have, column by column, and a template to fill in. In Usuarios (36) and in
// Invitar a la sección (26).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Outcome, useResult } from '../../components/Outcome';
import { typography } from '../../theme';
import { saveCsv } from '../teacher-grades/saveCsv';
import { TEMPLATE_NAME, templateCsv, type RosterKind } from './template';

const COLUMNS = [
  { name: 'cedula', text: 'Con su letra: V-12345678.' },
  { name: 'nombres', text: 'Uno o los dos.' },
  { name: 'apellidos', text: 'Uno o los dos.' },
  { name: 'correo', text: 'El que cada persona usará para crear su cuenta.' },
];
const INSTITUTION_COLUMNS = [
  { name: 'rol', text: 'Opcional: estudiante o profesor. Vacío, estudiante.' },
  {
    name: 'seccion',
    text: 'Opcional, solo para estudiantes: el código de la sección, de 6 letras y números. Está en Gestión académica › Secciones, al lado de cada una. Vacío, la persona entra a la institución sin sección.',
  },
];

export function RosterGuide({ kind }: { kind: RosterKind }) {
  const { result, show, clear } = useResult();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    clear();
    setBusy(true);
    try {
      if (await saveCsv(TEMPLATE_NAME, templateCsv(kind))) {
        show('template', `Guardamos «${TEMPLATE_NAME}». Ábrelo con Excel o Google Sheets y cambia las filas de ejemplo por las tuyas.`);
      }
    } catch {
      show('template', 'No pudimos guardar la plantilla ahí. Elige otra carpeta.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.guide}>
      <Text style={typography.body}>
        {`Una fila por persona, hasta 2000, y arriba el nombre de cada columna.${kind === 'section' ? ' Desde aquí solo se cargan estudiantes.' : ''}`}
      </Text>
      {[...COLUMNS, ...(kind === 'institution' ? INSTITUTION_COLUMNS : [])].map((c) => (
        <Text key={c.name} style={typography.body}>
          <Text style={typography.bodyStrong}>{c.name}</Text>
          {`. ${c.text}`}
        </Text>
      ))}
      <Button3D label="Descargar plantilla" size="secondary" tone="dark" disabled={busy} onPress={() => void download()} />
      <Outcome result={result} at="template" />
    </View>
  );
}

/** What comes next for the people just loaded: Memora does not write to them. */
export const AFTER_IMPORT =
  'Memora no les avisa: diles que creen su cuenta con el mismo correo de la lista. Al terminar entran directo, sin código. Quien ya tenía cuenta ya está dentro.';

const styles = StyleSheet.create({ guide: { gap: 10 } });
