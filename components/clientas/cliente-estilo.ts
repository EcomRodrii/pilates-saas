// Medidas y colores de «Nuevo cliente» y de la ficha de cliente (panel nuevo), sacados de la referencia del fundador.
// Viven en variables del contenedor para no tocar ni un token global: el resto del panel no se entera.
export const LIENZO_CLIENTE = [
  '[--cl-texto:#303030] [--cl-gris:#616161] [--cl-borde:#e3e3e3] [--cl-campo:#cfcfcf] [--cl-tarjeta:#ffffff]',
  '[--cl-chip:#f0f0f0] [--cl-chip-hover:#e7e7e7] [--cl-banda:#f4f4f4] [--cl-foco:#005bd3] [--cl-enlace:#005bd3]',
  'dark:[--cl-texto:#e6e6e6] dark:[--cl-gris:#a3a3a3] dark:[--cl-borde:#343434] dark:[--cl-campo:#4a4a4a] dark:[--cl-tarjeta:#1f1f1f]',
  'dark:[--cl-chip:#2e2e2e] dark:[--cl-chip-hover:#393939] dark:[--cl-banda:#272727] dark:[--cl-foco:#5b9bff] dark:[--cl-enlace:#7aaeff]',
  'text-[var(--cl-texto)]',
].join(' ');

export const tarjetaCl = 'rounded-[20px] border border-[var(--cl-borde)] bg-[var(--cl-tarjeta)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] md:rounded-[14px]';
export const tituloCl = 'text-[16px] font-semibold text-[var(--cl-texto)] md:text-[13px]';
export const botonChip = 'zona-tactil inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--cl-chip)] px-4 text-[14px] font-medium text-[var(--cl-texto)] transition-colors hover:bg-[var(--cl-chip-hover)] disabled:pointer-events-none disabled:opacity-45 md:min-h-[26px] tactil:min-h-11 md:rounded-[9px] md:px-2.5 md:text-[12px]';
export const botonOscuro = 'zona-tactil inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[#303030] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-black disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#e6e6e6] dark:text-background dark:hover:bg-white md:min-h-7 tactil:min-h-11 md:rounded-[9px] md:px-3 md:text-[12px]';
export const campoCl = 'w-full rounded-[12px] border !border-[var(--cl-campo)] !bg-[var(--cl-tarjeta)] px-3 text-[16px] text-[var(--cl-texto)] outline-none transition-shadow placeholder:text-[var(--cl-gris)] focus:!border-[var(--cl-foco)] focus:ring-1 focus:ring-[var(--cl-foco)] min-h-12 md:min-h-[29px] md:rounded-[9px] md:text-[12.5px]';
export const etiquetaCampoCl = 'mb-1.5 block text-[13px] text-[var(--cl-texto)] md:text-[12px] md:font-medium';
/** Campo con su rótulo: en escritorio encima; en el móvil dentro del campo, como en la referencia. */
export const cajaCampoCl = 'relative flex flex-col-reverse';
export const campoFlotanteCl = `peer ${campoCl} max-md:min-h-[54px] max-md:pt-4 max-md:placeholder:text-transparent`;
export const rotuloFlotanteCl = 'text-[var(--cl-texto)] md:mb-1.5 md:text-[12px] md:font-medium max-md:pointer-events-none max-md:absolute max-md:left-3 max-md:top-[7px] max-md:z-10 max-md:text-[11.5px] max-md:text-[var(--cl-gris)] max-md:transition-all max-md:peer-placeholder-shown:top-[17px] max-md:peer-placeholder-shown:text-[15px] max-md:peer-focus:top-[7px] max-md:peer-focus:text-[11.5px]';
export const ayudaCl = 'mt-1.5 text-[12.5px] text-[var(--cl-gris)] text-pretty md:text-[11.5px]';
export const chipEtiquetaCl = 'inline-flex items-center gap-1 rounded-[7px] bg-[var(--cl-chip)] px-2 py-1 text-[13px] text-[var(--cl-texto)] md:text-[11.5px]';
export const botonRedondoCl = 'zona-tactil flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--cl-borde)] bg-[var(--cl-tarjeta)] text-[var(--cl-texto)] shadow-[0_1px_3px_rgba(0,0,0,0.06)] transition-colors hover:bg-[var(--cl-chip)] md:size-[27px]';
