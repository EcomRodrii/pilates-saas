// ─────────────────────────────────────────────────────────────────────────────
// SOLO PARA PRUEBAS (nada de producción lo importa). Los arneses hablan con su Stripe
// simulado por `fetch`, pero el servidor usa el cliente de Node, y no dan lo mismo:
// con `fetch`, `lastResponse.headers` es un objeto `Headers`; con Node, un objeto plano.
// `esRespuestaRepetida` lee `lastResponse.headers['idempotent-replayed']`, así que
// con el cliente de `fetch` tal cual ninguna respuesta parecía repetida.
// Aquí se le da a la respuesta la forma que tiene en el cliente de Node.
// ─────────────────────────────────────────────────────────────────────────────

interface RespuestaHttp {
  getStatusCode(): number;
  getHeaders(): unknown;
  getRawResponse(): unknown;
}
interface ClienteHttp {
  getClientName(): string;
  makeRequest(...a: unknown[]): Promise<RespuestaHttp>;
}

export function clienteStripeComoNode(deFetch: unknown): unknown {
  const base = deFetch as ClienteHttp;
  return {
    getClientName: () => base.getClientName(),
    async makeRequest(...a: unknown[]) {
      const r = await base.makeRequest(...a);
      const crudo = { statusCode: r.getStatusCode(), headers: r.getHeaders() };
      r.getRawResponse = () => crudo;
      return r;
    },
  };
}
