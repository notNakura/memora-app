// The chosen file is read once, only when it is small, and no copy of it stays in the phone.
import { Platform } from 'react-native';

const mockPick = jest.fn();
const mockRead = jest.fn();
const mockDelete = jest.fn();
let mockSize: number;
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (options: object) => mockPick(options) }));
jest.mock('expo-file-system', () => ({
  File: class {
    readonly uri: string;
    constructor(path: string) {
      this.uri = path;
    }
    get size() {
      return mockSize;
    }
    arrayBuffer = () => mockRead(this.uri);
    delete = () => mockDelete(this.uri);
  },
}));

import { FILE_TEXTS, fileErrorMessage, MAX_FILE_BYTES, pickCsv } from '../csvFile';

const URI = 'file:///tmp/app-Inbox/tarjetas.csv';
const choose = (content: Uint8Array | string, size: number | undefined = Buffer.from(content).length) => {
  mockPick.mockResolvedValue({ canceled: false, assets: [{ name: 'tarjetas.csv', uri: URI, size, lastModified: 0 }] });
  mockRead.mockResolvedValue(new Uint8Array(Buffer.from(content)).buffer);
};
const problem = () => pickCsv().then(() => 'none', fileErrorMessage);

let os: { replaceValue: (value: 'ios' | 'android' | 'web') => unknown; restore: () => void };
beforeEach(() => {
  jest.resetAllMocks();
  mockSize = 0;
  os = jest.replaceProperty(Platform, 'OS', 'ios');
});
afterEach(() => os.restore());

it('reads UTF-8 with or without the mark of Excel, and asks for no copy', async () => {
  choose('\uFEFF¿Qué?;Sí');
  expect(await pickCsv()).toEqual({ name: 'tarjetas.csv', text: '¿Qué?;Sí' });
  expect(mockPick).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: false, base64: false });
});

it('returns null when no file is chosen', async () => {
  mockPick.mockResolvedValue({ canceled: true, assets: null });
  expect(await pickCsv()).toBeNull();
  expect(mockRead).not.toHaveBeenCalled();
});

it('does not read a file that is too large or of unknown size', async () => {
  choose('a;b', MAX_FILE_BYTES + 1);
  expect(await problem()).toBe(FILE_TEXTS.tooLarge);
  mockPick.mockResolvedValue({ canceled: false, assets: [{ name: 'x', uri: URI, size: null, lastModified: 0 }] });
  expect(await problem()).toBe(FILE_TEXTS.unknownSize);
  mockSize = MAX_FILE_BYTES + 1;
  expect(await problem()).toBe(FILE_TEXTS.tooLarge);
  expect(mockRead).not.toHaveBeenCalled();
  // The other app said less than it was.
  choose('x'.repeat(MAX_FILE_BYTES + 1), 10);
  expect(await problem()).toBe(FILE_TEXTS.tooLarge);
});

it('explains an empty file, one that is not a CSV and another encoding', async () => {
  const cases: [Uint8Array | string, string][] = [
    ['', FILE_TEXTS.empty],
    ['\uFEFF \r\n', FILE_TEXTS.empty],
    ['PK\u0003\u0004\u0000\u0000xl/workbook.xml', FILE_TEXTS.notCsv],
    [Buffer.from('a;b', 'utf16le'), FILE_TEXTS.notCsv],
    ['%PDF-1.7', FILE_TEXTS.notCsv],
    [Buffer.from('¿Qué?;Sí', 'latin1'), FILE_TEXTS.encoding],
  ];
  for (const [content, text] of cases) {
    choose(content);
    expect(await problem()).toBe(text);
  }
  mockRead.mockRejectedValue(new Error('EIO'));
  expect(await problem()).toBe(FILE_TEXTS.unreadable);
});

it('deletes the copy of the iPhone, also when it could not be read, and never the file of Android', async () => {
  choose('a;b');
  await pickCsv();
  mockRead.mockRejectedValueOnce(new Error('EIO'));
  await problem();
  choose('a;b', MAX_FILE_BYTES + 1);
  await problem();
  expect(mockDelete.mock.calls).toEqual([[URI], [URI], [URI]]);
  // Failing to delete it does not lose what was read.
  const warn = jest.spyOn(console, 'warn').mockImplementation();
  choose('a;b');
  mockDelete.mockImplementationOnce(() => {
    throw new Error('busy');
  });
  expect((await pickCsv())?.text).toBe('a;b');
  expect(warn).toHaveBeenCalledTimes(1);

  mockDelete.mockClear();
  os.replaceValue('android');
  await pickCsv();
  expect(mockDelete).not.toHaveBeenCalled();
});
