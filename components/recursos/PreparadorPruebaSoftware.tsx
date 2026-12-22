'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { casosPruebaSoftware, compararUmbralGratis, guionPruebaMarkdown, RESULTADOS_PRUEBA, type DisciplinaPrueba, type ModeloPrueba, type ResultadoPrueba } from '@/lib/recursos/prueba-software';
import { CONDICIONES_FOUNDING_PUBLICAS, GRATIS_RESERVAS_MES } from '@/lib/landing/founding-gratis';
import './prueba-software.css';

export function PreparadorPruebaSoftware({ conLimite = false, origenCanonico }: { conLimite?: boolean; origenCanonico: string }) {
  const id = useId();
  const [disciplina, setDisciplina] = useState<DisciplinaPrueba>('reformer');
  const [modelo, setModelo] = useState<ModeloPrueba>('cuota');
  const [claseFija, setClaseFija] = useState(true);
  const [reservas, setReservas] = useState('');
  const [resultados, setResultados] = useState<Record<string, ResultadoPrueba>>({});
  const perfil = { disciplina, modelo, claseFija };
  const casos = casosPruebaSoftware(perfil);
  const umbral = compararUmbralGratis(reservas);
  const guion = guionPruebaMarkdown(perfil, resultados, origenCanonico);
  return (
    <div className="prueba-software" role="group" aria-label={conLimite ? 'Comprobar el límite gratuito de Tentare' : 'Preparar una prueba de software'}>
      <p>{conLimite ? <><strong>Compara tus reservas con el umbral de Tentare.</strong> Introduce un total, sin nombres ni datos de clientes.</> : <><strong>Prepara tu prueba con datos ficticios.</strong> Usa los mismos casos en cada programa y anota lo que observes. Desde esta página no se crean reservas, cobros ni avisos.</>}</p>
      {conLimite && <fieldset>
        <legend>¿Cómo encaja el límite gratuito de Tentare?</legend>
        <label htmlFor={`${id}-reservas`}>Reservas de clases de los últimos 30 días</label>
        <input id={`${id}-reservas`} type="text" inputMode="numeric" value={reservas} onChange={e => setReservas(e.target.value)} aria-describedby={`${id}-ayuda-reservas`} />
        <p id={`${id}-ayuda-reservas`}>Introduce el total de todos los estudios gratis del mismo titular. No son clientes ni cobros, y el contador no se reinicia el día 1.</p>
        <p role="status">{reservas === '' ? 'Introduce un número entero de reservas para comparar el umbral.' : !umbral ? 'Introduce un número entero igual o mayor que cero.' : umbral.supera ? `Con ${umbral.reservas} reservas superarías el umbral de ${GRATIS_RESERVAS_MES} en los últimos 30 días. Revisa los planes de pago y sus complementos.` : `Con ${umbral.reservas} reservas no superarías el umbral de ${GRATIS_RESERVAS_MES} en los últimos 30 días.`}</p>
        <p>Es una orientación sobre el dato que introduces; el estado real se consulta en tu cuenta. Los cobros online tienen costes de procesamiento de Stripe.</p>
        <details><summary>Condiciones completas de Founding Studio</summary><p>{CONDICIONES_FOUNDING_PUBLICAS}</p></details>
        <p><Link href="/precios">Consultar precios y condiciones vigentes</Link></p>
        <p><Link href="/recursos/mejor-software-para-estudios-de-pilates#guion-de-prueba">Preparar y descargar el guión para probar cada programa</Link></p>
      </fieldset>}
      {!conLimite && <>
      <fieldset>
        <legend>Tu estudio y tu forma de vender</legend>
        <div className="prueba-software-campos">
          <label htmlFor={`${id}-disciplina`}>Disciplina<select id={`${id}-disciplina`} value={disciplina} onChange={e => setDisciplina(e.target.value as DisciplinaPrueba)}><option value="reformer">Pilates Reformer</option><option value="yoga">Yoga</option><option value="barre">Barre</option></select></label>
          <label htmlFor={`${id}-modelo`}>Modelo de venta<select id={`${id}-modelo`} value={modelo} onChange={e => setModelo(e.target.value as ModeloPrueba)}><option value="cuota">Cuota recurrente</option><option value="bono">Bono de sesiones</option></select></label>
        </div>
        {modelo === 'cuota' && <label className="prueba-software-check"><input type="checkbox" checked={claseFija} onChange={e => setClaseFija(e.target.checked)} />Necesito una clase fija semanal</label>}
      </fieldset>
      <p>Preparado por Tentare, que también vende software. No puntuamos automáticamente a otros proveedores. El resultado inicial de cada caso es «Sin probar».</p>
      <ol className="prueba-software-casos">
        {casos.map(c => <li key={c.id}>
          <h3>{c.titulo}</h3><p><strong>Preparar:</strong> {c.preparar}</p><p><strong>Comprobar:</strong> {c.comprobar}</p>
          <p><Link href={c.fuente}>Consultar las reglas de Tentare para este caso</Link></p>
          <label htmlFor={`${id}-${c.id}`}>Resultado: {c.titulo}<select id={`${id}-${c.id}`} value={resultados[c.id] ?? 'Sin probar'} onChange={e => setResultados(prev => ({ ...prev, [c.id]: e.target.value as ResultadoPrueba }))}>{RESULTADOS_PRUEBA.map(r => <option key={r}>{r}</option>)}</select></label>
        </li>)}
      </ol>
      <a className="prueba-software-descarga" download="guion-prueba-software.md" href={`data:text/markdown;charset=utf-8,${encodeURIComponent(guion)}`}>Descargar mi guión de prueba</a>
      <p>La descarga contiene el perfil y las respuestas seleccionadas. Guárdala antes de salir: las respuestas no se conservan al cerrar la página.</p>
      </>}
    </div>
  );
}
