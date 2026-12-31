// Lleva a la app los avisos de pago. En vez de un destino de Stripe con su secreto, se leen los eventos de la cuenta y se
// firman aquí con un secreto inventado en cada ejecución: no hay ningún secreto de firma de Stripe que guardar ni que
// pueda acabar escrito en un registro. Sirve igual para el simulador y para Stripe TEST.
export function cartero({ stripe, cuenta, secreto, destino }) {
  const desde = Math.floor(Date.now() / 1000);
  const entregados = new Map(); // id → { tipo, estado, intentos }
  let parado = false;

  async function entregar(evento) {
    if (evento.livemode !== false) throw new Error('Un evento con dinero real: se para');
    const cuerpo = JSON.stringify({ ...evento, account: cuenta });
    const firma = stripe.webhooks.generateTestHeaderString({ payload: cuerpo, secret: secreto });
    const r = await fetch(destino, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': firma }, body: cuerpo });
    return r.status;
  }
  async function reparto() {
    const { data } = await stripe.events.list({ created: { gte: desde }, limit: 100 }, { stripeAccount: cuenta });
    for (const evento of data.toReversed()) {
      const previo = entregados.get(evento.id);
      // Como Stripe: si la app no lo acepta, se vuelve a llevar (hasta tres veces).
      if (previo && (previo.estado === 200 || previo.intentos >= 3)) continue;
      const estado = await entregar(evento);
      entregados.set(evento.id, { tipo: evento.type, estado, intentos: (previo?.intentos ?? 0) + 1 });
    }
  }
  const ronda = (async () => {
    while (!parado) {
      await reparto();
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();
  let averia = null;
  ronda.catch((e) => { averia = e; });
  return {
    async parar() { parado = true; await ronda.catch(() => {}); if (averia) throw averia; },
    resumen: () => [...entregados.values()].map((e) => `${e.tipo}/${e.estado}`),
  };
}
