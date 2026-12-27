import re

import glob, os
# Fuente de verdad = las migraciones, en orden de aplicación. Antes se leía
# supabase/schema.sql, un snapshot hecho a mano que se declaraba a sí mismo
# NO AUTORITATIVO y llevaba días divergido: faltaban sustituciones,
# valoraciones, webhook_events y rate_limits, así que el código las usaba
# sin tipos. Leerlas EN ORDEN DE APLICACIÓN reconstruye el esquema.
#
# ⚠️ Aquí ponía «las migraciones son aditivas (ningún DROP/RENAME real)», y esa
# premisa ya no se sostiene: hay un `drop column` real en el historial
# (20260820190000). El orden importa de verdad, no es solo para poder emitir el
# comentario `// migr NNN`. Los RENAME siguen sin estar contemplados: si alguna
# vez aparece uno, hay que enseñárselo igual que se le enseñó el DROP.
#
# Se leen fichero a fichero (no concatenadas) para saber de QUÉ migración sale
# cada columna y poder emitir el comentario `// migr NNN` automáticamente.
# Antes esos comentarios se añadían a mano y regenerar los borraba, que es
# justo lo que hacía que nadie se fiara de este script.
ficheros = sorted(glob.glob('supabase/migrations/*.sql'))

def sin_comentarios(sql):
    """Quita los comentarios `--` antes de trocear por `;`.

    Un punto y coma DENTRO de un comentario cortaba la sentencia ahí y las
    columnas siguientes desaparecían del tipo generado sin ningún error — pasó
    de verdad con `plantillas_email.fuente` (2026-08-11), y no lo caza `tsc`
    porque la fila llega de Supabase como `any` en el punto del mapeo.
    Los literales entre comillas se reconocen PRIMERO para no destrozar un
    `comment on ... is '... -- ...'`.
    """
    return re.sub(r"'[^']*'|--[^\n]*",
                  lambda m: m.group(0) if m.group(0).startswith("'") else '', sql)

def sql_to_ts(coltype, notnull):
    coltype = coltype.strip().lower()
    if coltype.endswith('[]'):
        base = coltype[:-2]
        t = 'string[]' if 'text' in base or 'char' in base else 'number[]'
    elif 'int' in coltype or 'numeric' in coltype or 'serial' in coltype or 'real' in coltype or 'double' in coltype:
        t = 'number'
    elif 'bool' in coltype:
        t = 'boolean'
    elif 'jsonb' in coltype or coltype == 'json':
        t = 'any'
    else:
        t = 'string'
    return t if notnull else f'{t} | null'

def pascal(s): return ''.join(p.capitalize() for p in s.split('_'))

def parse_type(rest):
    tm = re.match(r'([a-z]+(?:\s*\([0-9, ]*\))?(?:\s*\[\])?)', rest, re.I)
    return tm.group(1) if tm else 'text'

tables = {}  # name -> dict(col -> ts)
origen = {}  # (tabla, col) -> version de la migración que la AÑADIÓ por ALTER
order = []

for ruta in ficheros:
    sql = sin_comentarios(open(ruta).read())
    version = os.path.basename(ruta).split('_')[0]

    for name, body in re.findall(r'create table (?:if not exists )?(?:public\.)?(\w+)\s*\((.*?)\n\);', sql, re.S | re.I):
        cols = {}
        for raw in body.split('\n'):
            line = raw.strip().rstrip(',')
            low = line.lower()
            if not line or line.startswith('--'): continue
            if re.match(r'(primary\s+key|foreign\s+key|unique|check|constraint)\b', low): continue
            m = re.match(r'([a-z_][a-z0-9_]*)\s+(.*)', line, re.I)
            if not m: continue
            col, rest = m.group(1), m.group(2)
            if col.lower() in ('primary','foreign','unique','check','constraint'): continue
            notnull = 'not null' in rest.lower() or 'primary key' in rest.lower()
            cols[col] = sql_to_ts(parse_type(rest), notnull)
        if name not in tables:
            order.append(name)
        tables[name] = cols

    # merge ALTER TABLE ADD COLUMN (always optional -> nullable).
    # Se procesa la SENTENCIA entera, no una línea: las migraciones escriben
    #   ALTER TABLE public.socios
    #     ADD COLUMN IF NOT EXISTS a text,
    #     ADD COLUMN IF NOT EXISTS b text;
    # es decir, el nombre de tabla y los ADD COLUMN van en líneas distintas y puede
    # haber varios por sentencia. Buscar 'alter table X add column' en una sola
    # línea capturaba 7 de 36 y perdía columnas reales (logo_url, sepa_*, etc.).
    for m in re.finditer(r'alter table\s+(?:only\s+)?(?:public\.)?(\w+)(.*?);', sql, re.S | re.I):
        name, cuerpo = m.group(1), m.group(2)
        for col, rest in re.findall(r'add column\s+(?:if not exists\s+)?([a-z_][a-z0-9_]*)\s+([^,\n]+)', cuerpo, re.I):
            if name not in tables:
                tables[name] = {}; order.append(name)
            if col not in tables[name]:
                tables[name][col] = sql_to_ts(parse_type(rest), False)
                origen[(name, col)] = version

        # ...y los DROP COLUMN, en el mismo orden de aplicación.
        #
        # ⚠️ Esto NO estaba, y la cabecera de este script afirmaba que las
        # migraciones eran puramente aditivas («ningún DROP/RENAME real»). Dejó
        # de ser cierto: `20260820190000_studios_drop_mailchimp_account_name`
        # quita una columna que su pareja había añadido el mismo día. Sin este
        # bucle, `db-types.ts` declaraba `studios.mailchimp_account_name` — una
        # columna que en producción NO existe. `tsc` no lo caza (la fila llega
        # como `any` en el mapeo) y quien la usara se comería un 400 de
        # PostgREST en tiempo de ejecución: el tipo miente, no falla.
        for col in re.findall(r'drop column\s+(?:if exists\s+)?([a-z_][a-z0-9_]*)', cuerpo, re.I):
            if name in tables:
                tables[name].pop(col, None)
                origen.pop((name, col), None)

    # ...y los DROP TABLE. Tampoco estaban: `usuarios` (migr 20260917121132) seguía
    # tipada meses después de borrarse, y la retirada de cobros externos (3-oct-2026)
    # habría dejado otras dos. Solo la SENTENCIA que empieza por `drop table`: un
    # `alter publication ... drop table` no borra nada. Una tabla que se vuelve a
    # crear más abajo en el mismo fichero se queda.
    for sentencia in sql.split(';'):
        m = re.match(r'\s*drop table\s+(?:if exists\s+)?(?:public\.)?(\w+)', sentencia, re.I)
        if not m or m.group(1) not in tables:
            continue
        name = m.group(1)
        resto = sql[sql.index(sentencia) + len(sentencia):]
        if re.search(r'create table (?:if not exists )?(?:public\.)?' + name + r'\s*\(', resto, re.I):
            continue
        del tables[name]
        order.remove(name)
        for clave in [k for k in origen if k[0] == name]:
            del origen[clave]

# Afinado manual de columnas jsonb: el SQL solo dice "jsonb", que se traduce a
# `any`. Estas tienen forma conocida y estaba declarada a mano en el
# schema.sql anterior; se conserva aquí para no perder precisión de tipos al
# generar desde las migraciones.
#
# ⚠️ Cualquier corrección a mano sobre lib/db-types.ts va AQUÍ, no en el fichero
# generado — si no, la siguiente regeneración se la lleva por delante.
TIPOS_MANUALES = {
    ('webhook_events', 'reprocesos'): 'number',
    ('socios', 'campos_extra'): 'Record<string, string | number | boolean | null> | null',
    ('instructor_dependency_snapshots', 'detalle'):
        'Array<{ socioId: string; nombre: string; gasto: number; pctConInstructor: number }> | null',
    ('campanas', 'publicaciones'): 'unknown | null',
    ('automatizaciones', 'pasos'): 'unknown | null',
    # `jsonb not null default '[]'` — se declara sin `| null` a propósito: el
    # mapper siempre la escribe, y el `| null` obligaba a comprobarla en cada uso.
    ('sustituciones', 'candidatos_network'): 'any',
    ('studios', 'widget_builder'): 'Record<string, unknown> | null',
    # `alter table ... alter column solicitud_id/perfil_id drop not null`
    # (migr 20260824191315 y 20260825004019) — el script no interpreta ALTER
    # COLUMN DROP NOT NULL, solo ADD/DROP COLUMN, así que sin esto quedaría
    # `string` a secas.
    ('red_resenas', 'solicitud_id'): 'string | null',
    ('red_resenas', 'perfil_id'): 'string | null',
    # `alter column dispositivo_id drop not null` (migr 20261003160000: una
    # sesión confiada por el código del correo no tiene dispositivo), y `origen`
    # es `not null default 'dispositivo'`.
    ('sesiones_confiadas', 'dispositivo_id'): 'string | null',
    ('sesiones_confiadas', 'origen'): "'dispositivo' | 'correo'",
    # Mismo motivo: `alter column email drop not null` (migr 20260913134147,
    # alta de mostrador sin email).
    ('socios', 'email'): 'string | null',
    # Ídem, migr 20260913205038: pasan a ON DELETE SET NULL hacia auth.users
    # para que borrar la cuenta de una socia suprimida no falle con 23503.
    ('mensajes', 'remitente_auth_user_id'): 'string | null',
    ('documentos_socio', 'subido_por'): 'string | null',
    # Ídem, migr 20260925001354 (D-5): el intento de cobro sobrevive al recibo
    # borrado, con ON DELETE SET NULL.
    ('cobros_intentos', 'recibo_id'): 'string | null',
    # Ídem, migr de las claves de API (F1, 1-oct-2026): una llamada con clave no
    # tiene app OAuth; el CHECK exige `cliente_id` o `api_clave_id`.
    ('oauth_auditoria_accesos', 'cliente_id'): 'string | null',
    # Ídem, migr 20261001140635: borrar la sesión deja el evento de la
    # plataforma sin sesión (ON DELETE SET NULL) para poder cancelarlo allí.
    ('plataforma_eventos', 'sesion_id'): 'string | null',
    # Ídem, migr 20261004120218: el chat de la alumna sobrevive a que borre su
    # cuenta (ON DELETE SET NULL), y la PK pasa a `id` (identity, nunca nulo).
    ('conversacion_participantes', 'auth_user_id'): 'string | null',
    ('conversacion_participantes', 'id'): 'number',
    # Ídem, migr 20261009120000: la valoración del review boost y su recompensa
    # sobreviven al estudio borrado (ON DELETE SET NULL), como histórico.
    ('review_boost_feedback', 'studio_id'): 'string | null',
    ('review_boost_recompensas', 'studio_id'): 'string | null',
    # Ídem, migr 20261222101500 (Llenar clases): una invitación la crea la
    # propietaria, no un análisis; el CHECK solo la deja sin sesión en ese tipo.
    ('recomendaciones', 'decision_session_id'): 'string | null',
}
for (tabla, col), ts in TIPOS_MANUALES.items():
    if tabla in tables and col in tables[tabla]:
        tables[tabla][col] = ts

# Notas de prosa que el SQL no puede darnos. La procedencia (`// migr NNN`) se
# genera sola; esto es solo el POR QUÉ, para las pocas columnas que lo necesitan.
NOTAS_MANUALES = {
    ('integraciones', 'ultimo_ok_en'): 'Salud real del servicio (ver lib/integraciones/salud.ts).',
    ('tipos_clase', 'objetivos'):
        "`text[] not null default '{}'` — pero se declara nullable aquí porque una "
        'fila leída con un `select` que no la pida llega sin ella, y el mapper ya lo tolera.',
    ('tipos_clase', 'aforo_por_defecto'):
        'NULL = usa la capacidad de la SALA donde se programe la sesión, que es de '
        'donde salía el aforo antes de existir esta columna — ver '
        '`aforoPorDefectoDeSesion()` en lib/aforo-logic.ts.',
    ('sustituciones', 'candidatos_network'): 'Sugerencia sin puntuar, aparte de `ranking`.',
    ('studios', 'trial_ends_at'):
        'Fin de la prueba gratuita LOCAL de 7 días (sin tarjeta). La fija el trigger '
        '`trg_arrancar_prueba_gratuita` al crear el estudio, NUNCA el cliente. NULL = '
        'sin prueba local (los estudios anteriores a la apertura al público), que no '
        'es lo mismo que una prueba agotada — ver `estadoTrial()` en lib/billing/trial.ts.',
    ('studios', 'widget_builder'):
        'Última config del Widget Builder por tipo de widget (solo comodidad del '
        'panel — la config efectiva viaja congelada en el snippet copiado). '
        'NUNCA en studioPublico().',
    ('red_resenas', 'solicitud_id'):
        'NULL cuando la reseña viene de una alumna vía reserva_id en vez de una '
        'solicitud de contacto aceptada — ver constraint red_resenas_gate_unico '
        '(migr 20260824191315): exactamente uno de los dos, nunca ninguno ni ambos.',
    ('red_resenas', 'perfil_id'):
        'NULL en una reseña de alumna sobre un ESTUDIO (sin instructora concreta) — '
        'red_perfiles solo tiene instructoras, no hay fila de "perfil del estudio". '
        'Obligatorio si solicitud_id está relleno (constraint '
        'red_resenas_perfil_obligatorio_si_solicitud, migr 20260825004019).',
}

def envolver(texto, ancho=76):
    lineas, actual = [], '  //'
    for palabra in texto.split(' '):
        if actual != '  //' and len(actual) + 1 + len(palabra) > ancho:
            lineas.append(actual); actual = '  //'
        actual += ' ' + palabra
    lineas.append(actual)
    return lineas

out = ['// AUTO-GENERADO desde supabase/migrations/*.sql — filas de BD (snake_case).',
       '// Regenerar con: python3 scripts/gen-db-types.py  (no editar a mano:',
       '// las correcciones van en TIPOS_MANUALES/NOTAS_MANUALES dentro del script).',
       '/* eslint-disable @typescript-eslint/no-explicit-any */', '']
for name in order:
    out.append(f'export interface Row{pascal(name)} {{')
    for col, ts in tables[name].items():
        partes = []
        if (name, col) in origen:
            partes.append(f'migr {origen[(name, col)]}.')
        if (name, col) in NOTAS_MANUALES:
            partes.append(NOTAS_MANUALES[(name, col)])
        if partes:
            out.extend(envolver(' '.join(partes)))
        out.append(f'  {col}: {ts};')
    out.append('}')
    out.append('')

# Generar tipos Insert y Update (todas las columnas opcionales para Insert,
# todas opcionales para Update ya que son partial updates)
out.append('')
for name in order:
    pascal_name = pascal(name)
    # Insert: todas las columnas opcionales
    out.append(f'export type {pascal_name}Insert = {{')
    for col, ts in tables[name].items():
        # Para insert, hacer toda columna opcional: opcional con `?` y permitir null
        out.append(f'  {col}?: {ts} | null;')
    out.append('}')
    out.append('')
    # Update: todas las columnas opcionales
    out.append(f'export type {pascal_name}Update = {{')
    for col, ts in tables[name].items():
        # Para update, igual que insert
        out.append(f'  {col}?: {ts} | null;')
    out.append('}')
    out.append('')

# Generar el tipo Database que agrupa todas las tablas
out.append('export type Database = {')
out.append('  public: {')
out.append('    Tables: {')
for name in order:
    pascal_name = pascal(name)
    out.append(f'      {name}: {{')
    out.append(f'        Row: Row{pascal_name};')
    out.append(f'        Insert: {pascal_name}Insert;')
    out.append(f'        Update: {pascal_name}Update;')
    out.append('      };')
out.append('    };')
# Funciones: el script no las deduce del SQL. Aquí van, a mano y con la firma de su migración, las que se quieren tipadas.
FUNCIONES_MANUALES = {
    'cerrar_gratis_vinculada': (  # (p_studio text, p_owner uuid, p_cierra_el date, p_ciclo bigint) returns boolean
        {'p_studio': 'string', 'p_owner': 'string', 'p_cierra_el': 'string', 'p_ciclo': 'number'}, 'boolean'),
}
out.append('    Functions: {')
for nombre, (args, devuelve) in FUNCIONES_MANUALES.items():
    out.append(f'      {nombre}: {{')
    out.append('        Args: {')
    out.extend(f'          {a}: {t};' for a, t in args.items())
    out.append('        };')
    out.append(f'        Returns: {devuelve};')
    out.append('      };')
out.append('    };')
out.append('  };')
out.append('};')

open('lib/db-types.ts','w').write('\n'.join(out))
print(f'{len(order)} interfaces generadas desde supabase/migrations/*.sql')
