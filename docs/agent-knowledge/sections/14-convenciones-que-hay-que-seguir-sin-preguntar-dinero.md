<!-- content-sha256: 71cf2d267f1dbdaa0444d82e648a07c9503df591012856dfb1c720de8aa63e43; original lines: 225-227 -->
- **Dinero**: cero escritura optimista sin comprobar el resultado real (`await` la
  confirmación, maneja el camino de fallo, sé idempotente ante webhooks repetidos). Es el
  patrón de bug más repetido en los flujos de Stripe/cobros de este repo.
<!-- verified-notes -->
