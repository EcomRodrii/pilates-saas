import { OFERTA_FIN_DE_ANO } from '@/lib/billing/oferta-fin-de-ano';

/** Donde se recuerda que se ha cerrado. Lleva el nombre de la oferta: la próxima empieza de cero. */
export const CLAVE_FRANJA = `tentare:franja:${OFERTA_FIN_DE_ANO.id}`;

/** Antes de pintar: sin esto, quien la cerró la vería aparecer y desaparecer en cada carga (y la página, saltar). */
export const OCULTAR_FRANJA = `try{if(Date.now()>=${OFERTA_FIN_DE_ANO.finMs}||localStorage.getItem('${CLAVE_FRANJA}'))document.documentElement.setAttribute('data-sin-franja','')}catch(e){}`;
