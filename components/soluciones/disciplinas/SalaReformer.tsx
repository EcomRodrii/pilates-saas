import Link from 'next/link';

// La sala de reformers de la página de Pilates: seis máquinas vistas desde arriba y las maneras de ocuparlas. Al elegir una, se marcan
// las suyas. Va con radios y `:has()` (disciplinas.css), sin JavaScript: las explicaciones están siempre a la vista y en el HTML.
//
// ⚠️ Los datos son un ejemplo. Lo que cuenta cada fila es lo que hace el producto: la plaza fija va con cuota (no con bono); la recuperación,
// si la cuota tiene límite semanal y se avisa a tiempo; elegir máquina exige tener los puestos definidos.

type Modo = 'fija' | 'libre' | 'recupera' | 'espera';

const MAQUINAS: { n: number; nombre: string; modo: Modo }[] = [
  { n: 1, nombre: 'Carmen', modo: 'fija' },
  { n: 2, nombre: 'Ana', modo: 'libre' },
  { n: 3, nombre: 'Julia', modo: 'recupera' },
  { n: 4, nombre: 'Lucía', modo: 'fija' },
  { n: 5, nombre: 'Marta', modo: 'libre' },
  { n: 6, nombre: 'Diego', modo: 'libre' },
];

const MODOS: { modo: Modo; titulo: string; texto: React.ReactNode }[] = [
  { modo: 'fija', titulo: 'Plaza fija', texto: <>Carmen y Lucía tienen su reformer cada martes con su cuota. No lo piden: se reserva solo.</> },
  { modo: 'recupera', titulo: 'Recuperación', texto: <>Julia avisó a tiempo de que no podía venir la semana pasada. Usa hoy la sesión que se le guardó.</> },
  { modo: 'libre', titulo: 'Reserva libre', texto: <>Ana, Marta y Diego vieron en la app qué máquinas quedaban y eligieron la suya.</> },
  { modo: 'espera', titulo: 'Lista de espera', texto: <>Elena llegó con la clase llena. Si alguien cancela, la <Link href="/funcionalidades/lista-de-espera">plaza se le ofrece sola</Link>.</> },
];

const ESTADO: Record<Modo, string> = { fija: 'Fija', libre: 'Libre', recupera: 'Recupera', espera: '' };

export function SalaReformer() {
  return (
    <section className="pl-sala" aria-labelledby="pl-sala-t">
      <div className="pl-sala-in">
        <div className="pl-sala-texto">
          <h2 id="pl-sala-t" className="sol-h2">Martes a las 19:00. Seis reformers, todos con nombre.</h2>
          <fieldset>
            <legend>Elige cómo se ocupa una plaza y mira cuáles son</legend>
            {MODOS.map((m, i) => (
              <label key={m.modo}>
                <input type="radio" name="pl-sala" value={m.modo} defaultChecked={i === 0} />
                <span><b>{m.titulo}</b><span>{m.texto}</span></span>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="pl-sala-plano">
          <ol aria-label="Los seis reformers de la clase, de ejemplo">
            {MAQUINAS.map((m) => (
              <li key={m.n} data-modo={m.modo}>
                <svg viewBox="0 0 60 132" aria-hidden="true">
                  <rect className="pl-m-marco" x="4" y="4" width="52" height="124" rx="5" />
                  <rect className="pl-m-hueco" x="11" y="14" width="38" height="106" rx="2" />
                  <path className="pl-m-muelle" d="M20 18v24M30 18v24M40 18v24" />
                  <rect className="pl-m-carro" x="11" y="42" width="38" height="58" rx="5" />
                  <rect className="pl-m-carro" x="14" y="90" width="9" height="13" rx="3" />
                  <rect className="pl-m-carro" x="37" y="90" width="9" height="13" rx="3" />
                  <rect className="pl-m-barra" x="1" y="9" width="58" height="6" rx="3" />
                </svg>
                <span className="pl-m-n">{m.n}</span>
                <span className="pl-m-quien"><b>{m.nombre}</b>{ESTADO[m.modo]}</span>
              </li>
            ))}
          </ol>
          <p className="pl-sala-espera"><b>En espera</b> Elena, la primera de la lista</p>
        </div>
      </div>
    </section>
  );
}
