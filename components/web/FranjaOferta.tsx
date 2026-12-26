import Link from 'next/link';
import { Gift } from 'lucide-react';
import { cuponOferta, OFERTA_FIN_DE_ANO } from '@/lib/billing/oferta-fin-de-ano';
import { CerrarFranja } from './cerrar-franja';
import './franja-oferta.css';

// La franja de la oferta de fin de año, arriba del todo en la portada y en las páginas comerciales (fundador, 24-dic-2026).
// Solo sale si el cupón está configurado: lo que se anuncia es lo que el pago aplica (lib/billing/oferta-fin-de-ano.ts).
// Va en el flujo, encima de la cabecera flotante: al bajar se queda atrás y la cabecera sube a su sitio.
// Quien la cierra no la vuelve a ver, y pasado el plazo no se ve aunque la página sea de antes: lo decide
// `OCULTAR_FRANJA` (franja-oferta-reglas.ts), que el layout raíz ejecuta antes de pintar.
export function FranjaOferta() {
  if (!cuponOferta(process.env.STRIPE_CUPON_FIN_DE_ANO)) return null;
  return (
    <aside className="fo" aria-label={OFERTA_FIN_DE_ANO.nombre}>
      <p className="fo-texto">
        <strong className="fo-regalo"><Gift size={16} strokeWidth={2} aria-hidden="true" />{OFERTA_FIN_DE_ANO.nombre}</strong>{' '}
        <span className="fo-frase">
          <span className="fo-larga">Crecemos en España y lo celebramos: </span>
          {OFERTA_FIN_DE_ANO.porcentaje}&nbsp;% de por vida<span className="fo-plazo"> para nuevos estudios, solo hasta el {OFERTA_FIN_DE_ANO.hasta}</span>
        </span>
      </p>
      <Link href="/precios" className="fo-boton">Ver precios<span aria-hidden="true"> →</span></Link>
      <CerrarFranja finMs={OFERTA_FIN_DE_ANO.finMs} />
    </aside>
  );
}
