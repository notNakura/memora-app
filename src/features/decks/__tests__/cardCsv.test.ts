// The CSV of cards: docs/06_importacion_csv.md, section 1.
import { readFileSync } from 'node:fs';
import { CSV_TEXTS, MAX_ROWS, readCardFile, splitRecords } from '../cardCsv';
import { countThatFit, type DeckForm, type FormCard, MAX_CARDS, MAX_SENT_BYTES, toDraft } from '../deckForm';

jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({}));

const UNITS = [
  { unitId: 21, number: 2, name: 'Modelo' },
  { unitId: 31, number: 3, name: 'Normalización' },
];
const HEADER = 'tipo;unidad;anverso;reverso;incorrecta_1;incorrecta_2;incorrecta_3\n';
const read = (text: string, units: typeof UNITS | null = UNITS) => readCardFile(text, units);
const pairs = (text: string) => read(text).cards.map(({ card }) => [card.front, card.back]);
const reasons = (text: string) => read(text).problems.map((p) => [p.row, p.reason]);

it('reads the template of the documentation', () => {
  const { cards, problems } = read(readFileSync('docs/plantilla_importacion.csv', 'utf8'));
  expect(problems).toEqual([]);
  expect(cards.map(({ row, card: { key: _, ...card } }) => ({ row, ...card }))).toEqual([
    {
      row: 2,
      type: 'basic',
      unitId: 21,
      front: '¿Qué indica la cardinalidad 1:N?',
      back: 'Una ocurrencia se relaciona con muchas de la otra entidad',
      options: [
        { text: 'Una ocurrencia se relaciona con muchas de la otra entidad', isCorrect: true },
        { text: 'Ambas entidades son opcionales', isCorrect: false },
        { text: 'La relación es recursiva', isCorrect: false },
        { text: 'Hay una sola tabla', isCorrect: false },
      ],
    },
    { row: 3, type: 'cloze', unitId: 21, front: 'Una clave ____ identifica de forma única cada fila.', back: 'primaria', options: [] },
    { row: 4, type: 'ordering', unitId: 31, front: 'Ordena las formas normales', back: '1FN | 2FN | 3FN', options: [] },
  ]);
});

it('takes the names of the columns in any order, case and accent, and only needs two', () => {
  expect(pairs(' Reverso ,ANVERSO,nota\r\nB,A,x\r\n')).toEqual([['A', 'B']]);
  expect(read('Típo,anverso,reverso\nCompletar,La ____,x').cards[0].card.type).toBe('cloze');
});

it('reads the short format with the separator that makes sense', () => {
  expect(pairs('A,B\nC,D')).toEqual([['A', 'B'], ['C', 'D']]);
  expect(pairs('¿Qué es A, B y C?;Letras\nD, E;F')).toEqual([['¿Qué es A, B y C?', 'Letras'], ['D, E', 'F']]);
  expect(pairs('"Uno; dos",Tres\nCuatro,Cinco')).toEqual([['Uno; dos', 'Tres'], ['Cuatro', 'Cinco']]);
});

it('keeps separators, quotes and line breaks inside quotes, and counts rows as a spreadsheet', () => {
  expect(splitRecords('a;"b ""c""; d\ne";\r\n\r\n f; "g"', ';')).toEqual({ records: [['a', 'b "c"; d\ne', ''], [''], [' f', 'g']], openRow: null });
  expect(reasons('anverso;reverso\n"Uno\ndos";1\n;;\n\nTres;')).toEqual([[5, 'Falta el reverso.']]);
});

it('says what is wrong in each row and keeps the others', () => {
  const long = 'x'.repeat(2001);
  const text =
    HEADER +
    [
      'pregunta;2;Buena;Sí;;;',
      'dibujo;;A;B;;;',
      ';9;A;B;;;',
      ';dos;A;B;;;',
      ';;;B;;;',
      ';;A;;;;',
      'completar;;Sin espacio;B;;;',
      'ordenar;;A;Uno;;;',
      'ordenar;;A;Uno||Dos;;;',
      'ordenar;;A;Uno|Dos;Tres;;',
      ';;A;B;b;;',
      `;;A;${'y'.repeat(256)};C;;`,
      `;;${long};B;;;`,
      `;;A;${long};;;`,
      ';;A;B;C;D;E;F',
      `ordenar;;A;${Array(21).fill('p').join('|')};;;`,
      'constructor;;A;B;;;',
    ].join('\n');
  const file = read(text);
  expect(file.cards.map((c) => c.row)).toEqual([2]);
  expect(file.problems.map((p) => [p.row, p.reason])).toEqual([
    [3, 'El tipo «dibujo» no es válido: usa pregunta, completar u ordenar.'],
    [4, 'La unidad «9» no existe en la materia.'],
    [5, 'La unidad «dos» no existe en la materia.'],
    [6, 'Falta el anverso.'],
    [7, 'Falta el reverso.'],
    [8, 'Marca el espacio que hay que completar. Se marca con ____ en el anverso.'],
    [9, 'Escribe al menos dos pasos. Van en el reverso, separados por | y sin dejar ninguno vacío.'],
    [10, 'Escribe al menos dos pasos. Van en el reverso, separados por | y sin dejar ninguno vacío.'],
    [11, 'Las tarjetas de ordenar no llevan opciones incorrectas.'],
    [12, 'Hay opciones repetidas o iguales a la respuesta.'],
    [13, 'Con opciones incorrectas, la respuesta y cada opción pueden tener hasta 255 caracteres.'],
    [14, 'El anverso puede tener hasta 2000 caracteres.'],
    [15, 'El reverso puede tener hasta 2000 caracteres.'],
    [16, 'Tiene columnas de más: escribe entre comillas los textos con comas o punto y coma.'],
    [17, 'Puede tener hasta 20 pasos.'],
    [18, 'El tipo «constructor» no es válido: usa pregunta, completar u ordenar.'],
  ]);
});

it('explains a file it cannot use', () => {
  const problem = (text: string, units?: null) => {
    try {
      read(text, units);
      return 'none';
    } catch (err) {
      return (err as Error).message;
    }
  };
  expect(problem('Apuntes de clase\nsin columnas')).toBe(CSV_TEXTS.columns);
  expect(problem('tipo;unidad;pregunta;respuesta\n;;A;B')).toBe('Falta la columna anverso y la columna reverso.');
  expect(problem(HEADER)).toBe(CSV_TEXTS.noRows);
  expect(problem('A;B\nC;"D\nE;F')).toBe(CSV_TEXTS.quotes(2));
  expect(problem('A;B\n'.repeat(MAX_ROWS))).toBe('none');
  expect(problem('A;B\n'.repeat(MAX_ROWS + 1))).toBe(CSV_TEXTS.tooMany(MAX_ROWS + 1));
  // Without a subject only the units cannot be known.
  expect(problem('anverso;reverso;unidad\nA;B;', null)).toBe('none');
  expect(problem('anverso;reverso;unidad\nA;B;2', null)).toBe(CSV_TEXTS.subject);
  // A personal deck has none: those of the file do not count.
  expect(readCardFile('anverso;reverso;unidad\nA;B;2', 'none').cards).toMatchObject([{ card: { front: 'A', unitId: null } }]);
});

describe('what fits in the deck', () => {
  const make = (n: number, text = 'x'): FormCard[] =>
    Array.from({ length: n }, (_, i) => ({ key: `k${i}`, type: 'basic', unitId: null, front: text, back: text, options: [] }));
  const deck = (cards: FormCard[]): DeckForm => ({ name: 'Mazo', subjectId: 1, isPersonal: false, visibility: 'private', cards });

  it('stops at 500 cards with the ones there are', () => {
    expect(countThatFit(make(100), deck(make(400)))).toEqual({ count: 100, limit: null });
    expect(countThatFit(make(100), deck(make(450)))).toEqual({ count: 50, limit: 'cards' });
    expect(countThatFit(make(1), deck(make(MAX_CARDS)))).toEqual({ count: 0, limit: 'cards' });
  });

  it('stops before the request is too large, counting accents as the server does', () => {
    const cards = make(400, 'ñ'.repeat(1000));
    const { count, limit } = countThatFit(cards, deck([]));
    const size = (n: number) => Buffer.byteLength(JSON.stringify(toDraft(deck(cards.slice(0, n)))));
    expect(limit).toBe('size');
    expect(size(count)).toBeLessThanOrEqual(MAX_SENT_BYTES);
    expect(size(count + 1)).toBeGreaterThan(MAX_SENT_BYTES);
  });

  it('counts only the changes of a published deck', () => {
    const published = deck(make(300, 'x'.repeat(1400)).map((c, i) => ({ ...c, cardId: i + 1 })));
    const more = make(200, 'x'.repeat(1400));
    expect(countThatFit(more, published, published)).toEqual({ count: 200, limit: null });
    expect(countThatFit(more, published).limit).toBe('size');
  });
});
