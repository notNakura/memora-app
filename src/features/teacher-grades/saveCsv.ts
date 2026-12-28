// Leaves the grades file where the teacher chooses. It has personal data, so the app keeps no copy: it goes from memory
// to the chosen folder of the phone, or to the browser's downloads.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type NativeFile = { uri: string; write(content: string): Promise<void>; delete(): void };
type NativeDirectory = { uri: string; createFile(name: string, mimeType: string): { uri: string } };
/** The part used here of the native module of expo-file-system, which the `expo` package already brings to the app. */
type FileSystem = {
  pickDirectoryAsync(): Promise<{ uri: string }>;
  FileSystemDirectory: new (uri: string) => NativeDirectory;
  FileSystemFile: new (uri: string) => NativeFile;
};

const MIME = 'text/csv';
/** Excel needs it to read the accents, and reading the answer as text removes it. */
const BOM = '\uFEFF';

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
  const content = csv.startsWith(BOM) ? csv : BOM + csv;
  if (Platform.OS === 'web') {
    download(name, content);
    return true;
  }
  const fs = requireOptionalNativeModule<FileSystem>('FileSystem');
  if (!fs) throw new Error('FileSystem is not in this build');
  let folder: string;
  try {
    folder = (await fs.pickDirectoryAsync()).uri;
  } catch (err) {
    if (isCancelled(err)) return false;
    throw err;
  }
  const file = new fs.FileSystemFile(new fs.FileSystemDirectory(folder).createFile(name, MIME).uri);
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
