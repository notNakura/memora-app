// The file "Descargar plantilla" gives for the list of people (docs/06_importacion_csv.md). With semicolons, as Excel in
// Spanish. Nobody has the ID numbers of its rows, which the server does not accept: loaded without changes, it creates no
// account.
export type RosterKind = 'institution' | 'section';

export const TEMPLATE_NAME = 'plantilla-inscritos-memora.csv';

const HEADER = ['cedula', 'nombres', 'apellidos', 'correo'];
const ROWS = [
  ['V-00000', 'Ana', 'Pérez Díaz', 'ana@ejemplo.com'],
  ['V-00000', 'Luis', 'Mora Rojas', 'luis@ejemplo.com'],
];
/** Only the list of the institution: the one of a section has only its students. */
const EXTRA = [
  ['rol', 'seccion'],
  ['estudiante', 'ABC234'],
  ['profesor', ''],
];

export function templateCsv(kind: RosterKind): string {
  const rows = [HEADER, ...ROWS].map((row, i) => (kind === 'institution' ? [...row, ...EXTRA[i]] : row));
  return `${rows.map((row) => row.join(';')).join('\r\n')}\r\n`;
}
