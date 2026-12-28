// The grades file goes to the folder the teacher chooses or to another app; no copy stays in this one.
import { Platform } from 'react-native';

/** What is in the phone: files by path. */
const mockFiles = new Map<string, string>();
const mockPick = jest.fn();
const mockCreate = jest.fn();
const mockWrite = jest.fn();
const mockShare = jest.fn();
jest.mock('expo-file-system', () => {
  class File {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    async write(content: string) {
      mockFiles.set(this.uri, content);
      await mockWrite(this.uri);
    }
    delete() {
      if (!mockFiles.delete(this.uri)) throw new Error('does not exist');
    }
  }
  class Directory extends File {
    static pickDirectoryAsync = async () => new Directory(await mockPick());
    get exists() {
      return [...mockFiles.keys()].some((path) => path.startsWith(`${this.uri}/`));
    }
    create() {}
    createFile(name: string, mime: string) {
      mockCreate(this.uri, name, mime);
      return new File(this, name);
    }
    delete() {
      if (!this.exists) throw new Error('does not exist');
      for (const path of [...mockFiles.keys()]) if (path.startsWith(`${this.uri}/`)) mockFiles.delete(path);
    }
  }
  return { File, Directory, Paths: { cache: new Directory('file:///cache') } };
});
jest.mock('expo-sharing', () => ({ shareAsync: (uri: string, options: object) => mockShare(uri, options) }));

import { csvName, deleteSharedCsv, saveCsv, shareCsv } from '../saveCsv';

const CSV = '\uFEFFCédula;Nombre\r\n';
const SHARED = 'file:///cache/shared-grades/notas.csv';
beforeEach(() => {
  jest.resetAllMocks();
  mockFiles.clear();
  mockPick.mockResolvedValue('content://folder');
});

it('writes it once in the chosen folder, with the mark Excel needs', async () => {
  expect(await saveCsv('notas.csv', CSV)).toBe(true);
  expect(mockCreate.mock.calls).toEqual([['content://folder', 'notas.csv', 'text/csv']]);
  // Reading the answer as text removes the mark.
  await saveCsv('notas.csv', CSV.slice(1));
  expect(mockWrite).toHaveBeenCalledTimes(2);
  expect([...mockFiles]).toEqual([['content://folder/notas.csv', CSV]]);
});

it('does nothing when no folder is chosen, on Android and on iPhone', async () => {
  for (const code of ['ERR_PICKER_CANCELLED', 'ERR_FILE_PICKING_CANCELLED']) {
    mockPick.mockRejectedValueOnce(Object.assign(new Error('x'), { code }));
    expect(await saveCsv('notas.csv', CSV)).toBe(false);
  }
  expect(mockCreate).not.toHaveBeenCalled();
});

it('leaves no half file when it cannot be written, and says that it failed', async () => {
  mockWrite.mockRejectedValue(new Error('full'));
  await expect(saveCsv('notas.csv', CSV)).rejects.toThrow('full');
  expect(mockFiles.size).toBe(0);
  mockPick.mockRejectedValueOnce(new Error('denied'));
  await expect(saveCsv('notas.csv', CSV)).rejects.toThrow('denied');
});

it('shares it from the temporary folder and deletes it when the person is back', async () => {
  mockShare.mockImplementation(async (uri: string) => expect([...mockFiles]).toEqual([[uri, CSV]]));
  await shareCsv('notas.csv', CSV.slice(1));
  expect(mockShare.mock.calls).toEqual([[SHARED, { mimeType: 'text/csv', dialogTitle: 'Compartir las notas' }]]);
  expect(mockFiles.size).toBe(0);
});

it('also deletes it when it could not be written or shared', async () => {
  mockShare.mockRejectedValue(new Error('no app'));
  await expect(shareCsv('notas.csv', CSV)).rejects.toThrow('no app');
  expect(mockFiles.size).toBe(0);
  mockWrite.mockRejectedValue(new Error('full'));
  await expect(shareCsv('notas.csv', CSV)).rejects.toThrow('full');
  expect(mockFiles.size).toBe(0);
});

it('deletes what a closed app left behind, and nothing else', () => {
  mockFiles.set(SHARED, CSV).set('file:///cache/other.txt', 'x');
  deleteSharedCsv();
  expect([...mockFiles.keys()]).toEqual(['file:///cache/other.txt']);
  deleteSharedCsv();
});

it('downloads it on the web', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  jest.useFakeTimers();
  const link = { click: jest.fn(), href: '', download: '' };
  const before = { document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.document = { createElement: () => link } as unknown as Document;
  URL.createObjectURL = () => 'blob:1';
  URL.revokeObjectURL = jest.fn();
  try {
    expect(await saveCsv('notas.csv', CSV)).toBe(true);
    expect(link).toMatchObject({ href: 'blob:1', download: 'notas.csv' });
    expect(link.click).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(mockPick).not.toHaveBeenCalled();
    // Without expo-file-system, which the browser does not have.
    mockFiles.set(SHARED, CSV);
    deleteSharedCsv();
    expect(mockFiles.size).toBe(1);
  } finally {
    globalThis.document = before.document;
    URL.createObjectURL = before.create;
    URL.revokeObjectURL = before.revoke;
    jest.useRealTimers();
    os.restore();
  }
});

it('has a name that is not taken by the previous export', () => {
  expect(csvName(40, new Date(2027, 0, 8, 9, 5, 7))).toBe('notas-evaluacion-40-20270108-090507.csv');
});
