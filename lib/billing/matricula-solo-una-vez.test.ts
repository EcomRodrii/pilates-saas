import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ─────────────────────────────────────────────────────────────────────────────
// El guardián de la matrícula: una cuota de alta se cobra UNA VEZ.
//
// `planes_tarifa.matricula` (migr 20260907031555) es una columna APARTE y no
// una suma al precio, y eso no es una preferencia de presentación: el cron de
// renovaciones emite el recibo del ciclo siguiente con `plan.precio` tal cual
// (`lib/inngest/renovaciones.ts`, «Renovación {nombre}»). El día que alguien
// «simplifique» sumando la matrícula al precio del plan —o la añada al importe
// de la renovación— cada socia con cuota pagaría su alta otra vez cada mes,
// cada trimestre o cada año, y nadie lo notaría hasta que una clienta llamara.
//
// No se puede importar `renovaciones.ts` aquí (arrastra Inngest y el cliente
// admin), así que se comprueba sobre el código fuente — mismo patrón que
// `lib/planes/persistencia.test.ts` y `socia-publica-campos-editables.test.ts`.
// ─────────────────────────────────────────────────────────────────────────────

function fuente(ruta: string): string {
  return readFileSync(new URL(ruta, import.meta.url), 'utf8');
}

test('⚠️ el cron de renovación no sabe NADA de la matrícula', () => {
  const cron = fuente('../inngest/renovaciones.ts');
  assert.ok(
    !/matricula/i.test(cron),
    'el cron de renovaciones menciona la matrícula: si entra en el importe del ' +
      'recibo, se cobra la cuota de alta en CADA ciclo',
  );
});

test('⚠️ la renovación de servidor tampoco la toca', () => {
  const renov = fuente('./renovacion-server.ts');
  assert.ok(
    !/matricula/i.test(renov),
    'renovacion-server.ts menciona la matrícula: esta mitad decide QUÉ SE ENTREGA ' +
      'en cada ciclo y la matrícula no es de ningún ciclo',
  );
});

test('el recibo de renovación se emite con el precio del plan, y nada más', () => {
  const cron = fuente('../inngest/renovaciones.ts');
  assert.match(
    cron,
    /importe:\s*(parcial \? parcial\.importe : )?plan\.precio\b/, // o el parcial de alinear al día 1 (alineacion-dia1.ts)
    'el importe de la renovación ha dejado de ser `plan.precio` a secas: ' +
      'revisa que no se le esté sumando ningún extra de una sola vez',
  );
});

test('los dos caminos de mostrador cobran la matrícula en un recibo APARTE', () => {
  // Aparte y sin `suscripcionId`: si colgara del ciclo, cancelar la suscripción
  // arrastraría un alta ya cobrada, que es una venta cerrada. Desde el 20-dic los dos
  // caminos (alta de socia y asignar plan) van por la misma transacción de servidor,
  // y el recibo de matrícula lo crea UN solo sitio: `asignar_plan_completo`.
  const ctx = fuente('../studio-context.tsx');
  assert.equal([...ctx.matchAll(/r = await asignarPlanServidor\(\{\n/g)].length, 2, 'alta de socia y asignar plan, por el servidor');
  const sql = fuente('../../supabase/migrations/20261220180000_asignar_plan_completo.sql');
  assert.match(sql, /\(p_matricula_recibo_id, p_studio_id, p_socio_id, null, 'Matrícula — ' \|\| v_plan\.nombre, v_importe_matricula, 'PENDIENTE',/);
  // El importe del recibo del PLAN nunca puede llevarla dentro.
  assert.ok(
    !/importe:\s*plan\.precio\s*\+/.test(ctx),
    'se está sumando algo al precio del plan al crear su recibo',
  );
});

test('⚠️ ante la duda de si ya la pagó, NO se cobra (y la exención pedida no se pierde)', () => {
  // Desde el 20-dic lo decide la base bajo candado sobre la clienta: el navegador ya no
  // pregunta «¿tuvo plan?» antes (una lectura fallida acababa cobrando una matrícula que
  // se pidió eximir). Si se pide eximir se manda EXIMIR; si no había nada que perdonar,
  // se repite sin exención, y con la misma regla esa alta no la cobra.
  const ctx = fuente('../studio-context.tsx');
  assert.match(ctx, /const pideExencion = !cortesia && opciones\.sinMatricula !== undefined && \(plan\.matricula \?\? 0\) > 0;/);
  assert.match(ctx, /pideExencion && r\.codigo === 'NADA_QUE_EXIMIR'\) r = await asignarPlanServidor\(\{ \.\.\.peticion, modo: 'NORMAL' \}\)/);
  assert.doesNotMatch(ctx, /dbSocioTieneAlgunPlan/);
  const sql = fuente('../../supabase/migrations/20261220180000_asignar_plan_completo.sql');
  assert.match(sql, /from public\.socios where id = p_socio_id and studio_id = p_studio_id for update/);
  assert.match(sql, /if p_matricula = 'EXIMIR' and not \(v_primera and coalesce\(v_plan\.matricula, 0\) > 0\)/);
});
