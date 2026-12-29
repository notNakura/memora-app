// The file "Descargar ejemplo" gives in Importar tarjetas (19): a spreadsheet opens it and it can be imported as it is.
// Without `unidad`, which would ask to choose the subject first. With semicolons, as Excel in Spanish.
export const EXAMPLE_NAME = 'ejemplo-tarjetas-memora.csv';

const ROWS = [
  ['tipo', 'anverso', 'reverso', 'incorrecta_1', 'incorrecta_2', 'incorrecta_3'],
  ['pregunta', '¿Qué es una clave primaria?', 'El dato que identifica cada fila', 'Una contraseña', 'La primera tabla', 'El nombre de la tabla'],
  ['completar', 'Una clave ____ apunta a otra tabla.', 'foránea', '', '', ''],
  ['ordenar', 'Ordena las formas normales', '1FN | 2FN | 3FN', '', '', ''],
];
export const EXAMPLE_CSV = `${ROWS.map((row) => row.join(';')).join('\r\n')}\r\n`;
