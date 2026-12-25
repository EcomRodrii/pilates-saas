// Las plazas de una clase de barre, repartidas por la línea que cierra la portada: doce que caben y dos que esperan. Los datos son un ejemplo.

const RESERVAS = ['Ana', 'Carmen', 'Noa', 'Irene', 'Laura', 'Marta', 'Sofía', 'Diego', 'Paula', 'Clara', 'Nuria', 'Eva'];
const ESPERA = ['Julia', 'Elena'];

export function PlazasBarra() {
  return (
    <div className="br-plazas">
      <ol aria-label="Ejemplo de una clase de barre: doce plazas reservadas y dos personas en lista de espera">
        {RESERVAS.map((n, i) => <li key={n}><b>{i + 1}</b>{n}</li>)}
        {ESPERA.map((n, i) => <li key={n} className={`br-espera br-espera--${i + 1}`}><b>{i + 1}.ª</b>{n}, en espera</li>)}
      </ol>
      <p><b>Barre, miércoles a las 10:00.</b> Doce plazas en la barra, doce reservas. Si alguien cancela, entra Julia.</p>
    </div>
  );
}
