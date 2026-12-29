// What a new institution has to do before its students can enter a section, in order (screen 34). The server counts what
// there is, so each step is marked by itself.
import type { Overview } from '../../services/api/admin';

/** Where the step is done: the form of this screen, a form or the list of Gestión académica (35), or Usuarios (36). */
export type StepTarget = 'area' | 'term' | 'subject' | 'section' | 'sections' | 'users';
export type Step = { target: StepTarget; title: string; how: string; isDone: boolean };

/** Empty with a server that does not send the counts yet. */
export function firstSteps({ setup, areas }: Overview): Step[] {
  if (!setup) return [];
  const area: Step = {
    target: 'area',
    title: 'Crea un área',
    how: 'Una facultad, una escuela o un programa. Agrupa las materias.',
    isDone: areas.length > 0,
  };
  return [
    // A course gets its area «General» when it is registered.
    ...(setup.type === 'course' && area.isDone ? [] : [area]),
    { target: 'term', title: 'Crea un lapso', how: 'El período en que se dictan las secciones, con su inicio y su cierre.', isDone: setup.terms > 0 },
    { target: 'subject', title: 'Crea una materia', how: 'Con su código y su nombre. Las unidades se agregan después.', isDone: setup.subjects > 0 },
    { target: 'section', title: 'Abre una sección', how: 'Un grupo de estudiantes de una materia en un lapso.', isDone: setup.sections > 0 },
    setup.teachers === 0
      ? {
          target: 'users',
          title: 'Asigna un profesor',
          how: 'Dale el código de la institución para que entre como profesor. Después confírmalo en Usuarios y elígelo en su sección.',
          isDone: setup.sectionsWithTeacher > 0,
        }
      : {
          target: 'sections',
          title: 'Asigna un profesor',
          how: 'Toca la sección, elige su profesor y guarda.',
          isDone: setup.sectionsWithTeacher > 0,
        },
    {
      target: 'sections',
      title: 'Reparte el código de la sección',
      how: 'Toca la sección para copiarlo y dáselo a tus estudiantes: lo escriben al entrar a Memora.',
      isDone: setup.enrollments > 0,
    },
  ];
}
