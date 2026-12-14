-- Ranking de constancia: solo quien se apunta. `null` = fuera. Como las demás columnas de privacidad de `socios`,
-- solo la escribe el servidor (sin grant por columna, el equipo no puede apuntar a nadie).
alter table public.socios add column if not exists ranking_desde timestamptz;
