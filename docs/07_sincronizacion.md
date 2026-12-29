# Sin conexión y sincronización

## Modelo

- El teléfono tiene una réplica SQLite (`database/memora_sqlite.sql`, 34 tablas) con los datos del usuario:
  sus instituciones y membresías, secciones, mazos, tarjetas, `card_state`, historial, evaluaciones abiertas y
  notificaciones.
- Toda escritura local se registra también en `pending_change` (tabla, id, operación, JSON).
- Varias personas pueden usar el mismo teléfono: cada cambio guarda su cuenta (`pending_change.user_id`) y solo se envía
  con la sesión de esa cuenta. Al cerrar sesión con cambios sin enviar, o si la sesión termina sola, la aplicación avisa que
  se enviarán cuando la persona vuelva a entrar en ese teléfono. La descarga de una cuenta no toca lo pendiente de otra.
- Al recuperar conexión se envían los cambios pendientes y se reciben los del servidor; cada
  sincronización queda en `sync_log` (enviados, recibidos, conflictos, resultado).

## Qué viaja en cada sentido

| Sentido | Tablas |
|---|---|
| Solo se descargan (las escribe el servidor o un administrador) | `institution`, `area`, `membership`, `academic_term`, `subject`, `unit`, `section`, `enrollment`, `unit_unlock`, `deck_endorsement`, `deck_assignment`, `assessment`, `question`, `assessment_exception`, `reinforcement_plan`, `plan_card`, `badge`, `user_badge`, `notification` |
| Se crean en el teléfono y se suben | `review_log`, `challenge`, `challenge_card`, `attempt`, `answer`, `card_state`, `streak`, `error_report`, `deck_subscription` |
| Se suben solo con conexión (no se crean sin ella) | `deck`, `card`, `card_option` (sin conexión queda un borrador en `pending_change` y el servidor asigna los identificadores al publicar; el `clientId` de una copia sin confirmar también se guarda ahí) |
| Nunca están en el teléfono | `email_code`, `audit_log`, `card_image` (los archivos se piden aparte, ver «Imágenes de las tarjetas») y el campo `app_user.password_hash` |

- **Varias instituciones:** se descargan todas las instituciones y membresías activas del usuario; el selector
  de institución activa funciona sin conexión.
- **Abrir sin conexión:** el teléfono guarda cifrado quién tiene la sesión abierta, así que la aplicación abre de inmediato en su
  primera pantalla y renueva la sesión después, sola, cuando el servidor responde. Un fallo pasajero del servidor o de la red no
  la cierra; que haya vencido, se haya revocado o la cuenta esté bloqueada, sí. Al cerrar sesión se borra.
- **Suspensión o retiro:** si en la descarga una institución viene `suspended` o una membresía `removed`, el
  teléfono deja esa institución en solo lectura (suspendida) o borra sus datos locales (retirada) y descarta
  los cambios pendientes de esa cuenta que le pertenezcan, avisando al usuario.
  Hay un aviso por institución, y cada uno se quita solo en la descarga que trae esa institución reactivada o la membresía
  activa otra vez. El de una suspensión sale de lo que guarda el teléfono (`institution.status`): mientras siga vigente vuelve
  a verse al abrir la aplicación, también sin conexión, pero ya sin contar los cambios descartados. El de un retiro se ve
  hasta cerrar la aplicación, porque el teléfono ya no guarda nada de esa institución.
  Un intento de evaluación cuyo inicio se descarta así también se borra: el servidor nunca lo conoció, y la persona
  puede empezar de nuevo si la evaluación sigue abierta. Si el servidor ya tiene el intento, las respuestas y el cierre
  guardados mientras llegaba la suspensión no se descartan: esperan en el teléfono y se envían cuando la institución se
  reactiva.
- **Intento agotado con la aplicación cerrada:** termina al abrirla, en cualquier pantalla, después de la descarga (que puede
  traer tiempo extra) o también sin conexión, y su cierre se envía de inmediato.
- **Respuestas o cierre rechazados:** si el servidor tiene el intento pero rechaza una respuesta o su cierre, no se reenvían y
  Evaluar lo dice con el motivo en ese intento.
- **Intento en curso:** solo se continúa y se termina en el teléfono donde empezó, que es el que tiene las respuestas.
  Los demás lo muestran en curso, pero no escriben nada de él.
- **Unirse o salir:** al entrar a una sección o institución y al salir de una sección se sincroniza de inmediato,
  para que los mazos aparezcan o desaparezcan sin reiniciar. Si esa sincronización falla, el cambio ya quedó hecho en
  el servidor y se reintenta como las demás.
- **Agregar o quitar un mazo y fecha personal:** son filas de `deck_subscription`. La descarga trae todas las del
  usuario, así que lo quitado en otro teléfono también se quita aquí. Si el servidor rechaza un cambio (el mazo dejó de
  ser visible), se descarta, queda lo que diga el servidor y se avisa a la persona.
- **Reportar un error:** el reporte se guarda en el teléfono y se envía con lo demás. Si el servidor lo rechaza (la tarjeta
  ya no está o dejó de ser visible), se descarta y se avisa a la persona con el motivo. El aviso cita la tarjeta solo si
  sigue en el teléfono después de la descarga: antes puede estar el texto que bajó otra cuenta.
- **Mazos propios** (sin materia ni institución, solo de su autor): llegan en las mismas tablas, con `deck.subject_id` nulo,
  solo si el teléfono los pide con `personalDecks=true`. Lo pide cuando su tabla `deck` los admite (versión 9 de la base local):
  con una tabla anterior, uno solo haría fallar toda la descarga. No dependen de ninguna institución, así que unirse a una,
  que la suspendan o que retiren a la persona no los toca, ni lo que falte por enviar de ellos.
- **Autor de un mazo:** cada `deck` llega con `author_name`, vacío si la persona oculta su nombre; las filas de
  `app_user` de otras personas no se descargan.
- **Notificaciones:** los avisos de membresía (`membership_update`, `join_request`) también fuerzan una
  sincronización al llegar como notificación push.

## Reintentos

- Se sincroniza al abrir la aplicación, al volver a ella y cuando una acción lo pide (salir de un repaso, responder).
- **Sin conexión** se reintenta a los 5 s, 15 s, 1 min y luego cada 5 minutos.
- **Si el servidor falla** (429 o 5xx) se usan las mismas esperas y, si aún quedan repasos, intentos u otros cambios por
  enviar, después 15 min, 30 min y cada hora hasta que se envíen. Si solo quedan borradores de mazos o nada, se deja de
  insistir hasta que se abra la aplicación o se pida otra sincronización.

## Imágenes de las tarjetas

- Una tarjeta de imagen llega en la descarga con `image_id` y `image_zones` (posición, tamaño y texto de cada zona). El archivo
  se pide aparte, con `GET /images/:imageId`, y se guarda en una carpeta de la cuenta dentro de los documentos de la aplicación.
- **No frenan la sincronización:** las que faltan se bajan cuando ya terminó, de dos en dos y con un minuto de espera para cada
  una. Si una falla, las demás esperan a la próxima sincronización; si solo es que la imagen ya no existe, se sigue con la otra.
  Una que tarda más de un minuto no se corta: se guarda cuando llega, y hasta los tres minutos volver a pedirla espera a la misma.
  Con las fotos que se suben pasa igual.
- **Si falta al repasar,** la tarjeta lo dice y ofrece «Reintentar» y «Dejarla para después», que pasa a la siguiente sin
  calificarla. El tiempo de respuesta cuenta desde que la imagen se ve.
- **Limpieza:** después de cada sincronización se borran las que ya no usa ninguna tarjeta activa del teléfono, menos la que está
  en pantalla. Al entrar otra cuenta se borran las de las demás, y nunca se buscan en la carpeta de otra.
- **Fotos sin publicar:** al elegirla o tomarla, la foto se reduce en el teléfono (hasta 1600 píxeles por lado y 1 MB) y se guarda
  en otra carpeta de la cuenta. El borrador solo lleva su nombre (`photo`), así que se conserva sin conexión y al cerrar la
  aplicación. Las de una cuenta esperan ahí aunque entre otra, porque sus borradores también esperan.
- **Al publicar o guardar** se suben primero las fotos, una por una, y después el mazo, que las nombra por su `imageId`. Ese
  `imageId` se anota en el borrador: si algo falla, la foto no se vuelve a subir. El servidor borra al día las que ninguna tarjeta
  usa; si ya no la tiene, se sube otra vez sola. Si rechaza una foto, o ya no está en el teléfono, el motivo queda en su tarjeta.
- Las fotos que ya no usa ningún borrador ni ningún cambio sin guardar se borran después de sincronizar, salvo mientras hay un
  formulario abierto.
- En la vista previa de un mazo sin descargar y en la lectura del profesor se bajan al mostrarlas, así que necesitan conexión.

## Borradores de mazos

- Un mazo nuevo se guarda completo en una fila de `pending_change` (tabla `deck`) con su autor, su institución (nula en un mazo
  propio, que se publica en `/me/decks` y sus fotos en `/me/images`) y el
  `clientId` con el que se publica. Cerrar la aplicación o la sesión no lo borra; solo lo ve y lo publica su autor,
  aunque otras cuentas usen el mismo teléfono.
- Cada sincronización envía los cambios, recibe los del servidor y después publica los borradores que la persona pidió
  publicar. Luego recibe otra vez, y el borrador se borra cuando su mazo ya está en el teléfono.
- **Sin conexión** el borrador espera. Si la respuesta del servidor se pierde, se vuelve a enviar con el mismo `clientId`,
  que no crea otro mazo, y no se puede corregir hasta saber si llegó.
- **Si el servidor lo rechaza** se conserva con el motivo y no se reintenta hasta que la persona lo corrija y lo publique.
- **Si el servidor falla** (429 o 5xx) el borrador sigue esperando y la sincronización se repite sola, con esperas cada vez
  más largas (5 s, 15 s, 1 min y 5 min). Si aun así falla, espera hasta que se abra la aplicación o se pida otra
  sincronización; sin conexión, en cambio, se sigue intentando cada 5 minutos.
- Un borrador abierto en el formulario no se publica hasta que se cierre o se pida publicar.
- **La aplicación pasa a segundo plano con el formulario abierto:** lo escrito, también la tarjeta a medias, se guarda en el
  teléfono, porque puede cerrarla. Un mazo nuevo queda como borrador en Mis mazos. Los cambios a un mazo publicado quedan en una
  fila de `pending_change` (tabla `deck`, registro `edit:<mazo>`) que nunca se envía: Editar mazo los recupera sobre lo que
  tenga el servidor. Al descartar lo escrito, también una tarjeta a medias, el teléfono queda como estaba
  antes de esa copia: un borrador en cola vuelve a la cola.
- Editar y eliminar un mazo ya publicado necesitan conexión.

## Cambios de la base del teléfono

`src/db/migrate.ts` lleva cada teléfono a la versión actual al abrir la aplicación, en una sola transacción: si se cierra a la
mitad, queda como estaba y se repite la próxima vez. La versión 9 rehace la tabla `deck`, porque SQLite no permite quitar un
`NOT NULL`. Para eso apaga antes las claves foráneas, que no se pueden cambiar dentro de una transacción: encendidas, borrar la
tabla se llevaría las suscripciones y asignaciones.

## Identificadores

`review_log`, `challenge` y `attempt` usan UUID generados en el teléfono (`expo-crypto`) para que dos
dispositivos no generen la misma clave. `answer` y `challenge_card` tienen clave compuesta formada por esos UUID
y el id de la pregunta o tarjeta, así que tampoco chocan. Las demás tablas usan enteros asignados por el
servidor; un `error_report` sin enviar lleva un número negativo hasta recibir el suyo. El servidor reconoce un reporte
repetido por su contenido y su fecha, que se escribe una sola vez en el teléfono.

## Reglas de conflicto (RNF-11)

1. `review_log` solo agrega filas: los repasos de varios dispositivos se combinan en orden cronológico y
   `card_state` se recalcula aplicando FSRS en ese orden.
2. Un `attempt` presentado sin conexión es válido si `started_at` es anterior a `assessment.closes_at`
   (o a `assessment_exception.new_closes_at`); se marca con `synced_at`.
3. Cambios simultáneos sobre una tarjeta (edición del autor): gana la versión con `updated_at` más reciente
   y `card.version` aumenta.
4. Nada de lo que ve el estudiante depende de estar conectado, salvo registrarse (verificar el correo), unirse a
   una sección o institución, publicar mazos y descargar mazos nuevos.
5. `streak`: la racha que vale es la del servidor, que la calcula con los repasos de todos los teléfonos. El día de cada
   repaso es el de la hora de Venezuela (UTC−4).
   - Se envía después de la descarga. Si el teléfono tiene una racha sin enviar, la une con la del servidor (si entre las
     dos no falta ningún día, los días se suman) y sube el resultado. Si no tiene nada sin enviar, copia la del servidor;
     así también recibe la congelación que el servidor devuelve cuando otro teléfono repasó el día congelado.
   - Si dos teléfonos gastan la misma congelación en días distintos, vale la del día más reciente. La racha del otro se
     corta en el día que ya no está congelado.
   - Una racha con fecha futura, por un reloj adelantado, se descarta al sincronizar.
   - El teléfono cuenta los días con su propia zona horaria. Al este de Venezuela, de madrugada (en Madrid, entre las 00:00
     y las 05:00), «mañana» en el teléfono es pasado mañana en Venezuela. Por eso el servidor puede devolver lo gastado en
     «Congelar mañana», y ese día queda sin congelar.

## Evaluación diagnóstica

- **Orden de envío:** inicio del intento, una respuesta por pregunta respondida y cierre, también cuando la persona sale antes.
- **Quién calcula:** el teléfono aplica los aciertos al terminar, sin conexión, con las reglas de `docs/05_logica_fsrs.md`. No
  envía ese `card_state` ni ningún `review_log`: el servidor llega a lo mismo al recibir el cierre. Los repasos que vengan
  después se envían como siempre y no producen conflictos.
- **Aplicación cerrada a la mitad:** el intento termina al volver a abrirla, con lo que se había respondido.
- **Muestra nueva:** si el autor cambia el mazo, la descarga trae otra diagnóstica. El teléfono conserva la que ya tiene un intento,
  y por eso no ofrece la nueva. Una muestra que alguien empezó puede llegar en cualquier estado, también `draft`.
- **Intento rechazado** (ya se presentó en otro teléfono o cambió quién puede ver el mazo): no se muestra un error. Las tarjetas
  quedan como diga el servidor, el intento se guarda sin respuestas solo para no volver a ofrecerla en ese teléfono, y
  el mazo se estudia como siempre.
- **Saltarla** se recuerda solo en ese teléfono, por cuenta.

## Reto de dominio

- **Orden de envío:** el reto, luego cada repaso con su `challenge_card` y al final `finished_at`, del que depende la insignia.
- Los retos no se descargan: cada teléfono sabe cuándo propuso el suyo, y uno a medias solo se sigue donde empezó. La lista de
  sus tarjetas y el tiempo usado en la pregunta pausada se guardan solo en ese teléfono, por cuenta.
- Lo respondido se envía aunque el reto quede a medias.

## Evaluaciones

- **Orden de envío:** inicio del intento, una respuesta por pregunta y cierre. Los repasos del plan van después y el
  segundo intento al final, así que todo puede llegar en una sola sincronización.
- **Quién calcula:** el servidor califica al recibir el cierre, actualiza las tarjetas y crea el plan. Mientras tanto el
  teléfono muestra el resultado y el plan que calcula con las mismas reglas (`docs/05_logica_fsrs.md`), sin guardarlos.
  Al sincronizar vale lo del servidor.
- **Avance del plan:** es la suma de lo que dice el servidor (`plan_card.is_completed`) y los repasos del plan hechos en
  este teléfono, enviados o no, salvo los que el servidor rechazó y los que se descartaron por una suspensión.
- **Segundo intento sin conexión:** el teléfono lo habilita con las mismas condiciones y el servidor las comprueba al
  recibirlo. Si una pregunta fallada muestra una tarjeta inactiva y el intento no se ha calificado, el teléfono no sabe
  qué tarjeta se repasa en su lugar: esa tarjeta llega al plan al sincronizar y el segundo intento espera hasta entonces.
- **Otro teléfono:** un intento solo se continúa y se termina en el teléfono donde empezó. Los demás no escriben nada de
  él. Sus respuestas no se descargan, pero sí su resultado y su plan, que se puede completar en cualquier teléfono.
  Al salir de una sección con un intento en curso en otro teléfono, la aplicación sincroniza, lo avisa y pide confirmar.
  Solo puede saberlo si ese teléfono ya envió el inicio del intento.
- **Intento anulado:** la descarga trae en `voided_attempt` los intentos de la persona que anuló su profesor
  (`attempt_id`, `assessment_id`, `attempt_number`). No es una tabla del teléfono: la aplicación la lee antes que las demás y,
  si el intento está en el teléfono, lo borra con sus respuestas, su plan y lo que faltaba por enviar de él. También borra el
  segundo que ese teléfono empezó después, que no viene en la lista porque el servidor solo lo rechaza; si lo aceptó (empezó
  después de terminar el intento nuevo), viene en la misma descarga y se queda. Los repasos no se
  tocan, tampoco los del plan: el servidor los acepta como los demás. Va primero porque en la misma descarga puede llegar el intento nuevo, que ocupa su
  lugar. El servidor lo repite en cada descarga, pero la persona recibe el aviso una sola vez: cuando el intento se borra.
  Si lo tenía abierto en pantalla, ya no puede responder: se le explica y vuelve a Evaluar.
- **Respuestas de un intento anulado:** el servidor rechaza todo lo que llegue después de ese intento. Lo que ese teléfono
  tenía sin enviar se pierde.
- **Excepciones:** se descargan con la evaluación. Un intento es válido si empezó antes del cierre que vale para esa
  persona, aunque se envíe después (regla 2).
- **Institución suspendida:** los resultados se consultan, pero no se empieza ni se repasa nada.
