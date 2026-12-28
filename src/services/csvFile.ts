// Lets the person choose a CSV file of the phone and reads it as text (docs/06_importacion_csv.md). The file is not
// trusted: its size is checked before reading it. It may have ID numbers and emails, so no copy is left behind.
import { type DocumentPickerAsset, getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

/** What the server accepts in one request. */
export const MAX_FILE_BYTES = 1024 * 1024;

const SAVE_AS = 'En Excel, guárdalo como «CSV UTF-8 (delimitado por comas)».';
export const FILE_TEXTS = {
  empty: 'El archivo está vacío.',
  tooLarge: 'El archivo pesa más de 1 MB. Divídelo en varios más pequeños.',
  unknownSize: 'No pudimos saber cuánto pesa el archivo. Guárdalo en el teléfono y elígelo desde ahí.',
  notCsv: `Ese archivo no es un CSV. ${SAVE_AS}`,
  encoding: `No pudimos leer los acentos del archivo: no está en UTF-8. ${SAVE_AS}`,
  unreadable: 'No pudimos leer el archivo. Guárdalo en el teléfono y vuelve a elegirlo.',
};

/** Its message is for the person. */
export class CsvFileError extends Error {}

export const fileErrorMessage = (err: unknown) => (err instanceof CsvFileError ? err.message : FILE_TEXTS.unreadable);

export type CsvFile = { name: string; text: string };

/** Null when the person chose none. */
export async function pickCsv(): Promise<CsvFile | null> {
  // Any type: many phones do not know that a .csv is text, and would not let it be chosen. Without a copy: Android reads
  // the original, and without base64 the browser does not read it before its size is known.
  const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: false, base64: false });
  if (result.canceled) return null;
  const [asset] = result.assets;
  try {
    return { name: asset.name, text: decode(await readBytes(asset)) };
  } finally {
    forget(asset.uri);
  }
}

async function readBytes(asset: DocumentPickerAsset): Promise<Uint8Array> {
  const source = asset.file ?? new File(asset.uri);
  // The phone says 0 when it does not know it.
  const size = asset.size ?? (source.size || undefined);
  if (size === undefined) throw new CsvFileError(FILE_TEXTS.unknownSize);
  if (size > MAX_FILE_BYTES) throw new CsvFileError(FILE_TEXTS.tooLarge);
  const bytes = new Uint8Array(await source.arrayBuffer());
  // The size came from another app.
  if (bytes.length > MAX_FILE_BYTES) throw new CsvFileError(FILE_TEXTS.tooLarge);
  return bytes;
}

function decode(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes);
  // An Excel workbook, an image or UTF-16 have null characters.
  if (text.includes('\0') || text.startsWith('%PDF')) throw new CsvFileError(FILE_TEXTS.notCsv);
  if (text.includes('\uFFFD')) throw new CsvFileError(FILE_TEXTS.encoding);
  if (!text.trim()) throw new CsvFileError(FILE_TEXTS.empty);
  return text;
}

/** The iPhone always gives a copy. On Android it is the person's own file: never delete it. */
function forget(uri: string) {
  if (Platform.OS === 'web') return URL.revokeObjectURL(uri);
  if (Platform.OS !== 'ios') return;
  try {
    new File(uri).delete();
  } catch (err) {
    console.warn('The copy of the chosen file could not be deleted', err);
  }
}
