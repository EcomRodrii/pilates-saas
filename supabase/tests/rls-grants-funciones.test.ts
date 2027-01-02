// CI-1, Fase 1: el gotcha de grants, documentado ya CUATRO veces en
// `.claude/tentare-os.md` — cambiar la firma de una RPC endurecida
// (`CREATE OR REPLACE FUNCTION` con parámetros nuevos) crea un objeto
// DISTINTO en Postgres, y el nuevo objeto nace con `EXECUTE ON FUNCTION ...
// TO PUBLIC` por defecto. `anon` hereda de `PUBLIC`, así que una RPC que se
// creía cerrada vuelve a estar abierta hasta que alguien lo nota — y "alguien
// lo nota" ha sido, hasta ahora, siempre una auditoría manual con
// `has_function_privilege` (#769, #567, P2-14…).
//
// Este fichero deja esa comprobación corriendo en cada PR contra las RPCs de
// dinero/reservas endurecidas explícitamente en el repo, usando conexión
// directa a Postgres (`sqlLocal()`) porque `has_function_privilege` no es
// algo que PostgREST pueda responder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();

interface Caso {
  /** Firma exacta tal y como quedó en la última migración que la tocó — `regprocedure` la resuelve sola. */
  firma: string;
  anon: boolean;
  authenticated: boolean;
  serviceRole: boolean;
}

// Un `false` aquí no significa "nunca debería poder" en términos de negocio —
// significa "está así hoy, deliberadamente, y un cambio de firma no debería
// tocarlo sin querer". Si el día de mañana una RPC pasa a admitir un rol
// nuevo A PROPÓSITO, este test se actualiza en el MISMO PR que lo decide.
const CASOS: Caso[] = [
  // reservar_plaza: sin llamador de cliente (los tres del repo son
  // service-role, `lib/db/supabase-data-admin.ts`) — RES-6, reendurecido tras
  // reabrirse dos veces por cambios de firma (auditoría 19-sep).
  { firma: 'reservar_plaza(text, text, text, text, boolean, boolean, text, boolean, boolean, text, text)', anon: false, authenticated: false, serviceRole: true },
  // Revocado a `authenticated` en 20260902211300 (auditoría 21ª pasada, P-1):
  // el panel llamaba a esta RPC directo desde el navegador, saltándose
  // `ejecutarCancelacionReserva` (que sí dispara las notificaciones). Ya no
  // queda ningún llamador fuera de `admin.rpc(...)` — solo service_role.
  // Mover hora/sala de una clase puntual desde Manager (migr 20261222130000): toma el cerrojo de la clase como reservar_plaza; solo servidor.
  // Importador de reservas: cada lote revalida el aforo bajo el cerrojo de la clase (migr 20261222131000); solo servidor.
  // Firma con fecha de `ampliar_caducidades` (migr 20270102193000): solo la usa la prórroga de un cierre; solo servidor.
  { firma: 'ampliar_caducidades(text, text[], integer, date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'importar_reservas_lote(text, jsonb, jsonb)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'mover_clase_gestion(text, text, timestamp with time zone, timestamp with time zone, text, boolean)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cancelar_reserva_plaza(text, text, text, boolean)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'mis_estudios()', anon: false, authenticated: true, serviceRole: true },
  // Créditos y stock del catálogo: solo servidor (migr 20261019122718). Ninguna pantalla las llama; las
  // RPC de canje las usan por dentro como su dueño. Mostrador podía restar saldo sin apunte y subir stock.
  { firma: 'ajustar_creditos(text, text, integer, integer, integer)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ajustar_stock(text, text, integer)', anon: false, authenticated: false, serviceRole: true },
  // Las RPC de canje que llama el panel van abiertas a authenticated, con su guardia de rol dentro. La cancelación
  // de dos argumentos ya no la llama nadie con sesión (usa la de motivo).
  { firma: 'canjear_recompensa(text, text, text, text)', anon: false, authenticated: true, serviceRole: true },
  { firma: 'cancelar_canje(text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'entregar_canje(text, text, text)', anon: false, authenticated: true, serviceRole: true },
  // Qué conexiones están encendidas, solo el tipo (migr 20261007144207): la llama
  // el panel con la sesión del equipo, porque `integraciones` solo la lee la propietaria.
  { firma: 'integraciones_activas()', anon: false, authenticated: true, serviceRole: true },
  // Etiquetas de alumnas (migr 20261110105611): renombrar y eliminar tocan a todas las alumnas del estudio; las llama el
  // panel con la sesión del equipo (guardia `puede_gestionar_clientas()` dentro). `anon`, nunca.
  { firma: 'etiqueta_renombrar(text, text)', anon: false, authenticated: true, serviceRole: true },
  { firma: 'etiqueta_eliminar(text)', anon: false, authenticated: true, serviceRole: true },
  // Plazas apartadas para ClassPass (migr 20261007164222): la regla y lo que la lee, solo el servidor
  // (las funciones del motor la llaman como su dueño). «Liberar 1» la llama la ruta del mostrador, que
  // comprueba el rol y deja el rastro: el navegador nunca.
  { firma: 'plataformas_que_apartan()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'apartados_de_sesion(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'plazas_apartadas(text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'plazas_apartadas_de(text, text[], text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'sesiones_con_plazas_liberadas(interval)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'liberar_plaza_apartada(text, text, text)', anon: false, authenticated: false, serviceRole: true },
  // Función de TRIGGER (un tipo de clase archivado no programa clases nuevas,
  // migr 20260930215125): solo la dispara `sesiones`, nadie la llama. El
  // permiso se comprueba al crear el trigger, no al dispararse.
  { firma: 'sesiones_no_programa_tipo_archivado()', anon: false, authenticated: false, serviceRole: true },
  // Función de TRIGGER (la hora del cobro, el envío al banco y el día de cargo,
  // migr recibos_marcas_de_tiempo, 2-oct-2026): solo la dispara `recibos`.
  { firma: 'recibos_marcas_de_tiempo()', anon: false, authenticated: false, serviceRole: true },
  // Función de TRIGGER (una reserva y su clase, del mismo estudio, migr 20261013152427): solo la dispara `reservas`.
  { firma: 'reservas_sesion_del_mismo_estudio()', anon: false, authenticated: false, serviceRole: true },
  // Función de TRIGGER (una reserva activa no entra en una clase futura cancelada, migr 20261222150000): solo la dispara `reservas`.
  { firma: 'reservas_no_entra_en_clase_cancelada()', anon: false, authenticated: false, serviceRole: true },
  // 20260930215106 la redefine (tope configurable) con la misma firma: la llama
  // el panel (ficha, importación) con su sesión y el servidor con service_role.
  { firma: 'crear_recuperacion(text, text, text, text, text, date)', anon: false, authenticated: true, serviceRole: true },
  // Motor de derechos (migr 20261002133851 y 20261002134040). Las tres mueven saldo de sesiones y solo las
  // llama el servidor (la devolución por reserva perdió `authenticated` en 20261222220000).
  { firma: 'consumir_bono_interno(text, text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'liberar_derecho(text, text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'devolver_sesion_bono_por_reserva(text, text)', anon: false, authenticated: false, serviceRole: true },
  // Reglas de elegibilidad (migr 20261002134242): solo las llama el servidor, y el cambio de cuerpo no toca sus permisos.
  { firma: 'calcular_excede_limite_semanal(text, text, text, timestamp with time zone)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'elegir_bono_consumible(text, text, text, date, date)', anon: false, authenticated: false, serviceRole: true },
  // Cierre de integridad (migr 20261002144018): la devolución a ciegas ya no es del navegador, y la cancelación atómica de
  // las reservas de una clase solo la llama el servidor.
  { firma: 'devolver_sesion_bono(text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cancelar_reservas_de_sesion(text, text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'corregir_asistencias_de_sesion_cancelada(text, text, boolean)', anon: false, authenticated: false, serviceRole: true },
  // Elegibilidad de una reserva en un solo sitio, solo lectura (migr 20261002145300): como `reservar_plaza`, solo el servidor.
  { firma: 'evaluar_reserva(text, text, text, jsonb)', anon: false, authenticated: false, serviceRole: true },
  // Guardas de pg_cron (migr 20261020110000): deciden si el job llama a Vercel; las llama el cron como su dueño y el test.
  { firma: 'cron_hay_recordatorios_de_clase(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cron_hay_checkin_automatico(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cron_hay_sustituciones_vencidas(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cron_hay_zoom_sync(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'cron_hay_trabajo_lista_espera(text)', anon: false, authenticated: false, serviceRole: true },
  // Plaza fija suelta con tope de plazas (migr 20261002230422): la llama solo el servidor al aprobar sola una petición de la alumna.
  { firma: 'dar_plaza_fija_con_cupo(text, jsonb, integer)', anon: false, authenticated: false, serviceRole: true },
  // Anular una recuperación (migr 20261002144936): la llama el panel con su sesión (la propia función comprueba estudio y rol).
  { firma: 'anular_recuperacion(text, text)', anon: false, authenticated: true, serviceRole: true },
  // Moderación de la app (migr 20261006014051): el trigger de hilo cerrado o bloqueado y las dos
  // funciones que deciden y aplican una denuncia. Solo el servidor (la ruta comprueba el rol).
  { firma: 'mensajes_conversacion_abierta()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ocultar_comentario_comunidad(text, text, boolean, uuid, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'resolver_denuncia(text, text, text, text, uuid)', anon: false, authenticated: false, serviceRole: true },
  // La usan las políticas del panel (authenticated), nunca anon (migr 20261006013928: ya solo cuenta filas STAFF).
  { firma: 'es_participante_conversacion(text)', anon: false, authenticated: true, serviceRole: true },
  // El libro de consumos del asistente (migr 20261005213749): solo el servidor reserva, cierra y lee
  // el saldo. Con EXECUTE en `authenticated`, una sesión cualquiera se daría consultas.
  { firma: 'ia_cuota_mensual(text, boolean)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ia_saldo_consultas(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ia_reservar_consulta(text, uuid, text, uuid, text, numeric)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ia_cerrar_consulta(uuid, text, text, integer, integer, integer, integer, numeric, integer, integer, text, text[])', anon: false, authenticated: false, serviceRole: true },
  // El pago de una clase (migr 20261006052737, P06): solo el servidor cambia su estado (webhook, conciliador y la API
  // del panel con permiso de dinero). Con EXECUTE en `authenticated`, una sesión cualquiera daría un pago por reservado.
  { firma: 'registrar_resultado_pago_clase(text, text, text, text, text, text, timestamp with time zone, boolean)', anon: false, authenticated: false, serviceRole: true },
  // Las que ordenan la cola (PR-13, quien pagó y se quedó sin plaza va la primera): ninguna la ejecuta el cliente.
  { firma: 'renumerar_lista_espera(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'promocionar_siguiente_espera(text, text, integer)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'promocionar_espera_automatica(text, text, integer)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'expirar_oferta_lista_espera(text, text)', anon: false, authenticated: false, serviceRole: true },
  // PR-14: devolver el dinero de una clase COMPENSADA le quita el bono. Desde el cliente, cualquiera podría
  // vaciar el bono de otra (o sacarla de la cola) con solo conocer el id del pago.
  { firma: 'revertir_compra_de_clase(text, text)', anon: false, authenticated: false, serviceRole: true },
  // Cadena que deja de pagar (migr 20261015141653): el trigger que recalcula el contrato de las sedes
  // hermanas. Función de trigger: nadie la llama, y el permiso se comprueba al crear el trigger.
  { firma: 'recalcular_contrato_sedes_hermanas()', anon: false, authenticated: false, serviceRole: true },
  // `studios.creado_en` lo pone el servidor (migr 20261016115000): función de trigger, nadie la llama.
  { firma: 'studios_creado_en_solo_servidor()', anon: false, authenticated: false, serviceRole: true },
  // La situación de un estudio (bajas en seco, migr 20261016123000): la leen /interno y el cron, y las
  // marcas de uso las escribe el servidor. Ninguna la llama el navegador.
  { firma: 'marcar_uso_panel(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'marcar_uso_app(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'senales_actividad_real(text, date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'ultima_actividad_real(text, date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'paga_plan(text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'fase_plan_gratis(integer, integer, date, date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'situacion_derivada(text, text, boolean, text, text, boolean, boolean, boolean, boolean, text, integer)', anon: false, authenticated: false, serviceRole: true },
  // La bandeja única de la home, todos sus recuentos en una llamada (migr 20261020100000): solo la ruta del servidor.
  { firma: 'estado_estudio_conteos(text, uuid, timestamptz, text[], text[], text[], integer)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'situacion_estudio(text, date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'situacion_estudios(date)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'registrar_situacion_diaria(date)', anon: false, authenticated: false, serviceRole: true },
  // El embudo del alta (migr 20261021020248): la lectura cruza auth.users, solo /interno por el servidor; el
  // trigger de auth.users que apunta el alta (con version y llegada) no lo llama nadie.
  { firma: 'embudo_activacion_detalle(date, boolean)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'altas_estudio_registrar_cuenta()', anon: false, authenticated: false, serviceRole: true },
  // La única SECURITY DEFINER del grupo: lee `auth.sessions` para el punto de partida de la marca del panel.
  { firma: 'sesiones_iniciales_del_equipo()', anon: false, authenticated: false, serviceRole: true },
  // La primera clase del alta nueva, todo o nada (migr 20261021134000): escribe tipo, sala, ficha, serie,
  // clases y tarifa de un estudio que le dice quien llama. Solo /api/alta/primera-clase, que lo saca de la sesión.
  { firma: 'alta_primera_clase(text, jsonb)', anon: false, authenticated: false, serviceRole: true },
  // La guarda del job `altas-sin-terminar` (migr 20261021160000): altas a medias y estudios del alta nueva sin
  // clase reservable. Lee `altas_estudio` y `embudo_alta`, que el navegador no lee: solo el cron y el servidor.
  { firma: 'cron_hay_trabajo_altas(text)', anon: false, authenticated: false, serviceRole: true },
  // Sin llamador con sesión (migr 20261222220000): solo servidor, triggers u otras funciones definer.
  { firma: 'devolver_sesion_bono_legado_por_reserva(text, text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'reservar_matricula(text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'abrir_conversacion(text, text, text, text, text, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'propagar_foto_perfil_a_mis_sedes(text, boolean, text, boolean, text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'instructora_atiende_socia(text)', anon: false, authenticated: false, serviceRole: true },
  { firma: 'puede_ver_datos_privados_socia()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'heredar_plan_de_cadena()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'red_experiencias_proteger_verificacion()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'red_perfiles_identidad_proteger_verificacion()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'red_perfiles_proteger_verificacion()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'red_referencias_proteger_estado()', anon: false, authenticated: false, serviceRole: true },
  { firma: 'red_verificaciones_proteger_estado()', anon: false, authenticated: false, serviceRole: true },
  // Ayudantes de políticas RLS `to authenticated`: sin sesión no se ejecutan (misma migración).
  { firma: 'puede_configurar_negocio()', anon: false, authenticated: true, serviceRole: true },
  { firma: 'puede_gestionar_clientas()', anon: false, authenticated: true, serviceRole: true },
  { firma: 'puede_gestionar_equipo()', anon: false, authenticated: true, serviceRole: true },
  { firma: 'puede_gestionar_ficha_instructor(text)', anon: false, authenticated: true, serviceRole: true },
  { firma: 'puede_mover_dinero()', anon: false, authenticated: true, serviceRole: true },
  { firma: 'puede_ver_finanzas()', anon: false, authenticated: true, serviceRole: true },
];

for (const caso of CASOS) {
  test(`grants de ${caso.firma}`, async () => {
    const [fila] = await sql<{ existe: boolean }[]>`
      select to_regprocedure(${caso.firma}) is not null as existe
    `;
    assert.ok(
      fila?.existe,
      `${caso.firma} no existe en este esquema — ¿cambió de firma? Actualiza este test junto con la migración que la tocó.`,
    );

    for (const [rol, esperado] of [
      ['anon', caso.anon], ['authenticated', caso.authenticated], ['service_role', caso.serviceRole],
    ] as const) {
      const [{ tiene }] = await sql<{ tiene: boolean }[]>`
        select has_function_privilege(${rol}, ${caso.firma}::regprocedure, 'EXECUTE') as tiene
      `;
      assert.equal(
        tiene, esperado,
        `${caso.firma}: se esperaba EXECUTE=${esperado} para ${rol}, es ${tiene}. `
        + 'Si tocaste la firma de esta función, revisa REVOKE FROM PUBLIC + GRANT explícito '
        + '(gotcha de grants, .claude/tentare-os.md).',
      );
    }
  });
}

// ── Fase 2: el catálogo entero, no solo las RPCs de arriba ───────────────────
//
// La lista de CASOS cubre tres funciones, y el gotcha se ha pisado con las que
// no estaban en ninguna lista: una RPC nueva, o con la firma cambiada, nace con
// EXECUTE para PUBLIC (y por él para `anon`). Estos dos tests no miran funciones
// concretas sino TODAS las SECURITY DEFINER de `public`, que son las que se
// ejecutan con privilegios de su dueño y se saltan la RLS.

/** SECURITY DEFINER de `public` ejecutables por `anon`, con la firma legible. */
async function anonEjecutables(soloConEstudioOSocia: boolean): Promise<string[]> {
  const filas = await sql<{ firma: string; toma_estudio_o_socia: boolean }[]>`
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as firma,
           (pg_get_function_identity_arguments(p.oid) like '%p_studio_id %'
            or pg_get_function_identity_arguments(p.oid) like '%p_socio_id %') as toma_estudio_o_socia
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prokind = 'f'
      and has_function_privilege('anon', p.oid, 'EXECUTE')
    order by 1
  `;
  return filas.filter(f => !soloConEstudioOSocia || f.toma_estudio_o_socia).map(f => f.firma);
}

test('ninguna función SECURITY DEFINER que recibe p_studio_id o p_socio_id es ejecutable por anon', async () => {
  // El principio, sin lista: quien no ha iniciado sesión no puede pedirle a una
  // función privilegiada que actúe sobre un estudio o una socia. Hoy no hay
  // ninguna; si aparece una, la puerta está abierta a cualquiera con la clave pública.
  assert.deepEqual(
    await anonEjecutables(true), [],
    'una función SECURITY DEFINER que recibe estudio o socia es ejecutable por anon. '
    + 'Si es nueva o cambió de firma: REVOKE ... FROM PUBLIC + GRANT explícito a los roles que la necesitan '
    + '(gotcha de grants, .claude/tentare-os.md), y comprueba con has_function_privilege.',
  );
});

// Las únicas SECURITY DEFINER que `anon` puede ejecutar, y por qué es así. Una
// nueva NO se añade aquí sin decidir que debe ser pública: lo normal es cerrarla.
const ANON_EJECUTABLES_CONOCIDAS = [
  // La reserva pública (/reservar/:slug) resuelve el estudio por su slug sin sesión.
  'studio_id_por_slug(p_slug text)',
];

test('las SECURITY DEFINER ejecutables por anon son solo las conocidas', async () => {
  const actuales = await anonEjecutables(false);
  const sobran = actuales.filter(f => !ANON_EJECUTABLES_CONOCIDAS.includes(f));
  const faltan = ANON_EJECUTABLES_CONOCIDAS.filter(f => !actuales.includes(f));
  assert.deepEqual(
    sobran, [],
    `nuevas funciones SECURITY DEFINER ejecutables por anon: ${sobran.join(', ')}. `
    + 'Lo normal es que no deban serlo (REVOKE ... FROM PUBLIC + GRANT explícito). '
    + 'Si debe ser pública a propósito, añádela a ANON_EJECUTABLES_CONOCIDAS con su motivo.',
  );
  assert.deepEqual(
    faltan, [],
    `ya no son ejecutables por anon (¿se cerraron o cambiaron de firma?): ${faltan.join(', ')}. `
    + 'Quítalas de ANON_EJECUTABLES_CONOCIDAS, o si cambió la firma, actualízala.',
  );
});

// El libro de créditos y canjes lo escribe solo el servidor (migr 20261019122718): el navegador
// (`authenticated`) lee, no escribe, y ninguna política permisiva de escritura lo reabriría.
test('el libro de créditos y canjes no es escribible por authenticated ni anon', async () => {
  const tablas = ['reward_redemptions', 'credit_transactions', 'reward_history', 'reward_actions', 'member_credits'];
  const abiertas = await sql<{ tabla: string; rol: string; privilegio: string }[]>`
    select t as tabla, r as rol, p as privilegio
    from unnest(${tablas}::text[]) t, unnest(array['authenticated','anon']) r, unnest(array['INSERT','UPDATE','DELETE']) p
    where has_table_privilege(r, 'public.' || t, p)
  `;
  assert.deepEqual([...abiertas], [], `tablas del libro escribibles desde el navegador: ${JSON.stringify(abiertas)}`);
  const politicas = await sql<{ tablename: string; policyname: string }[]>`
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename = any(${tablas}::text[])
      and cmd in ('INSERT','UPDATE','DELETE') and permissive = 'PERMISSIVE'
  `;
  assert.deepEqual([...politicas], [], `políticas permisivas de escritura en el libro: ${JSON.stringify(politicas)}`);
});

test.after(async () => { await sql.end(); });
