# Mapa de navegación

Imagen: `docs/diagramas_navegacion/navegacion.png` (también en SVG). Los números son los de `04_pantallas.md`.

## Arranque

| Situación | Pantalla inicial |
|---|---|
| Sin sesión | Ingreso (1) |
| Sesión con correo sin verificar | Verifica tu correo (2) |
| Correo verificado sin datos personales | Completa tus datos (3) |
| Sin ninguna membresía activa | Según la elección guardada en el teléfono: Inicio del estudiante (6) para el estudiante y por defecto, Mis instituciones (22) para el profesor y Registrar mi institución (33) para quien la coordina. Un profesor por confirmar que no espera ninguna sección abre siempre 22 |
| Eligió «Estudiar por mi cuenta» en Mis instituciones (22) | Inicio del estudiante (6), sin institución |
| Institución activa con rol de estudiante | Inicio del estudiante (6) |
| Institución activa con rol de profesor | Panel docente (24) |
| Institución activa con rol de administrador de la institución | Áreas y administradores (34) |
| Institución activa con rol de administrador de área | Gestión académica (35), filtrada a su área |
| Superadministrador de la plataforma | No usa la aplicación móvil: trabaja desde una herramienta interna del servidor (CU-36) |

Si una persona tiene varios roles en la misma institución (por ejemplo, profesora y administradora), arranca en
el de mayor alcance y cambia de vista desde Mis instituciones (22).

## Barras de navegación

- **Estudiante:** Hoy (6) · Mazos (17) · Evaluar (12) · Perfil (21).
- **Profesor:** Resumen (24) · Mazos (17, con la opción Asignar a una sección en Detalle del mazo, CU-08) ·
  Evaluaciones (30 Crear evaluación y 32 Notas) · Perfil (21).
- **Administrador:** Áreas (34, solo de la institución) · Gestión académica (35) · Usuarios (36, solo de la
  institución) · Moderación (37, solo de la institución) · Perfil (21).
- Desde Perfil (21) todos llegan a Mis instituciones (22) y Ajustes (23).

## Otras reglas

- **Registrar una institución:** 1 → 2 → 3 → 33. La institución exige una cuenta verificada (`created_by`).
  Cuando 33 es la pantalla de inicio ofrece unirse con un código (22), volver a elegir cómo usar Memora o cerrar sesión.
  Quien no tiene una membresía activa también puede cerrar sesión desde 22.
- **Códigos:** el de una sección (6 caracteres) y el de una institución (8) sirven en 5 y en 22. Con uno de institución, 5 abre
  22 con el código puesto; con uno de sección, 22 abre 5. En los dos casos se confirma con Unirme.
- **Estudiante sin sección o sin institución:** entra a sus pestañas y estudia con mazos propios, también sin conexión y mientras una
  solicitud está por confirmar. Hoy (6) ofrece hacer el primer mazo, que abre Subir mazo (19) sin materia; Hoy, Mazos (17) y Evaluar
  (12) mantienen a la vista Unirme a una sección (5), y Hoy y Evaluar también sus solicitudes por confirmar. Evaluar explica que
  necesita una sección. Cuando lo admiten, sus mazos propios siguen igual.
- **Estudiar por mi cuenta (22):** quien no es estudiante en ninguna institución (un profesor, un administrador o quien espera que lo
  confirmen) abre con esa opción las pestañas del estudiante sin institución, y vuelve a su rol desde el mismo lugar.
- **Mazo propio:** su detalle (18) no tiene Copiar, Asignar ni reportes; se practica, se edita y se elimina como los demás. Sale en
  Mis mazos, Hoy (6) y Progreso (15) con cualquier institución activa.
- **Editar un mazo (CU-22):** Detalle del mazo (18) → Editar abre Subir mazo (19) con los datos cargados.
- **Practicar (CU-20):** Detalle del mazo (18) → Practicar ahora pregunta si todo el mazo o una unidad y abre las tarjetas como en
  la Sesión de repaso (9), con el aviso de que no cambia los próximos repasos. Al terminar o salir vuelve al Detalle. No tiene
  maqueta propia, solo la ve el estudiante y funciona sin conexión.
- **Evaluación diagnóstica (8):** se ofrece al tocar Empezar en Hoy (6), antes de la Sesión de repaso (9), si ese repaso empieza un
  mazo que la tiene, y en Detalle del mazo (18) mientras no se haya empezado. Al terminar o salir vuelve a donde se abrió. Salir
  a la mitad pide confirmar, porque se presenta una sola vez.
- **Rendimiento por tema (CU-17):** Mi sección (25) → Ver rendimiento por tema abre el dominio promedio de cada unidad de esa
  sección. No tiene maqueta propia y requiere conexión.
- **Lapso cerrado:** el Panel docente (24) dice qué lapso cerró y lleva a Secciones archivadas, la misma pantalla de la pestaña
  Evaluaciones.
- **Profesor en espera:** en 5 y 22, Actualizar vuelve a preguntar si la institución ya aprobó la solicitud; si lo hizo, abre 24.
- **Avalar un mazo (CU-07):** Panel docente (24) → Revisar abre los mazos de esa sección que esperan aval → cada uno
  abre todas sus tarjetas con Avalar, que pide confirmar, y Rechazar, que pide un comentario. Estas dos pantallas no tienen maqueta y requieren conexión.
- **Anular un intento:** Notas de la evaluación (32) → Intentos sin terminar muestra quién tiene uno, desde cuándo y si se le
  acabó el tiempo → Anular pide confirmar y avisa que las respuestas que un teléfono no haya enviado se pierden. Requiere
  conexión y no se ofrece en una sección archivada. Queda en la bitácora (37).
- **Invitación a una sección (RF-04):** el QR de Invitar a la sección (26) se lee desde Unirse a una sección (5), y el enlace
  `memora://u/CODIGO` abre esa pantalla con el código puesto; en los dos casos falta confirmar con Unirme. Si la persona aún no
  ha entrado, el enlace espera en el teléfono hasta un día, y durante una evaluación o el Reto pregunta antes de salir. Lo que
  se comparte y contiene el QR es `https://<servidor>/u/CODIGO`: en el navegador muestra una página del servidor con el código y
  el botón «Abrir en Memora», que usa `memora://u/CODIGO`. La aplicación solo acepta la dirección del servidor con el que se
  compiló.
- **Avisos (7):** se abre con la campana de la primera pantalla de cada rol (6, 24, 34 y, el administrador de área, 35), que
  muestra cuántos hay sin leer. Cada aviso abre la pantalla de su campo `notification.link`, que tiene la forma
  `pantalla`, `pantalla/ID`, `pantalla/seccion/ID`, `pantalla/institucion/ID` o `pantalla?dato=valor`:

  | `link` | Abre | Lo usan |
  |---|---|---|
  | `evaluacion/ID` | Evaluar (12) | `new_assessment` (también «Intento anulado»), `assessment_closing` |
  | `resultados/ID` | Resultados (14) de ese intento | `grade_published` |
  | `mazo/ID` | Detalle del mazo (18) | `endorsement_update` |
  | `solicitudes/seccion/ID` | Solicitudes de ingreso (27) | `join_request` al profesor |
  | `usuarios/institucion/ID`, `moderacion/institucion/ID` | Usuarios (36), Moderación (37) | `join_request` y `report_update` al administrador |
  | `inicio/institucion/ID` | Inicio (6) | `membership_update` |
  | `instituciones` | Mis instituciones (22) | `membership_update` |
  | `reportes?tarjeta=ID` | Reportes (29) en esa tarjeta | `leech_alert`, `report_update` al autor |

  Sin `link`, el aviso solo se marca como leído, salvo «Solicitud aprobada» de una institución: el teléfono lee en su texto la
  institución y el rol, y abre su primera pantalla. El teléfono deduce la institución del destino y la activa si hace falta.
  Con el ID se va directo, si la persona conserva ahí el rol que hace falta. Los avisos anteriores no traen el ID de la
  sección ni de la institución: se compara el nombre completo que trae el texto y solo se abren si hay una única
  coincidencia. Si hay dudas, el destino ya no existe o la persona perdió el acceso, se explica debajo del aviso y no se
  cambia de institución.
- **Pendiente en Evaluar:** Inicio (6) muestra las mismas tarjetas de Evaluar (12) para lo que falta: una evaluación por presentar abre
  Antes de empezar (12b), una a medias vuelve a su pregunta (13) y un plan abre su repaso. Mientras quede algo, no dice «¡Estás listo por hoy!».
- **Antes de empezar (12b):** una evaluación pasa por la pantalla de sus reglas antes de su primera pregunta (13). «Empezar ahora» crea
  el intento y pone a correr el reloj; volver atrás no lo crea. El Reto de dominio (11) también espera «Empezar ahora».
- **Salir de una evaluación (13):** la X, el botón atrás del teléfono y abrir un aviso o un enlace la dejan en pausa, igual que «Pausar». Un solo toque
  en «Continuar» la sigue desde la misma pregunta. Cerrar la aplicación o cambiar a otra sin salir no la pausa: el tiempo sigue corriendo.
- **Intento en otro teléfono:** Evaluar (12) no lo abre: dice que se termina allí o, si ese teléfono se perdió, que el profesor
  puede anularlo. Si lo anulan con Presentar evaluación (13) abierta, la pantalla lo explica y vuelve a Evaluar (12).
- **Sin conexión:** todo lo del estudiante funciona salvo el registro, unirse a una sección o institución, publicar
  mazos y descargar mazos nuevos.

```mermaid
flowchart TB
  classDef est fill:#F2A93B,stroke:#C17A14,color:#0E1430
  classDef prof fill:#CFF1E7,stroke:#0E7C6A,color:#0E1430
  classDef adm fill:#FFFFFF,stroke:#1E2A5A,color:#0E1430
  classDef com fill:#1E2A5A,stroke:#1E2A5A,color:#FFFFFF

  subgraph REG["Registro e ingreso"]
    P1["1 Ingreso y registro"]:::com --> P2["2 Verifica tu correo"]:::com --> P3["3 Completa tus datos"]:::com --> P4["4 Guía de inicio"]:::com
  end

  P4 -->|"Soy estudiante"| HOY
  HOY -->|"sin sección"| P5
  P4 -->|"Soy profesor, sin membresía"| P22
  P4 -->|"ya pertenece por la lista"| HOY
  P3 -->|"si coordina una institución"| P33

  subgraph EST["Estudiante · pestañas Hoy · Mazos · Evaluar · Perfil"]
    HOY["6 Inicio del estudiante (Hoy)"]:::est
    P5["5 Unirse a una sección"]:::est --> HOY
    HOY --> P7["7 Avisos"]:::est
    HOY --> P8["8 Evaluación diagnóstica"]:::est --> P9["9 Sesión de repaso"]:::est --> P10["10 ¿Por qué veo esta tarjeta?"]:::est
    HOY --> P11["11 Reto de dominio"]:::est
    P9 --> P16["16 Unidad dominada"]:::est
    EV["12 Evaluar"]:::est --> P13["13 Presentar evaluación"]:::est --> P14["14 Resultados y plan de refuerzo"]:::est
    HOY --> P15["15 Progreso"]:::est
    HOY -->|"pestaña"| EV
    HOY -->|"pestaña"| MZ
    HOY -->|"pestaña"| PF
    MZ["17 Mazos"]:::est --> P18["18 Detalle del mazo"]:::est --> P20["20 Reportar error"]:::est
    P9 --> P20
    MZ --> P19["19 Subir mazo"]:::est
    PF["21 Perfil"]:::est --> P22["22 Mis instituciones"]:::est
    PF --> P23["23 Ajustes y cuenta"]:::est
  end

  subgraph PROF["Profesor (institución activa con rol teacher)"]
    PD["24 Panel docente"]:::prof --> MS["25 Mi sección"]:::prof
    MS --> INV["26 Invitar a la sección"]:::prof
    MS --> SOL["27 Solicitudes de ingreso"]:::prof
    MS --> DE["28 Desempeño del estudiante"]:::prof
    MZ -->|"su autor"| RP
    RP -->|"Corregir tarjeta"| P19
    PD --> RP["29 Reportes y tarjetas problemáticas"]:::prof
    PD -->|"pestaña Evaluaciones"| CE["30 Crear evaluación"]:::prof --> RV["31 Revisar preguntas"]:::prof
    PD --> NT["32 Notas de la evaluación"]:::prof
  end

  subgraph ADM["Administración (institution_admin o area_admin)"]
    P33["33 Registrar mi institución"]:::adm --> AR["34 Áreas y administradores"]:::adm
    AR --> GA["35 Gestión académica"]:::adm
    AR --> US["36 Usuarios"]:::adm
    AR --> MO["37 Moderación y bitácora"]:::adm
  end

  P22 -->|"institución activa con rol de profesor"| PD
  P22 -->|"rol de administrador de la institución"| AR
  P22 -->|"rol de administrador de área"| GA
  PD -->|"pestaña Mazos"| MZ
  PD -->|"pestaña Perfil"| PF
```
