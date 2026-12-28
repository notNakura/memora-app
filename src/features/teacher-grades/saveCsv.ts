// Takes the grades file out of the app: to the folder the teacher chooses, to another app, or to the browser's downloads.
// It has personal data, so the app keeps no copy. Only sharing needs a file, and it is deleted afterwards.
import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

const MIME = 'text/csv';
/** Excel needs it to read the accents, and reading the answer as text removes it. */
const BOM = '\uFEFF';
const withMark = (csv: string) => (csv.startsWith(BOM) ? csv : BOM + csv);

/** The browser only downloads it. */
export const CAN_SHARE = Platform.OS !== 'web';

const isCancelled = (err: unknown) => /CANCELL?ED/.test(String((err as { code?: unknown } | null)?.code ?? ''));

/** 'notas-evaluacion-40-20270118-143205.csv': exporting again does not find the name taken. */
export function csvName(assessmentId: number, now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `notas-evaluacion-${assessmentId}-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.csv`;
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${MIME};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser may still be reading it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** False when the person chose no folder. */
export async function saveCsv(name: string, csv: string): Promise<boolean> {
  const content = withMark(csv);
  if (Platform.OS === 'web') {
    download(name, content);
    return true;
  }
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (err) {
    if (isCancelled(err)) return false;
    throw err;
  }
  const file = folder.createFile(name, MIME);
  try {
    await file.write(content);
  } catch (err) {
    // Half a file would look like the grades.
    try {
      file.delete();
    } catch {
      // It could not be written there, so it may not be deleted either.
    }
    throw err;
  }
  return true;
}

const sharedFolder = () => new Directory(Paths.cache, 'shared-grades');

/**
 * Deletes what was written to share. Also called when the app opens: it may have been closed, or run out of memory, while
 * the other app was in front.
 */
export function deleteSharedCsv() {
  if (Platform.OS === 'web') return;
  try {
    const folder = sharedFolder();
    if (folder.exists) folder.delete();
  } catch (err) {
    // The next time the app opens tries again.
    console.warn('The shared grades file could not be deleted', err);
  }
}

/** Resolves when the person is back, whether they sent it or not: the phone does not tell. */
export async function shareCsv(name: string, csv: string): Promise<void> {
  try {
    const folder = sharedFolder();
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, name);
    await file.write(withMark(csv));
    await shareAsync(file.uri, { mimeType: MIME, dialogTitle: 'Compartir las notas' });
  } finally {
    deleteSharedCsv();
  }
}
