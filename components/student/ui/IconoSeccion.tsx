// Los iconos de la cabecera del estudio (sus secciones y la «i»). No son de HugeIcons: están dibujados siguiendo la
// captura de referencia que pidió el fundador el 16-dic-2026. Por eso viven fuera del set de `Icono.tsx`.
const TRAZOS = {
  /** InformationCircle */
  info: [
    'M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z',
    'M12 16V11.5',
    'M12 8.01V8',
  ],
  // Las secciones de la cabecera del estudio, dibujadas como la referencia del fundador (16-dic-2026).
  'seccion-inicio': [
    'M5.5 3h2A2.5 2.5 0 0 1 10 5.500v2A2.5 2.5 0 0 1 7.500 10h-2A2.5 2.500 0 0 1 3 7.500v-2A2.5 2.500 0 0 1 5.500 3Z',
    'M16.500 3h2A2.5 2.500 0 0 1 21 5.500v2a2.5 2.500 0 0 1-2.500 2.500h-2A2.5 2.500 0 0 1 14 7.500v-2A2.5 2.500 0 0 1 16.500 3Z',
    'M5.500 14h2a2.5 2.500 0 0 1 2.500 2.500v2A2.5 2.500 0 0 1 7.500 21h-2A2.5 2.500 0 0 1 3 18.500v-2A2.5 2.500 0 0 1 5.500 14Z',
    'M16.500 14h2a2.5 2.500 0 0 1 2.500 2.500v2a2.5 2.500 0 0 1-2.500 2.500h-2a2.5 2.500 0 0 1-2.500-2.500v-2a2.5 2.500 0 0 1 2.500-2.500Z',
  ],
  'seccion-clases': ['M7 4h10a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', 'M8 2v4M16 2v4M3 9h18', 'M8 13h8M8 17h5'],
  'seccion-citas': ['M7 4h10a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', 'M8 2v4M16 2v4', 'M12 9v5l3 2'],
  'seccion-bonos': ['M9.500 20.500l-1.600.400a2.500 2.500 0 0 1-3-1.800L2.100 7.600a2.500 2.500 0 0 1 1.800-3l6.500-1.600a2.500 2.500 0 0 1 3 1.800l.700 2.700', 'M20.500 12.500c-.500-.900-1.500-1.500-2.700-1.500-1.500 0-2.600.900-2.600 2.100 0 3 5.500 1.700 5.500 4.700 0 1.200-1.200 2.200-2.800 2.200-1.300 0-2.400-.600-2.900-1.600M17.900 9.500V11M17.900 20v1.500'],
  'seccion-productos': ['M2 3h2.200c.700 0 1.300.500 1.500 1.200L8 15.500h10.500l2.300-8.500H6.300', 'M9.500 20.500h.010M17.500 20.500h.010'],
  'seccion-regalo': ['M6 4h12a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', 'M2 14h20M12 4v16', 'M12 10C10 6 6.500 6.500 7.200 8.800 7.700 10.200 10 10 12 10c2 0 4.300.200 4.800-1.200C17.500 6.500 14 6 12 10Z'],
  'seccion-comunidad': ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1', 'M16 3.200a4 4 0 0 1 0 7.600M18 15.200a5 5 0 0 1 4 4.800v1'],
  'seccion-video': ['M7 4h10a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5Z', 'M10 9v6l5-3-5-3Z'],
  'seccion-eventos': ['M7 4h10a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', 'M8 2v4M16 2v4M3 9h18', 'M12 11.500l1.100 2.200 2.400.400-1.700 1.700.400 2.400-2.200-1.100-2.200 1.100.400-2.400-1.700-1.700 2.400-.400Z'],
} satisfies Record<string, readonly string[]>;

export type NombreSeccion = keyof typeof TRAZOS;

export function IconoSeccion({ nombre, tamano = 23, grosor = 1.7 }: { nombre: NombreSeccion; tamano?: number; grosor?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={tamano} height={tamano} fill="none" stroke="currentColor" strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round" aria-hidden data-icono={nombre}>
      {TRAZOS[nombre].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
