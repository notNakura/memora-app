# Lógica de repaso y evaluación

## FSRS en una línea

Cada tarjeta, por estudiante, tiene **estabilidad (S)** y **dificultad (D)**. La probabilidad de
recordarla hoy es la **recuperabilidad**:

```
R(t, S) = (1 + 19/81 · t / S) ^ -0.5        t = días desde el último repaso
```

Con retención deseada 0.90 el próximo repaso cae a S días. En general:

```
intervalo = S / (19/81) · (retencion ^ -2 − 1)
```

- `1`: R = 100 % justo después de repasar.
- `−0.5`: forma de la curva (ley de potencia ajustada a datos reales de repasos).
- `19/81`: sale de exigir R = 0.9 cuando t = S (definición de estabilidad): 0.9⁻² − 1 = 100/81 − 1.

**Implementación:** usar `ts-fsrs` con parámetros por defecto (FSRS-5, 19 parámetros w0…w18 que trae la
librería) y `request_retention = app_user.desired_retention`. **No** usar el optimizador.
La versión queda fijada en `ts-fsrs` 4.7.1: desde la 5.0 los valores por defecto son FSRS-6, con otra curva.
La estabilidad y la dificultad se redondean a 2 decimales (la precisión de `card_state`) en cada repaso, para que
recalcular desde `review_log` dé el mismo resultado en el teléfono y en el servidor.

## Calificaciones

`1 Otra vez · 2 Difícil · 3 Bien · 4 Fácil`. Se guardan dos valores en `review_log`:
- `rating`: lo que marcó el estudiante.
- `applied_rating`: lo que usó FSRS después de la corrección por tiempo.

**Corrección por tiempo:** si `rating = 3` y `response_time_ms > 2 × card_state.avg_response_ms`,
entonces `applied_rating = 2`. Actualizar `avg_response_ms` (media móvil) en la misma transacción:
`promedio + 0.25 × (tiempo − promedio)`; el primer repaso fija el promedio.

## Estados de la tarjeta (`card_state.status`)

`new → learning → review → mastered`
- `mastered`: estabilidad > 21 días y tiempo de respuesta por debajo del promedio. Una tarjeta ya dominada lo sigue
  siendo mientras se recuerde y su estabilidad supere 21 días.
- Fallo (`applied_rating = 1`): vuelve a `learning`, `lapses + 1`. Con `lapses ≥ 8` → `is_leech = true`,
  notificación `leech_alert` al autor del mazo.
- Formato (`format`): `choice` (4 opciones) mientras la estabilidad sea baja; `typing` cuando la
  estabilidad supera unos 7 días.

## Cola del día

1. Calcular R de las tarjetas con `due_at ≤ ahora`. También entran antes de esa fecha las que ya tienen R por debajo de
   una meta que subió después de programarlas (modo examen o nueva `desired_retention`). Si la meta no subió, se
   respeta la fecha que mostró el botón: FSRS suma hasta 2 días para separar Difícil, Bien y Fácil, y una diferencia
   de ese tamaño no adelanta la tarjeta.
2. Ordenar de menor a mayor R (más riesgo primero).
3. Agregar nuevas hasta `app_user.daily_new_limit`, descontando las que ya se vieron hoy.
4. Intercalar materias y unidades. Un repaso se adelanta como máximo 9 puestos, para no perder el orden por riesgo.
5. Unidades bloqueadas: no entran tarjetas **nuevas** de una unidad si la anterior no está dominada, salvo que exista
   un registro en `unit_unlock`. Las tarjetas que el estudiante ya empezó siguen saliendo cuando les toca, aunque la
   unidad anterior baje después del dominio exigido. Una unidad está dominada cuando al menos el 80 % de sus tarjetas (en los mazos del
   estudiante) está en `mastered`; las unidades sin tarjetas se saltan. El servidor tiene una copia de esta regla
   (`src/sync/locked-units.ts` de memora-api) para decirle al profesor qué unidades tiene bloqueadas: deben ir iguales.
6. Entran los mazos propios, agregados o asignados a una sección activa, de todas las instituciones del estudiante,
   salvo las suspendidas (solo lectura).
7. Si se está aplicando una descarga, la cola espera a que termine para no mezclar datos viejos y nuevos.

**Resumen en Inicio (6):** son las mismas tarjetas de la cola. *Nuevas*: sin ningún repaso. *Difíciles*: con dificultad
FSRS de 6 o más (empezaron en Otra vez o Difícil, o se olvidaron después) o marcadas como problemáticas. *De repaso*: las
demás. El tiempo suma `avg_response_ms` de cada tarjeta, o el promedio del estudiante si la tarjeta no tiene; sin
ningún promedio no se muestra.

## Modo examen

Si el mazo tiene `deck_assignment.exam_date` o `deck_subscription.exam_date` en los próximos 14 días, usar una
retención de 0.95 (o la del estudiante, si es mayor) para ese mazo: el intervalo baja a ≈ 0.46 · S.

## Práctica libre

`review_log.source = 'practice'`: se registra la respuesta pero **no** se actualiza `card_state`
(`new_stability` y `new_difficulty` quedan nulos; el CHECK de la base de datos lo exige).

- **Qué tarjetas:** todas las activas del mazo o de la unidad elegida, les toque o no, mezcladas y una vez cada una. El mazo tiene
  que ser uno de los que la persona estudia (los de la cola del día): solo esos están en el teléfono.
- **Unidades bloqueadas:** se pueden practicar. El bloqueo solo decide qué tarjetas nuevas entran en la cola del día, y practicar
  no lo cambia: la unidad sigue bloqueada hasta dominar la anterior.
- **Calificación:** se marca igual que en un repaso, sin intervalos ni corrección por tiempo. Otra vez no repite la tarjeta.
- **No cuenta** para la cola del día, el límite de nuevas, el tiempo promedio, la racha, el progreso, las insignias, el reto, el
  plan de refuerzo ni los recordatorios.

## Racha

- Sube una vez por día al guardar el primer repaso, en la misma transacción (`streak.last_activity_date` es el día local
  del teléfono). La práctica libre no cuenta.
- Se corta al pasar un día completo sin repasar, salvo que ese día esté congelado. Un día congelado conserva la racha,
  pero no suma. `current_days` no baja solo: lo que se muestra se calcula con el día de hoy.
- «Congelar mañana» (Ajustes, 23) gasta una congelación y guarda ese día en `last_freeze_date`. Si al final la persona
  repasa ese día, la recupera.
  Congelar mañana no cubre el día de hoy: si la persona todavía no ha repasado hoy, Ajustes lo avisa antes de gastarla.
- Dos teléfonos: `docs/07_sincronizacion.md`, regla 5.

## Insignias

Las entrega el servidor al sincronizar (`user_badge`). Cada una se entrega **una sola vez por persona y no se quita**, aunque
después falle una tarjeta, se agreguen tarjetas o se pierda la racha. El teléfono no escribe `user_badge`: aplica estas mismas
reglas a sus datos para mostrar el logro sin conexión, y al sincronizar recibe la insignia.

| Código | Insignia | Se obtiene cuando |
|---|---|---|
| `UNIT_MASTERED` | Unidad dominada | Todas las tarjetas que cuentan de alguna unidad están en `mastered` a la vez. |
| `STREAK_7` | Siete días | `streak.best_streak` llega a 7. Un día congelado conserva la racha, pero no suma. |
| `FIRST_CHALLENGE` | Primer reto superado | Un reto terminado (`finished_at`) tiene al menos una tarjeta y todas están confirmadas (`challenge_card.confirmed`). |

- **Tarjetas que cuentan en una unidad:** las activas con ese `unit_id` en todos los mazos que la persona estudia, juntos. Son los
  mazos de la cola del día: propios, agregados o asignados a una sección activa. Una tarjeta sin repasos cuenta como no dominada.
- **No cuentan:** las tarjetas sin unidad, las inactivas (eliminadas, o copias que guarda una evaluación), los mazos eliminados,
  los de una institución suspendida y los que la persona ya no puede ver, por ejemplo los ocultos por moderación (salvo a su autor).
  Tampoco cuenta un reto con tarjetas de un mazo que ya no puede ver.
- **Dominada al 100 %, no al 80 %:** el 80 % de la cola del día solo abre la unidad siguiente; la insignia pide todas.
- **El orden importa, el envío no:** si la unidad se dominó y después, sin conexión, se falló una tarjeta, se presentó una
  evaluación o se agregó un mazo, la insignia se entrega igual. Para eso los cambios se envían en el orden en que se hicieron, y
  `finished_at` de un reto se envía después de sus tarjetas.
- **Quien ya cumplía** la condición la recibe en su siguiente sincronización.
- No se crea un aviso por insignia.
- **Pantalla Unidad dominada (16):** sale durante el repaso que deja dominadas todas las tarjetas de una unidad, una sola vez
  por unidad y teléfono, aunque después se olvide una tarjeta y se vuelva a dominar. No depende de la insignia, que es una
  por persona.

## Evaluación diagnóstica

Al empezar un mazo, la persona responde unas preguntas para no repasar desde cero lo que ya sabe (CU-09).

- **Qué se pregunta:** una muestra de 5 a 10 tarjetas con opciones, repartidas entre las unidades. La prepara el servidor con el
  mazo, sin que el autor haga nada (`assessment.type = 'diagnostic'`). Un mazo con menos de 5 tarjetas así no tiene diagnóstica y
  empieza directamente.
- **Cuándo se ofrece:** si el mazo tiene diagnóstica, la persona no la ha presentado y todas sus tarjetas siguen como Nuevas.
  Aparece al empezar el repaso que traería sus primeras tarjetas y en Detalle del mazo.
  - Si el repaso empieza varios mazos, se ofrecen juntos en una lista y cada quien responde los que quiera.
  - «Empezar el repaso» la salta con un toque. Ese teléfono no la vuelve a ofrecer antes del repaso; sigue en Detalle del mazo
    hasta que se repase la primera tarjeta.
- **Cómo se responde:** sin límite de tiempo y sin decir si una respuesta es correcta. «No lo sé todavía» se guarda sin opción
  (`selected_option_id` nulo) y, como un fallo, solo deja la tarjeta como Nueva.
- **Al terminar:** cada acierto cuenta como el primer Bien de la tarjeta, a la hora en que terminó el intento: estabilidad y
  dificultad iniciales de FSRS, estado `review` y próximo repaso según la meta de retención (la del modo examen, si aplica). El tiempo de
  respuesta queda como su promedio; sin un tiempo medido se toman 30 segundos. Las demás tarjetas siguen como Nuevas.
- **Si se sale antes,** el intento termina ahí: lo respondido cuenta y el resto queda como Nuevas.
- **Una sola vez por mazo,** aunque el autor corrija tarjetas y la muestra cambie. Si corrigió una después de preguntada, el
  acierto vale para la tarjeta que se sigue repasando (`review_card_id`).
- **No cuenta** para la racha, el límite de nuevas, la nota ni el historial de repasos (`review_log`), y no aparece en Evaluar ni en
  Resultados.

## Reto de dominio

Lo propone el Planificador, no el estudiante, y se puede dejar para después sin consecuencias.

- **Qué tarjetas:** las de los mazos de la cola del día en estado `mastered`, o en `review` con estabilidad de más de 21 días.
  No entran las que ya se repasaron hoy. Solo las que tienen cuatro opciones distintas y una sola correcta, igual que en las
  evaluaciones: las de ordenar y las de imagen no las tienen. Las opciones son las que trae la tarjeta; el teléfono no inventa ninguna.
- **Cuántas:** de 8 a 15. Si hay más, las de menor probabilidad de recuerdo. Con menos de 8 no se propone.
- **Cuándo:** si pasaron 7 días desde que empezó el último reto en ese teléfono. Si un mazo tiene en los próximos 3 días un examen
  o una evaluación sin presentar, bastan 3 días, y el reto lleva solo tarjetas de esos mazos (si reúnen 8).
- **«Ahora no»:** no se vuelve a proponer en 3 días.
- **Tiempo:** 8 s por pregunta × `app_user.time_factor`; el total es la suma, unos 2 minutos con 15 tarjetas. Con el lector de
  pantalla activo se multiplica además por 5, para poder oír la pregunta y las opciones; con letra grande en el teléfono (más de
  1,3 veces la normal), por 2, porque la pregunta y las opciones ya no caben juntas. Se guarda el tiempo que de verdad se dio.
- **Acierto a tiempo:** `challenge_card.confirmed = true`, se registra como Bien y el próximo repaso se aleja. Pasa por la misma
  corrección por tiempo que un repaso.
- **Fallo o tiempo agotado:** se registra como Otra vez. La tarjeta pasa a `learning`, como con cualquier fallo, y vuelve al repaso
  del día. Si se agotó el tiempo, no se guarda opción.
- **Reloj:** corre solo mientras la pregunta está en pantalla y no usa la hora del teléfono, así que cambiarla no da ni quita
  tiempo. Pausar, salir, bloquear el teléfono o cambiar de aplicación lo detienen, y sigue con los segundos que quedaban; cada vez
  suma uno a `challenge.pauses`.
- **Más tiempo:** cada vez que se pide, la pregunta en pantalla recibe el tiempo de otra pregunta y se suma a
  `challenge.extra_time_sec`. No hay un máximo.
- **A medias:** se puede seguir durante 24 horas, desde la misma pregunta. Después, o con «Ahora no», queda sin `finished_at`: lo
  respondido cuenta, lo que faltaba no cuenta como fallo y no da la insignia.
- **Tarjetas que ya no se pueden preguntar** (se quitó el mazo, se suspendió la institución o se repasaron entretanto): se
  saltan sin contar como fallo.

## Evaluaciones

- Estados: `draft → published → closed`. El profesor revisa preguntas en borrador (`prompt_override`).
- Cada pregunta apunta a una tarjeta. Si el autor la corrige después de preguntada, la pregunta conserva una copia
  inactiva de cómo era y `review_card_id` (lo envía el servidor) dice qué tarjeta se sigue repasando.
- Tiempo efectivo = tiempo configurado × `time_factor` + `assessment_exception.extra_time_sec`. Con límite por
  pregunta, cada una recibe una parte igual del tiempo extra. Lo que dura una pausa no cuenta.
- Durante el intento no se dice si una respuesta es correcta.
- **Tiempo agotado:** si había una opción marcada, es la respuesta; sin opción marcada, la pregunta cuenta como fallada. Vale para el
  tiempo de una pregunta y para el total, también sin conexión y con la aplicación en segundo plano o cerrada. La respuesta queda
  con el momento exacto en que se acabó el tiempo; una opción tocada después no cuenta. Al volver de una pausa, la opción sigue marcada.

### Calificación

- `mastery_pct` = 100 × puntos de los aciertos ÷ puntos de todas las preguntas, con dos decimales. `grade` es la misma
  proporción sobre 20. Una pregunta sin responder cuenta como fallada.
- La meta se alcanza si `mastery_pct ≥ min_mastery × 100`.
- La nota sobre 20 solo se muestra (y solo sale del servidor) si `show_grade`. El dominio se muestra siempre.
- Si `updates_cards`, al terminar el intento cada acierto cuenta como Bien y cada fallo como Otra vez, que devuelve la
  tarjeta a `learning`. El tiempo de respuesta no corrige la calificación ni mueve el promedio de la tarjeta.
- Con dos intentos, para la nota vale el de mayor dominio y, si empatan, el último.

### Qué se falló

- Resultados dice siempre cuántas preguntas se fallaron. Cuáles fueron, con lo que se respondió y la respuesta correcta, solo se
  muestra cuando a esa persona ya no le queda ningún intento posible en esa evaluación. Lo decide el servidor:
  - alcanzó la meta, terminó el segundo intento o la evaluación no tiene segundo intento; o
  - la evaluación cerró para ella, contando la fecha que le haya dado su profesor.
- Con un intento en curso no se muestra, aunque ya haya cerrado: todavía se puede terminar.
- **Si se reabre** (para todos o con otra fecha para esa persona) y vuelve a tener un intento, la lista desaparece en la siguiente
  sincronización, pero la persona pudo haberla visto. Aun así puede presentarla: es una decisión del profesor, y la
  aplicación se lo recuerda al reabrir. Al cerrar otra vez, vuelve a mostrarse.
- Después de mostrarla porque cerró, no se acepta un segundo intento que diga haber empezado antes de ese cierre: se podría haber
  respondido con la lista a la vista, cambiando el reloj o en otro teléfono.

### Plan de refuerzo

- Se crea si no se alcanzó la meta y `creates_plan`: las tarjetas falladas, en el orden de las preguntas, en 3 días y en
  grupos lo más parejos posible (los primeros días llevan una más). No entran las tarjetas que su autor eliminó.
- Una tarjeta está hecha cuando se recuerda (Difícil, Bien o Fácil) en un repaso del plan (`review_log.source =
  'reinforcement'`) posterior al intento. Un repaso normal de Hoy no cuenta para el plan.
- El plan está completo cuando no le quedan tarjetas activas por hacer.

### Segundo intento

- Hay uno solo, si `allows_retake`, el primero no alcanzó la meta y su plan está completo. Si no se creó plan, se
  habilita al terminar el primero.
- Debe empezar antes del cierre, igual que el primero.

### Intento anulado

- Un intento solo se termina en el teléfono donde empezó. Si ese teléfono se perdió, se dañó o se reinstaló la aplicación, el
  profesor de la sección puede anularlo mientras no haya terminado.
- Anularlo borra el intento con sus respuestas: no cuenta para la nota, el plan ni el segundo intento, y el siguiente vuelve a
  tener el mismo número. Los repasos hechos mientras tanto se conservan.
- El siguiente debe empezar antes del cierre que vale para esa persona. Si la evaluación ya cerró, hace falta otra fecha.

### Excepciones por estudiante (`assessment_exception`)

- El profesor concede tiempo extra, otra fecha de cierre o ambas, con una justificación.
- Para esa persona vale el cierre más tardío entre el general y `new_closes_at`, en los dos intentos.

## Explicación "¿por qué veo esta tarjeta?"

Mostrar: fecha del último repaso, R actual frente a la meta, próximo intervalo si acierta y, si aplica,
la corrección por tiempo del último repaso (`rating ≠ applied_rating`).

## Mensajes y notificaciones

- Tipos en `notification.type`: review_due, new_assessment, assessment_closing, plan_reminder,
  grade_published, report_update, endorsement_update, leech_alert, membership_update, join_request.
- El recordatorio diario se programa con `expo-notifications` a la hora `app_user.reminder_time` si
  `notifications_enabled` es verdadero y hay tarjetas pendientes. Son avisos del propio teléfono: no hay servidor de
  notificaciones ni credenciales, y llegan sin conexión y con la aplicación cerrada.
  - **Qué días:** un aviso programado no puede consultar la base cuando llega. Por eso se calcula de antemano, día por día,
    qué tendrán a esa hora la cola del día y los planes de refuerzo, con sus mismas reglas. El día en que no quedará nada no
    se programa. Se buscan hasta 14 avisos en los próximos 30 días: tras 14 avisos sin abrir la aplicación, no llegan más.
  - **Plan de refuerzo:** se recuerda mientras le queden tarjetas para ese día o para días anteriores. Si también hay repaso,
    llega un solo aviso que menciona los dos.
  - **Cuándo se rehacen:** al abrir la aplicación, al salir de ella, después de cada sincronización (también la que se pide
    al terminar un repaso) y al cambiar la hora, la cuenta o el permiso. Solo se tocan los que cambiaron. Durante una evaluación en curso, que
    sincroniza en cada respuesta, no se rehacen: se hace una vez al terminarla o al salir de ella.
  - **Cuándo se cancelan:** al desactivarlos, al cerrar sesión o al entrar con otra cuenta (los de la anterior se quitan
    antes de calcular los nuevos, por si ese cálculo falla). Si la sesión venció o se abrió sin
    conexión, siguen.
  - **Hora:** es la del reloj del teléfono. Si la zona horaria cambia con la aplicación cerrada, el iPhone la sigue; en
    Android se corrige al abrirla. No se piden alarmas exactas, así que en Android puede llegar unos minutos después.
  - **Permiso:** se pide al activar el recordatorio en Ajustes (23), nunca al abrir la aplicación. El interruptor aparece
    encendido solo si la persona lo quiere y el teléfono lo permite; si falta el permiso, Ajustes lo explica. Solo lo ve quien
    es estudiante en alguna institución.
  - **Invitación en Hoy (6):** como el recordatorio viene activado de fábrica, a quien lo tiene así y nunca respondió la
    pregunta del teléfono se le ofrece activarlo, debajo de todo lo demás. El permiso se pide solo si acepta. Responda lo que
    responda, o si elige «Ahora no», no vuelve a aparecer para esa cuenta en ese teléfono.
  - **Con la aplicación abierta:** se muestra si queda algo por repasar y no se está en un repaso, en una evaluación ni en el reto.
  - **Textos:** se leen con el teléfono bloqueado, así que no llevan nombres, notas ni contenido de tarjetas.
  - **Al tocarlo:** abre Hoy (6) o, si solo toca el plan, su repaso. Si la sesión venció, se abre después de ingresar. Con una
    evaluación en curso, también en pausa, primero pregunta si quiere salir de ella.
- **Género gramatical:** si `app_user.sex` es `female` se usa la forma femenina ("Bienvenida",
  "¡Lo lograste, estás lista!"), si es `male` la masculina y si es nulo o `unspecified` una redacción
  neutra ("Te damos la bienvenida", "¡Lo lograste!"). Guardar cada texto con sus tres variantes.
- La edad se calcula desde `birth_date` y solo se usa en estadísticas agrupadas del administrador.
- **Estadísticas de los estudiantes** (Usuarios, 36): cuántos estudiantes activos de la institución hay por sexo (femenino,
  masculino, sin indicar) y por edad (menos de 18, 18 a 20, 21 a 23, 24 a 26, 27 o más, sin indicar). «Prefiero no decirlo»
  cuenta como sin indicar y la edad se calcula con el día de Venezuela.
  - **Quién las ve:** solo el administrador de la institución, con conexión. No se guardan en el teléfono.
  - **Grupos pequeños:** un grupo con menos de 5 personas (también 0) aparece como «Oculta», igual que el siguiente más pequeño
    y los que empaten con él. El total se conoce, así que ocultar solo los pequeños permitiría deducirlos restando. Con esta
    regla siempre quedan ocultas al menos dos cantidades distintas y nada indica cuál es de cada grupo. Lo decide el servidor:
    la cantidad oculta nunca llega al teléfono.
