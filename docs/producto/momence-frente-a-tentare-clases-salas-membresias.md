# Momence frente a Tentare: clases, salas, recurrencias, clases fijas y membresías

20-dic-2026. Comparativa de producto: Momence revisado en una cuenta propia, desde dentro del panel, y en su centro
de ayuda. **No se guardó nada en Momence**: se abrieron formularios y se
leyeron, sin pulsar «Crear» ni «Guardar».

Leyenda: **[V]** verificado en pantalla o en el código; **[A]** según la ayuda oficial de Momence; **[I]** inferido.

## 1. Momence

### 1.1 Arquitectura funcional

Tres niveles para una misma clase, y cada ajuste vive en uno distinto:

| Entidad | Qué guarda | Dónde se edita |
| --- | --- | --- |
| Plantilla de clase (`session-templates`) | Etiqueta interna, tipo (Clase/Taller/Privada), nombre, descripción, color, banner, ubicación presencial/en línea, etiquetas, pago (pagado/gratis, precio fijo o «elige el cliente», impuestos, plan de pagos), membresías aplicables, niveles de entrada, restricciones (etiquetas, solo con membresía, edad), SMS, bienvenida, preguntas, adjunto, política de cancelación, precio en créditos, corte de ventas, «reservar toda la serie», borrador **[V]** | Clases → Plantillas |
| Serie recurrente (`session-recurring-series`) | Plantilla, máximo de participantes, duración, lista de espera, foto, selección de plazas + habitación, inicio, hora, fin (vacío = indefinido), recurrencia «cada X días» o «días del mes», clases visibles en el panel (20) y para clientes (5), intervalos extra **[V]** | Horario → ⋯ → Editar clase recurrente |
| Clase (`sessions`) | Lo de la plantilla copiado + fecha/hora, duración, plazas, precio por suelta **[V]** | Horario → ⋯ → Editar esta clase |

- Crear: primero «Una sola vez / Recurrente» y el tipo (Clase, Privada, Taller, Curso, Retiro, Semestre); luego
  «crear desde cero» o «usar plantilla». **Una recurrente exige plantilla** («Las clases recurrentes deben basarse
  en una plantilla») **[V]**. La suelta es un asistente de 3 pasos (básico, pagos, adicional) **[V]**.
- La instructora **no está en ningún formulario de clase**: se cambia con «Cambiar instructor» del menú ⋯ **[V]**
  (la ayuda dice que se asigna al crear **[A]**; en esta cuenta no aparece el campo **[V]**, posiblemente por ser
  cuenta «anfitrión» **[I]**).
- Menú ⋯ de una clase: editar esta / editar recurrente / editar plantilla / publicar / etiquetas / cambiar
  instructor / cambiar ubicación / duplicar / enlace / cancelar esta / cancelar o eliminar recurrente / eliminar **[V]**.

### 1.2 Reglas de negocio y valores por defecto

- Solapes: «Evita crear una clase en una ubicación ocupada» y «…con un instructor ocupado» son ajustes,
  **apagados por defecto** **[V]**. Momence deja programar dos clases en la misma sala a la vez.
- La edición de una clase de una serie avisa: «solo editas esta clase; para todas, edita la plantilla o la serie» **[V]**.
  Algunos ajustes no existen en todos los niveles: el corte de ventas no se puede poner en la serie; el precio en
  créditos no se cambia desde la serie; el mensaje de bienvenida de una clase suelta no llega a la serie **[A]**.
- Corte de ventas en minutos, negativo = periodo de gracia **[A]**.
- Recurrencia cada X días (7 por defecto) o días fijos del mes; no hay selector de días de la semana: martes y
  jueves son dos intervalos **[V]**. Generación por ventana móvil (20 clases en el panel, 5 para clientes) **[V]**.

### 1.3 Salas

- Una sala («room/space») es una ubicación hija de una ubicación física, con nombre, descripción y ubicación padre **[A]**.
- En la clase solo aparece al activar «Selección de plazas» (elegir habitación con su plano) **[V]**.
- Las salas no son límite de aforo: el aforo es «Máximo de participantes» de la clase/serie, vacío = infinito **[V]**.

### 1.4 Clases fijas («recurring bookings»)

- La clienta puede «reservarse en toda la serie» si la plantilla lo permite (ajuste en «Más configuraciones») **[V][A]**.
- Una suscripción puede inscribir automáticamente en series («Auto-Enrolled series») y en clases sueltas al
  comprarla **[V]**. No hay entidad «plaza fija» con pausa, vigencia ni aprobación **[I]**.

### 1.5 Membresías

- Tres tipos: suscripción, paquete (créditos) y suscripción bajo demanda **[V]**.
- Suscripción: precio fijo o elegido, impuestos, matrícula, plan de pagos (incompatible con renovación
  automática), duración por intervalo específico (p. ej. julio) o absoluto (N días/meses/años), activar al primer
  uso, una sola vez, solo como primera membresía, oferta introductoria, **límite de uso** (clases y citas por X
  días, combinado o separado, reinicio propio), pases de invitado, renovación automática (si no paga, anula
  reservas futuras), contrato con firma, plantillas de clase incluidas, servicios de cita, membresías vinculadas,
  series de inscripción automática, elegibilidad, reglas de precio, política de cancelación, etiquetas,
  preguntas **[V]**.
- Paquete: igual, más número de créditos, créditos para invitados y recarga automática al agotarse **[V]**.

### 1.6 Híbrido y en línea

- Ubicación «Presencial» o «En línea» por plantilla/clase. En línea: Zoom automático (con integración) o enlace y
  contraseña propios **[V]**.
- **Híbrido = dos clases** (una presencial y otra en línea) con la misma instructora y hora; el ajuste «Agrupar
  automáticamente las clases híbridas» (encendido por defecto) las muestra como una **[V]**. Aforo y precio de cada
  modalidad van por separado **[I]**.

### 1.7 Qué copiar y qué no

Copiar: plantillas como fuente única de ajustes; vista previa de fechas antes de crear; corte de ventas con gracia
negativa; límite de uso con ventana propia; inscripción automática en series desde una membresía; híbrido como
dos aforos enlazados.

No copiar: tres pantallas de edición con ajustes repartidos de forma incoherente; solapes permitidos por defecto;
recurrencia «cada X días» sin días de la semana; instructora fuera del formulario; cifras abstractas («clases a
mostrar por adelantado») en vez de fechas; formularios de 30 opciones con la mayoría abiertas.

## 2. Tentare (antes de este cambio)

| Área | Hallazgo | Evidencia |
| --- | --- | --- |
| Clases | Dos formularios para crear series con reglas distintas: «Se repite» de Nueva clase (salta choques y cierres, días en hora del estudio) y la ventana «Clase semanal» (`ModalClasesRecurrentes`, ≈330 líneas en la página): no saltaba cierres, contaba días con `Date` del navegador, exigía instructora y mandaba el lote aunque una fecha chocara, que la BD rechazaba entero | `app/(dashboard)/calendario/page.tsx` (antes 317-640) |
| Clases | «Editar clase» era JSX suelto en la página (≈200 líneas) con otra lógica: mover la hora de inicio recalculaba el fin con la duración del tipo (una clase de 50 min de un tipo de 60 pasaba a 60) | `page.tsx` (antes 4195-4400, `finSegunDuracion`) |
| Clases | Editar permitía guardar 0 plazas (campo vacío = 0; la BD admite `aforo_maximo >= 0`) | `page.tsx` `editarSesion`, migración 0035 |
| Salas | La ficha decía «Es el tope de reservas de cualquier clase en esta sala», falso: la clase copia el aforo al crearse y `reservar_plaza`/`aforo_efectivo` nunca miran `salas.capacidad` | `components/configuracion/tab-salas.tsx`, `lib/aforo-logic.ts` |
| Salas | Sin indicación de cuánto depende de cada sala; columna con el hexadecimal del color | `tab-salas.tsx` |
| Datos | Sin CHECK de `fin > inicio`, `salas.capacidad >= 1` ni `aforo_maximo >= 1`; `sesiones_sala_sin_solape` solo desde 2026-07-23 | `0000_base.sql`, `0074_…` |
| Series | No hay regla guardada (días/hora): la serie es N sesiones con `serie_id`; se reconstruye leyéndolas | `20260915094528_series_renovacion.sql` |
| Híbrido | Solo `tipos_clase.es_online` (Zoom). Ni modalidad por clase, ni aforo en línea aparte, ni enlace propio | `20260820193428` |
| Membresías | `productos/page.tsx` (≈2.200 líneas) y `paquetes-nuevo.tsx` conviven; «plan/tarifa/cuota/paquete» para lo mismo; dos mecanismos de congelación (`congelaciones`, `pausas_membresia`) | `app/(dashboard)/productos/page.tsx`, `components/productos/` |
| Vocabulario | «Clase fija» ya es un solo concepto (decisión del 4-oct); en código sigue `plaza_fija` a propósito | `docs/agent-knowledge/sections/39-…` |

## 3. Qué se ha cambiado (esta rama)

1. **Un solo formulario para crear clases** (`components/calendario/formulario-nueva-clase.tsx`). «Clase» y
   «Clase semanal» (y «Duplicar serie», Horario y `?recurrentes=1`) abren el mismo cajón; la semanal arranca
   repitiéndose y sin interruptor. Se retira `ModalClasesRecurrentes` y sus defectos.
2. **Secciones con una pregunta cada una** (Qué clase · Cuándo · Dónde y con quién · Plazas · Notas), como las
   tarjetas de Polaris, con etiquetas en frase normal y campos a 16 px con el dedo.
3. **Plazos rápidos** (4 semanas, 3 meses, 6 meses, 1 año) sobre la fecha final editable, y **vista previa de
   las fechas** con las que se saltan tachadas (`vistaPreviaFechas`, `hastaConPlazo`, `plazoDe`).
4. **Editar clase** sale de la página a `components/calendario/formulario-editar-clase.tsx`, con las mismas
   piezas: mover el inicio conserva la duración de esa clase (`finAlMoverInicio`), 0 plazas se bloquea (antes se
   guardaba), y una clase de serie lo dice arriba antes de elegir «solo esta» o «esta y las siguientes».
5. **Sala habitual** del tipo como sala propuesta (si está libre) en cualquier clase nueva.
6. **Salas**: el texto de capacidad dice lo que pasa de verdad (propone plazas; no es un tope que se aplique);
   la lista enseña las clases programadas por sala y la ficha, cuántas dependen de ella.
7. **Hora de fin por defecto**: sin tipo elegido, la de por defecto ya no cuenta como «escrita a mano»
   (`finEscritoAMano`), así que elegir tipo o mover el inicio la recalcula; sin duración de tipo, mover el inicio
   conserva la última duración válida, también tras borrar la hora.

## 4. Verificación (20-dic-2026, en local)

- Unitarios `lib/calendario/nueva-clase.test.ts`: 37/37. Un primer `npm test` completo dio 7 fallos en
  `lib/billing/aviso-margen-gratis.test.ts` y `lib/nativo/puente.test.ts` (ficheros que esta rama no toca) por un
  `node_modules` local desfasado (Sentry 10 frente al 11 declarado); tras `npm ci` pasan 23/23, y el CI de `main`
  en la base de esta rama (`3242272c1`) dio 13 836 tests y 0 fallos.
- `next build` (con su comprobación de tipos) correcto con `NODE_OPTIONS=--max-old-space-size=8192`; con el heap
  por defecto se queda sin memoria en el paso de tipos.
- Playwright contra el build: specs de calendario, salas, aforo, series, clases fijas, duplicar, instructora y
  enlaces de Configuración: 290 pasan, 3 omitidos por la propia spec, 0 fallos. `npm run lint` completo: limpio.
- Capturas de escritorio (1280) y móvil (390): cajón de clase, clase semanal, salas y ficha de sala.
- No verificado: datos reales ni base de datos real (todo con Supabase simulado); app nativa.

## 5. Pendiente (no hecho aquí, con motivo)

- **Restricciones en BD** (`fin > inicio`, `capacidad >= 1`, `aforo_maximo >= 1`): necesitan migración y revisar
  antes los datos de producción; sin autorización no se aplica nada en producción.
- **Híbrido por clase** (modalidad, aforo en línea, enlace propio): cambio de esquema y de reservas; decisión de
  producto.
- **Regla de serie guardada** (días, hora, plazo) en `series`: hoy se reconstruye; conviene antes de permitir
  «editar la serie entera» como entidad.
- **Membresías** (actualizado el 20-dic-2026, rama del módulo Membresías): la sección vuelve a llamarse
  «Membresías» (ruta `/productos`; `/membresias` redirige) con dos vistas, **Catálogo** y **Contratadas**. Los
  flujos de asignar, cambiar, pausar, reactivar y dar de baja viven en un solo hook
  (`components/membresias/gestion-membresia.tsx`) que usan la ficha y Contratadas, y la regla de qué sustituye un
  alta, en `lib/billing/alta-bajas.ts`, la misma de #3198 (un bono o una clase suelta conviven con la cuota). Sigue pendiente: las
  dos presentaciones del catálogo según el interruptor `panelNuevo` (`productos/page.tsx` y `paquetes-nuevo.tsx`),
  los dos mecanismos de congelación (`congelaciones`, `pausas_membresia`) y las ideas de Momence (límite de uso con
  ventana propia, inscripción automática en series al comprar).
- Otros caminos que crean clases con su propia validación (app de gestión móvil, portal de instructora, alta,
  importación CSV): deberían pasar por el mismo validador.
