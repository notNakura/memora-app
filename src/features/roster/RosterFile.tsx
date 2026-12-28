// The file with the list of students and teachers, in Usuarios (36) and Invitar a la sección (26). It has ID numbers and
// emails: it is only in memory, until it is loaded or the screen closes.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import { type CsvFile, fileErrorMessage, pickCsv } from '../../services/csvFile';
import { typography } from '../../theme';

type Props = {
  /** The chosen one, which is used instead of the pasted text. */
  file: CsvFile | null;
  disabled: boolean;
  onChange: (file: CsvFile | null) => void;
};

export function RosterFile({ file, disabled, onChange }: Props) {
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
    setError(null);
    try {
      const picked = await pickCsv();
      if (picked && open.current) onChange(picked);
    } catch (err) {
      setError(fileErrorMessage(err));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      {file ? <Text style={typography.body}>{`Archivo elegido: ${file.name}`}</Text> : null}
      <Button3D
        label={busy ? 'Abriendo…' : file ? 'Elegir otro archivo' : 'Elegir archivo'}
        size="secondary"
        tone="dark"
        disabled={busy || disabled}
        onPress={() => void choose()}
      />
      {error ? <Notice tone="error" message={error} /> : null}
      {file && !disabled ? <TextLink label="Quitar el archivo y pegar el texto" onPress={() => onChange(null)} /> : null}
    </View>
  );
}

/** A file can have 2000 rows with errors, and drawing them all would freeze the screen. */
export const MAX_ERRORS = 50;
export const moreErrors = (errors: number) =>
  errors > MAX_ERRORS ? `Y ${errors - MAX_ERRORS} más. Corrige el archivo y vuelve a revisarlo para ver las que falten.` : null;
