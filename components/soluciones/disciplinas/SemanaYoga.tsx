import Link from 'next/link';

// La semana de un centro de yoga, como una tabla de verdad (días en columnas): en el móvil pasa a una lista por días (disciplinas.css).
//
// ⚠️ Es un ejemplo. Un taller es una clase con su propio precio (`sesiones.precio_puntual`) y NO se vende online: por eso la nota lo dice.

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

interface Clase { hora: string; nombre: string; nota: string; tipo?: 'llena' | 'taller' }

const FRANJAS: { nombre: string; clases: (Clase | null)[] }[] = [
  { nombre: 'Mañana', clases: [
    { hora: '9:30', nombre: 'Hatha', nota: '9 de 14 plazas' },
    { hora: '10:00', nombre: 'Prenatal', nota: '6 de 8 plazas' },
    { hora: '9:30', nombre: 'Hatha', nota: '11 de 14 plazas' },
    { hora: '10:00', nombre: 'Prenatal', nota: '7 de 8 plazas' },
    { hora: '9:30', nombre: 'Yoga suave', nota: '8 de 14 plazas' },
    { hora: '11:00', nombre: 'Taller de inversiones', nota: '35 € · 12 de 16 plazas', tipo: 'taller' },
  ] },
  { nombre: 'Tarde', clases: [
    { hora: '19:30', nombre: 'Vinyasa', nota: 'Completa · 3 en espera', tipo: 'llena' },
    { hora: '20:00', nombre: 'Yin', nota: '10 de 14 plazas' },
    { hora: '19:30', nombre: 'Vinyasa', nota: '13 de 14 plazas' },
    { hora: '20:00', nombre: 'Yin', nota: 'Completa · 1 en espera', tipo: 'llena' },
    null,
    null,
  ] },
];

export function SemanaYoga() {
  return (
    <section className="yg-semana" aria-labelledby="yg-semana-t">
      <h2 id="yg-semana-t" className="sol-h2">La semana de tu centro de yoga, en un solo calendario</h2>
      <p>Hatha, vinyasa, yin o prenatal son tipos de clase: a cada uno le pones nombre, sala, aforo y precio. Esta es una semana de ejemplo.</p>
      <table>
        <thead><tr>{DIAS.map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
        <tbody>
          {FRANJAS.map((f) => (
            <tr key={f.nombre}>
              {f.clases.map((c, i) => (
                <td key={DIAS[i]} style={{ '--dia': i } as React.CSSProperties}>
                  {c && (
                    <div className={c.tipo ? `yg-clase yg-clase--${c.tipo}` : 'yg-clase'} data-dia={DIAS[i]}>
                      <span>{c.hora}</span>
                      <b>{c.nombre}</b>
                      <span>{c.nota}</span>
                    </div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="yg-notas">
        <div>
          <h3>Se programa una vez</h3>
          <p>La clase de los lunes es una serie: la creas una vez y <Link href="/funcionalidades/clases-recurrentes">se repite cada semana</Link>, con su instructor y su sala.</p>
        </div>
        <div>
          <h3>Se llena sin mensajes</h3>
          <p>Cuando el vinyasa se completa, la <Link href="/funcionalidades/lista-de-espera">lista de espera</Link> ofrece sola la plaza que se libera.</p>
        </div>
        <div>
          <h3>El taller, en su sitio</h3>
          <p>El sábado cabe un taller con su precio y su aforo. Y si también das <Link href="/soluciones/programa-de-gestion-para-estudio-de-pilates">Pilates</Link> o <Link href="/soluciones/estudio-de-barre">barre</Link>, van en el mismo calendario.</p>
        </div>
      </div>
    </section>
  );
}
