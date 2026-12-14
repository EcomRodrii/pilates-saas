<!-- content-sha256: e75cf21a6a084ef67d96f122b327249cdd866e64b33dc5d82b3200073203a4f2; original lines: 51-65 -->
- **El copy público de marca se PROPONE, no se cambia por iniciativa propia.** Las
  páginas comerciales (`components/landing/`, `app/funcionalidades`, `app/recursos`,
  `app/precios`, `app/comparativa`, `app/soluciones`, `app/glosario`) son promesas de
  venta que decide el fundador, no etiquetas de producto. Si un cambio deja una de esas
  frases falsa, **dilo en el PR con la frase exacta y qué ha dejado de ser cierto, y no la
  reescribas**: mergear a `main` despliega a producción en el acto, así que una redacción
  nueva sale publicada sin que nadie la haya aprobado. Pasó el 23-sep-2026: #2252 retiró
  el radar de ocupación de la home y #2257 reescribió por su cuenta las tres páginas que
  lo prometían.
  ⚠️ Esto **acota, no anula**, la regla de que los textos digan la verdad: dentro del
  producto (panel, `/ayuda`, app de la alumna, correos) un texto desfasado se arregla en
  el mismo PR, sin preguntar. Lo que necesita visto bueno es solo la web comercial.
  ⚠️ Y «no lo reescribo» NO es «no lo miro»: dejar una promesa falsa en pie sin avisar es
  el peor de los dos fallos. El aviso va explícito en el PR, no en un comentario del
  código que nadie lee.
<!-- verified-notes -->
