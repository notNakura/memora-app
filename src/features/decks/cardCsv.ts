// Reads the CSV of cards (docs/06_importacion_csv.md, section 1) into cards of the form. The rules of a card are the ones
// of the form: here are only those of the file.
import { CsvFileError } from '../../services/csvFile';
import type { CardType } from '../review/cardContent';
import { checkCard, FEW_STEPS, type FormCard, type FormSubject, GAP, MAX_STEPS, newKey, NO_GAP, optionsOf } from './deckForm';

export const MAX_ROWS = 500;

export const CSV_TEXTS = {
  columns: 'No encontramos dos columnas separadas por coma o punto y coma. Revisa que sea el archivo correcto.',
  noRows: 'El archivo solo tiene los nombres de las columnas.',
  tooMany: (rows: number) => `El archivo tiene ${rows} filas y se pueden importar hasta ${MAX_ROWS}. Divídelo en varios.`,
  quotes: (row: number) => `En la fila ${row} hay unas comillas sin cerrar. Corrígelas y vuelve a elegir el archivo.`,
  subject: 'El archivo indica unidades. Vuelve al mazo, elige la materia y luego importa el archivo.',
};

/** Null while the subject is not chosen; 'none' in a personal deck, where the units of the file do not count. */
export type CsvUnits = FormSubject['units'] | 'none' | null;
/** `row` is the one the person sees in a spreadsheet: the names of the columns are row 1. */
export type ImportedCard = { row: number; card: FormCard };
export type RowProblem = { row: number; front: string; reason: string };
export type CardFile = { cards: ImportedCard[]; problems: RowProblem[] };

const WRONG = ['incorrecta_1', 'incorrecta_2', 'incorrecta_3'];
const COLUMNS = ['tipo', 'unidad', 'anverso', 'reverso', ...WRONG];
const TYPES = new Map<string, Exclude<CardType, 'image_occlusion'>>([
  ['', 'basic'],
  ['pregunta', 'basic'],
  ['completar', 'cloze'],
  ['ordenar', 'ordering'],
]);

/** "Anverso " and "ANVERSO" are the same name. */
const nameOf = (raw: string) => raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const isBlank = (record: string[]) => record.every((field) => !field.trim());
/** The empty columns a spreadsheet adds at the end do not count. */
const width = (record: string[]) => record.findLastIndex((field) => field.trim()) + 1;
const shorten = (text: string) => (text.length > 30 ? `${text.slice(0, 30)}…` : text);

/** A quoted field may have the separator, line breaks and "" for a quote. `openRow`: the row with a quote never closed. */
export function splitRecords(text: string, separator: string): { records: string[][]; openRow: number | null } {
  const records: string[][] = [];
  let openRow: number | null = null;
  let record: string[] = [];
  let at = 0;
  while (at < text.length) {
    let field = '';
    let start = at;
    while (text[start] === ' ') start += 1;
    if (text[start] === '"') {
      at = start + 1;
      for (;;) {
        const quote = text.indexOf('"', at);
        if (quote < 0) {
          openRow = records.length + 1;
          at = text.length;
          break;
        }
        const escaped = text[quote + 1] === '"';
        field += text.slice(at, escaped ? quote + 1 : quote);
        at = quote + (escaped ? 2 : 1);
        if (!escaped) break;
      }
    }
    let end = at;
    while (end < text.length && text[end] !== separator && text[end] !== '\n' && text[end] !== '\r') end += 1;
    record.push(field + text.slice(at, end));
    at = end + (text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1);
    if (text[end] !== separator) {
      records.push(record);
      record = [];
    }
  }
  if (record.length > 0) records.push(record);
  return { records, openRow };
}

/** The names of the columns, or null in the short format: question and answer, without names. */
function headerOf(record: string[]): string[] | null {
  const names = record.map(nameOf);
  const known = names.filter((name) => COLUMNS.includes(name));
  return known.length > 1 || known.includes('anverso') || known.includes('reverso') ? names : null;
}

/** The one that makes sense of the first rows. A text has commas more often than semicolons, so in doubt it is `;`. */
function separatorOf(text: string): string {
  const sample = text.slice(0, 20_000);
  const score = (separator: string) => {
    const rows = splitRecords(sample, separator).records.filter((r) => !isBlank(r));
    if (headerOf(rows[0] ?? [])) return Infinity;
    return rows.filter((r) => width(r) === 2).length * MAX_ROWS + rows.filter((r) => width(r) > 2).length;
  };
  return score(';') >= score(',') ? ';' : ',';
}

/** What the form shows with buttons and here is written. */
const HINTS: Record<string, string> = {
  [NO_GAP]: ` Se marca con ${GAP} en el anverso.`,
  [FEW_STEPS]: ' Van en el reverso, separados por | y sin dejar ninguno vacío.',
};

/** The card of a row, or why it cannot be one. `units` are those of the subject. */
function toCard(cell: (column: string) => string, units: CsvUnits): FormCard | string {
  const type = TYPES.get(nameOf(cell('tipo')));
  if (!type) return `El tipo «${shorten(cell('tipo'))}» no es válido: usa pregunta, completar u ordenar.`;
  const front = cell('anverso');
  if (!front) return 'Falta el anverso.';
  if (!cell('reverso')) return 'Falta el reverso.';

  const number = units === 'none' ? '' : cell('unidad');
  if (number && !units) throw new CsvFileError(CSV_TEXTS.subject);
  const unit = /^\d+$/.test(number) && units !== 'none' ? units?.find((u) => u.number === Number(number)) : undefined;
  if (number && !unit) return `La unidad «${shorten(number)}» no existe en la materia.`;

  const wrong = WRONG.map(cell).filter(Boolean);
  if (type === 'ordering' && wrong.length > 0) return 'Las tarjetas de ordenar no llevan opciones incorrectas.';
  const steps = cell('reverso').split('|').map((step) => step.trim());
  if (type === 'ordering' && steps.length > MAX_STEPS) return `Puede tener hasta ${MAX_STEPS} pasos.`;
  const back = type === 'ordering' ? steps.join(' | ') : cell('reverso');
  const card: FormCard = { key: newKey(), type, unitId: unit?.unitId ?? null, front, back, options: optionsOf(back, wrong) };

  const [error] = Object.entries(checkCard(card));
  if (!error) return card;
  const [field, problem] = error;
  return problem.replace(/^Puede/, field === 'front' ? 'El anverso puede' : 'El reverso puede') + (HINTS[problem] ?? '');
}

/** Throws a CsvFileError when nothing of the file can be used. */
export function readCardFile(text: string, units: CsvUnits): CardFile {
  const { records, openRow } = splitRecords(text, separatorOf(text));
  if (openRow !== null) throw new CsvFileError(CSV_TEXTS.quotes(openRow));
  const rows = records.map((record, i) => ({ record, row: i + 1 })).filter(({ record }) => !isBlank(record));

  const header = headerOf(rows[0]?.record ?? []);
  if (header) {
    const missing = ['anverso', 'reverso'].filter((column) => !header.includes(column));
    if (missing.length > 0) throw new CsvFileError(`Falta la columna ${missing.join(' y la columna ')}.`);
    rows.shift();
    if (rows.length === 0) throw new CsvFileError(CSV_TEXTS.noRows);
  } else if (rows.every(({ record }) => width(record) < 2)) throw new CsvFileError(CSV_TEXTS.columns);
  if (rows.length > MAX_ROWS) throw new CsvFileError(CSV_TEXTS.tooMany(rows.length));

  const columns = header ?? ['anverso', 'reverso'];
  const file: CardFile = { cards: [], problems: [] };
  for (const { record, row } of rows) {
    const cell = (column: string) => (record[columns.indexOf(column)] ?? '').trim();
    // Otherwise a comma in a text would move the answer to another column without a word.
    const card = width(record) > columns.length ? 'Tiene columnas de más: escribe entre comillas los textos con comas o punto y coma.' : toCard(cell, units);
    if (typeof card === 'string') file.problems.push({ row, front: cell('anverso'), reason: card });
    else file.cards.push({ row, card });
  }
  return file;
}
