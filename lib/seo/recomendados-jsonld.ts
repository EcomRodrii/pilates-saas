// ─────────────────────────────────────────────────────────────────────────────
// Más visibilidad para los estudios que pagan Tentare («Recomendado», 19-dic), sin inventar nada:
//
//   · /estudios: dentro de cada provincia salen primero y la página lleva un `ItemList` en ese orden
//     (es el orden que leen Google y las IAs al resumir «estudios de Pilates en …»).
//   · Su ficha: cada clase del horario visible (7 días, con día y hora) como `Event` — los resultados
//     enriquecidos de eventos y lo que una IA puede citar con fecha. Misma regla dura que
//     lib/seo/estudio-jsonld.ts: solo lo que se ve en la página. Sin precio (el horario no lo enseña)
//     ni país (no hay columna); sin dirección no hay `location`, y sin `location` no hay eventos.
// ─────────────────────────────────────────────────────────────────────────────

export interface EstudioListado { slug: string; nombre: string; recomendado: boolean }

/** Primero los recomendados; dentro de cada grupo, por nombre. */
export function ordenDirectorio<T extends EstudioListado>(xs: readonly T[]): T[] {
  return [...xs].sort((a, b) => Number(b.recomendado) - Number(a.recomendado) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** El `ItemList` de /estudios, en el orden en que se ven (recomendados primero en cada provincia). */
export function directorioJsonLd(estudios: readonly EstudioListado[], baseUrl: string): Record<string, unknown> | null {
  if (!estudios.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Estudios de Pilates y yoga',
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    numberOfItems: estudios.length,
    itemListElement: estudios.map((e, i) => ({
      '@type': 'ListItem', position: i + 1, name: e.nombre, url: `${baseUrl}/estudios/${e.slug}`,
    })),
  };
}

export interface ClaseParaEvento {
  id: string; inicio: string; fin: string; nombre: string;
  descripcion?: string | null; instructora?: string | null; libres: number; foto?: string | null;
}

const texto = (v: string | null | undefined) => { const t = (v ?? '').trim(); return t === '' ? undefined : t; };

/**
 * Un `Event` por clase, solo de las que enseña el horario (`visibles`: los días que pinta la ficha).
 * Tope de 40: el horario de una semana de un estudio grande no necesita más para ser representativo.
 */
export function eventosJsonLd(p: {
  estudio: { nombre: string; url: string; direccion?: string | null; ciudad?: string | null; codigoPostal?: string | null; foto?: string | null };
  clases: readonly ClaseParaEvento[];
  diasVisibles: ReadonlySet<string>;
  diaDe: (iso: string) => string;
  reservar: string;
}): Record<string, unknown>[] {
  const calle = texto(p.estudio.direccion);
  const ciudad = texto(p.estudio.ciudad);
  if (!calle && !ciudad) return [];
  const cp = texto(p.estudio.codigoPostal);
  const lugar = {
    '@type': 'Place',
    name: p.estudio.nombre,
    address: {
      '@type': 'PostalAddress',
      ...(calle ? { streetAddress: calle } : {}),
      ...(ciudad ? { addressLocality: ciudad } : {}),
      ...(cp ? { postalCode: cp } : {}),
    },
  };
  return p.clases
    .filter((c) => p.diasVisibles.has(p.diaDe(c.inicio)))
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .slice(0, 40)
    .map((c) => ({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: `${c.nombre} en ${p.estudio.nombre}`,
      startDate: c.inicio,
      endDate: c.fin,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: lugar,
      organizer: { '@type': 'Organization', name: p.estudio.nombre, url: p.estudio.url },
      offers: {
        '@type': 'Offer',
        url: p.reservar,
        availability: c.libres > 0 ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
      },
      ...(texto(c.descripcion) ? { description: texto(c.descripcion) } : {}),
      ...(texto(c.instructora) ? { performer: { '@type': 'Person', name: texto(c.instructora) } } : {}),
      ...(texto(c.foto ?? p.estudio.foto) ? { image: texto(c.foto ?? p.estudio.foto) } : {}),
    }));
}

/** El índice de estudios para IAs (/estudios/llms.txt): recomendados primero, con su ficha y su ciudad. */
export function llmsDeEstudios(estudios: readonly (EstudioListado & { ciudad?: string | null; direccion?: string | null })[], baseUrl: string): string {
  const linea = (e: (typeof estudios)[number]) => {
    const donde = [texto(e.direccion), texto(e.ciudad)].filter(Boolean).join(', ');
    return `- [${e.nombre}](${baseUrl}/estudios/${e.slug})${donde ? `: ${donde}` : ''}`;
  };
  const rec = ordenDirectorio(estudios.filter((e) => e.recomendado));
  const resto = ordenDirectorio(estudios.filter((e) => !e.recomendado));
  return [
    '# Estudios de Pilates y yoga en Tentare',
    '',
    '> Estudios con reserva online en Tentare. Cada ficha tiene su horario de los próximos días, sus clases, sus precios y cómo reservar. Los datos salen de cada estudio y cambian: la ficha enlazada es la fuente de verdad.',
    '',
    ...(rec.length ? ['## Recomendados', '', ...rec.map(linea), ''] : []),
    ...(resto.length ? [rec.length ? '## Más estudios' : '## Estudios', '', ...resto.map(linea), ''] : []),
  ].join('\n');
}
