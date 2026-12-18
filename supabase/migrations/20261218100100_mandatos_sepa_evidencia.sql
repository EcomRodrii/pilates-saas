-- ROOM 58 (18-dic-2026): evidencia del mandato SEPA firmado. Hasta ahora solo había referencia y fecha
-- tecleadas: nada acreditaba que el mandato existiera ni quién lo registró. El estudio, como acreedor,
-- debe conservar el mandato firmado (esquema EPC SDD Core); aquí se anota DE QUÉ tipo es la prueba, DÓNDE
-- la guarda el estudio y QUIÉN y CUÁNDO la registró (autor y fecha los pone el servidor). El archivo
-- firmado en sí no se almacena en Tentare. Nullable: los mandatos anteriores no tienen esta prueba.
alter table public.mandatos_sepa
  add column if not exists evidencia_tipo text,
  add column if not exists evidencia_referencia text,
  add column if not exists registrado_por uuid,
  add column if not exists registrado_en timestamptz;

alter table public.mandatos_sepa
  drop constraint if exists mandatos_sepa_evidencia_tipo_check,
  add constraint mandatos_sepa_evidencia_tipo_check
    check (evidencia_tipo is null or evidencia_tipo in ('PAPEL_FIRMADO_ARCHIVADO', 'ELECTRONICO_CONSERVADO')),
  drop constraint if exists mandatos_sepa_evidencia_referencia_check,
  add constraint mandatos_sepa_evidencia_referencia_check
    check (evidencia_referencia is null or char_length(btrim(evidencia_referencia)) between 3 and 300);

comment on column public.mandatos_sepa.evidencia_referencia is
  'Dónde conserva el estudio el mandato firmado (carpeta, expediente, id de la firma). No es el archivo.';
