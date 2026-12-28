// The grades file goes to the folder the teacher chooses; nothing else is written.
import { Platform } from 'react-native';

const mockPick = jest.fn();
const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockCreate = jest.fn((folder: string, name: string, _mime: string) => ({ uri: `${folder}/${name}` }));
let mockModule: object | null;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockModule }));

import { csvName, saveCsv } from '../saveCsv';

const CSV = '\uFEFFCédula;Nombre\r\n';
beforeEach(() => {
  jest.resetAllMocks();
  mockPick.mockResolvedValue({ uri: 'content://folder' });
  mockCreate.mockImplementation((folder, name) => ({ uri: `${folder}/${name}` }));
  mockModule = {
    pickDirectoryAsync: mockPick,
    FileSystemDirectory: class {
      constructor(readonly uri: string) {}
      createFile = (name: string, mime: string) => mockCreate(this.uri, name, mime);
    },
    FileSystemFile: class {
      constructor(readonly uri: string) {}
      write = (content: string) => mockWrite(this.uri, content);
      delete = () => mockDelete(this.uri);
    },
  };
});

it('writes it once in the chosen folder, with the mark Excel needs', async () => {
  expect(await saveCsv('notas.csv', CSV)).toBe(true);
  expect(mockCreate.mock.calls).toEqual([['content://folder', 'notas.csv', 'text/csv']]);
  // Reading the answer as text removes the mark.
  await saveCsv('notas.csv', CSV.slice(1));
  expect(mockWrite.mock.calls).toEqual([['content://folder/notas.csv', CSV], ['content://folder/notas.csv', CSV]]);
  expect(mockDelete).not.toHaveBeenCalled();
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
  expect(mockDelete).toHaveBeenCalledWith('content://folder/notas.csv');
  mockPick.mockRejectedValueOnce(new Error('denied'));
  await expect(saveCsv('notas.csv', CSV)).rejects.toThrow('denied');
  mockModule = null;
  await expect(saveCsv('notas.csv', CSV)).rejects.toThrow();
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
