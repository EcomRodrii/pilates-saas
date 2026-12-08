/** El saldo de créditos con su barra de premios: la misma pieza en Inicio y en Fidelidad. */
export function SaldoFidelidad({ saldo, moneda, frase, hitos, pct }: {
  saldo: number; moneda: string; frase: string | null; hitos: number[]; pct: number;
}) {
  return (
    <>
      <span className="saldo-fid__rotulo">Saldo de {moneda}</span>
      <strong className="saldo-fid__cifra">{saldo}</strong>
      {hitos.length > 0 && (
        <span aria-hidden className="saldo-fid__barra">
          <span className="saldo-fid__via">
            <i style={{ width: `${pct * 100}%` }} />
            {hitos.map((h, i) => <b key={h} data-hecho={saldo >= h ? '' : undefined} style={{ left: `${((i + 1) / hitos.length) * 100}%` }} />)}
          </span>
          <span className="saldo-fid__escala">
            <span style={{ left: 0 }}>0</span>
            {hitos.map((h, i) => <span key={h} style={{ left: `${((i + 1) / hitos.length) * 100}%` }}>{h}</span>)}
          </span>
        </span>
      )}
      {frase && <span className="saldo-fid__frase">{frase}</span>}
    </>
  );
}
