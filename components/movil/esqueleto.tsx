/** Mientras no se sabe qué pantalla toca en el teléfono: huecos neutros con la forma nueva, sin montar ninguna de las dos. */
export function EsqueletoMovil() {
  return (
    <div className="panel-app min-h-dvh bg-background px-4 pt-[calc(env(safe-area-inset-top)+16px)]" data-testid="esqueleto-movil" aria-busy="true">
      <span className="sr-only">Cargando</span>
      <div aria-hidden className="animate-pulse motion-reduce:animate-none">
        <div className="h-8 w-40 rounded-lg bg-muted" />
        {[0, 1, 2].map((i) => <div key={i} className="mt-4 h-24 rounded-2xl bg-muted" />)}
      </div>
    </div>
  );
}
