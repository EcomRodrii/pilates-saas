/** El aro de espera: gira mientras trabaja y, con `hecho`, se cierra en verde y dibuja el tic. Estilos en `global.css`. */
export function Aro({ hecho }: { hecho: boolean }) {
  return (
    <svg className="gl-aro" data-hecho={hecho ? '' : undefined} viewBox="0 0 52 52" width="52" height="52" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle className="gl-aro__fondo" cx="26" cy="26" r="23" />
      <circle className="gl-aro__arco" cx="26" cy="26" r="23" pathLength="100" />
      <path className="gl-aro__tic" d="M16.5 27l6.5 6.5L36 20" pathLength="100" />
    </svg>
  );
}
