<!-- content-sha256: 1ca50e3e361aa77eb87282c8cc48e7650a0f20c628eda5b846d67236ef251270; original lines: 89-100 -->
- **Migraciones**: numeradas correlativas en `supabase/migrations/`. Comprueba siempre el
  último número existente antes de crear una (`list_migrations` o `ls`) — este repo ha
  colisionado números más de una vez. Mergear un PR **no** aplica su migración: verifica que
  quedó aplicada de verdad, no solo mergeada en git. ⚠️ Para esa verificación **cruza por
  NOMBRE, nunca por número**: las aplicadas con `apply_migration` se sellan con la marca de
  tiempo del momento de aplicarlas, no con la del fichero (`20260731102000_ausencias_…`
  figura como versión `20260730141838`). Filtrar por número devuelve cero y parece que falta
  media tanda — casi se reporta un agujero de RLS inexistente por esto (2026-07-30).
  Y cuando encuentres una divergencia así, **renombra el fichero a la versión aplicada**
  (lo que hizo #567 con `20260731103000` → `20260730155339`): si no, un `supabase db push`
  desde limpio la ve pendiente y la reaplica con OTRO timestamp, y la divergencia se
  multiplica en vez de cerrarse.
<!-- verified-notes -->
- 2026-12-20 · #3185 (`20261220120000_clases_salas_restricciones`) · Estado: aplicada en producción (ledger `20261220123521`, por nombre) con los tres CHECK en `NOT VALID`; el mismo día se canceló (`cancelada = true`) las 7 clases antiguas que los incumplían (sin reservas) y se ejecutó `validate constraint` por SQL directo. Resultado: `sesiones_fin_despues_de_inicio`, `sesiones_aforo_minimo_uno` y `salas_capacidad_minima_uno` con `convalidated = true`. La validación NO es una migración: no tiene fila en el ledger ni fichero en el repo; el estado final es el que declara el fichero más `validate`. Evidencia: consultas de solo lectura sobre `pg_constraint` y recuento de incumplimientos = 0 tras la cancelación. Si se reconstruye una base desde las migraciones, las restricciones quedarán `NOT VALID` hasta repetir ese paso.
