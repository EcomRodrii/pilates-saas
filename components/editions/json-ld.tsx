/** Los datos estructurados de una página de Tentare Editions, un bloque por entidad (mismo escapado que el resto de la web). */
export function JsonLd({ bloques }: { bloques: readonly unknown[] }) {
  return bloques.map((b, i) => (
    <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(b).replace(/</g, '\\u003c') }} />
  ));
}
