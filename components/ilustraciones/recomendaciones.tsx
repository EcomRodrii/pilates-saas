import type { ReactNode } from 'react';
import { ARENA, AZUL, AZUL_S, Baldosa, Capa, ESCENAS, ESTILOS_ILUSTRACION, GRIS, GRIS2, LINEA, MAG, Persona, SALVIA, TINTA } from './inicio-configuracion';

// Las ilustraciones de «Te recomendamos» del Inicio (14-dic-2026): ORIGINALES de Tentare, una por recomendación y
// dibujando LO QUE DICE el titular (una clase llena con su cola, un calendario con una plaza vacía…). Mismo
// lenguaje que las tarjetas de configuración (286 × 140, fondo gris suave, capas que se mueven al pasar el cursor);
// las de «app» y «enlace» reutilizan las del móvil de marca y la del QR + enlace, que ya cuentan eso mismo.
// Decorativas (`aria-hidden`).

const ESCENAS_RECOMENDACION: Record<string, () => ReactNode> = {
  // Clase llena (cuatro plazas ocupadas) y la cola de espera con su reloj.
  'lista-espera': () => (<>
    <Capa dx={-6} dy={-3}><Baldosa x={52} y={16} w={134} h={56} />
      <rect x={66} y={28} width={54} height={6} rx={3} fill={TINTA} />
      {[0, 1, 2, 3].map(i => <circle key={i} cx={80 + i * 28} cy={54} r={9} fill={AZUL} />)}
      <rect x={140} y={26} width={32} height={10} rx={5} fill={MAG} /></Capa>
    <Capa dx={6} dy={4}><path d="M60 100h120" stroke={LINEA} strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" />
      <Persona x={78} y={102} color={SALVIA} s={0.7} /><Persona x={118} y={102} color={ARENA} s={0.7} /><Persona x={158} y={102} color={GRIS2} s={0.7} /></Capa>
    <Capa dx={8} dy={-6} rot={14}><circle cx={222} cy={58} r={20} fill={MAG} /><path d="M222 46v13l9 6" stroke="#fff" strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Capa>
  </>),
  // Calendario con una plaza que quedó vacía y la regla escrita al lado.
  'politica-cancelacion': () => (<>
    <Capa dx={-7} dy={3}><Baldosa x={36} y={20} w={112} h={100} r={12} discontinuo={false} /><rect x={36} y={20} width={112} height={20} rx={12} fill={TINTA} /><rect x={36} y={32} width={112} height={8} fill={TINTA} />
      {[0, 1, 2].map(c => [0, 1, 2].map(f => (c === 1 && f === 1)
        ? <rect key={`${c}${f}`} x={46 + c * 34} y={50 + f * 22} width={28} height={16} rx={4} fill="none" stroke={MAG} strokeWidth={1.8} strokeDasharray="3 3" />
        : <rect key={`${c}${f}`} x={46 + c * 34} y={50 + f * 22} width={28} height={16} rx={4} fill={GRIS} fillOpacity=".75" />))}</Capa>
    <Capa dx={8} dy={-4} rot={6}><rect x={170} y={32} width={76} height={86} rx={10} fill="#fff" /><rect x={170} y={32} width={76} height={86} rx={10} fill="none" stroke="rgba(20,24,28,.1)" />
      <rect x={182} y={46} width={40} height={6} rx={3} fill={TINTA} /><rect x={182} y={60} width={52} height={5} rx={2.5} fill={GRIS} /><rect x={182} y={72} width={44} height={5} rx={2.5} fill={GRIS} /><rect x={182} y={84} width={52} height={5} rx={2.5} fill={GRIS} />
      <circle cx={234} cy={108} r={13} fill={TINTA} /><path d="M228 108l4 4 8-9" stroke="#fff" strokeWidth={2.8} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Capa>
  </>),
  // Dos instructoras y el cambio entre ellas.
  'sustituciones': () => (<>
    <Capa dx={-8} dy={3}><Baldosa x={48} y={30} w={68} h={84} /><Persona x={82} y={74} color={AZUL} /></Capa>
    <Capa dx={8} dy={-3}><Baldosa x={170} y={30} w={68} h={84} /><Persona x={204} y={74} color={MAG} /></Capa>
    <Capa rot={180} esc={0.06}><circle cx={143} cy={72} r={16} fill={TINTA} /><path d="M135 68h16l-5-5M151 76h-16l5 5" stroke="#fff" strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Capa>
    <Capa dx={0} dy={-6} rot={-12}><circle cx={143} cy={34} r={9} fill={ARENA} /><path d="M143 28v7" stroke={TINTA} strokeWidth={2.4} strokeLinecap="round" /><circle cx={143} cy={39} r={1.4} fill={TINTA} /></Capa>
  </>),
  // La tarjeta y el cobro que se repite cada mes solo.
  'cobros-automaticos': () => (<>
    <Capa dx={-8} dy={4} rot={-4}><rect x={52} y={42} width={102} height={62} rx={10} fill="#fff" /><rect x={52} y={42} width={102} height={62} rx={10} fill="none" stroke="rgba(20,24,28,.09)" />
      <rect x={66} y={56} width={22} height={16} rx={4} fill={ARENA} /><rect x={66} y={82} width={58} height={5} rx={2.5} fill={GRIS} /><rect x={66} y={92} width={34} height={5} rx={2.5} fill={GRIS} /><circle cx={134} cy={60} r={7} fill={MAG} fillOpacity=".85" /></Capa>
    <Capa rot={60} sombra={false}><path d="M205 38a30 30 0 1 1-21 8.8" fill="none" stroke={AZUL} strokeWidth={5} strokeLinecap="round" /><path d="M178 36l8 12 6-14z" fill={AZUL} /></Capa>
    <Capa dy={-3} esc={0.06}><circle cx={205} cy={68} r={17} fill={ARENA} /><circle cx={205} cy={68} r={17} fill="none" stroke="rgba(0,0,0,.14)" /><text x={205} y={75} textAnchor="middle" fontSize="19" fontWeight="600" fill={TINTA} fontFamily="system-ui, sans-serif">€</text></Capa>
    <Capa dx={4} dy={5}><rect x={178} y={104} width={52} height={18} rx={9} fill={MAG} /><text x={204} y={117} textAnchor="middle" fontSize="10" fontWeight="600" fill="#fff" fontFamily="system-ui, sans-serif">cada mes</text></Capa>
  </>),
  // Una foto de clase: marco con paisaje y un reformer.
  'imagenes-clases': () => (<>
    <Capa dx={-7} dy={2} rot={-3}><Baldosa x={54} y={18} w={116} h={104} />
      <rect x={66} y={30} width={92} height={62} rx={7} fill={AZUL_S} /><circle cx={140} cy={48} r={8} fill={ARENA} />
      <path d="M66 92l30-32 18 18 14-12 30 26z" fill={SALVIA} /><rect x={66} y={102} width={50} height={6} rx={3} fill={GRIS} /></Capa>
    <Capa dx={9} dy={-2}><rect x={178} y={100} width={80} height={12} rx={6} fill="#fff" /><rect x={178} y={100} width={80} height={12} rx={6} fill="none" stroke="rgba(20,24,28,.12)" /><rect x={188} y={90} width={28} height={10} rx={5} fill={AZUL} /><rect x={248} y={84} width={5} height={20} rx={2.5} fill={TINTA} /></Capa>
    <Capa dx={6} dy={-8} rot={90} esc={0.08}><circle cx={240} cy={46} r={14} fill={MAG} /><path d="M233 46h14M240 39v14" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" /></Capa>
  </>),
  // Estas dos cuentan lo mismo que las de configuración: el móvil con tu marca y el QR + enlace.
  'app-sin-personalizar': ESCENAS.marca,
  'compartir-enlace': ESCENAS.lanzamiento,
};

export function IlustracionRecomendacion({ id }: { id: string }) {
  const Dibujo = ESCENAS_RECOMENDACION[id];
  if (!Dibujo) return null;
  return (
    <div className="ic-tarjeta relative h-[140px] w-full overflow-hidden rounded-xl bg-[#f5f6f7]" aria-hidden="true">
      <style>{ESTILOS_ILUSTRACION}</style>
      <svg viewBox="0 0 286 140" className="absolute inset-0 size-full" focusable="false" data-ilustracion={id}>
        <Dibujo />
      </svg>
      <span className="pointer-events-none absolute inset-0 rounded-xl shadow-[inset_0_0_0_1px_#14181c17,inset_0_1px_0_#ffffffe0,inset_1px_0_0_#ffffff85,inset_0_-1px_0_#14181c14,inset_-1px_0_0_#14181c0d]" />
    </div>
  );
}
