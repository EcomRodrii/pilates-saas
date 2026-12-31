// De qué canal vino una reserva. Se anota en su identificador al crearla (como `res-web-…` en el widget), así que no hace falta
// columna ni migración. No es `origen`: ese distingue las plataformas externas, y todo lo que no sea 'TENTARE' se trata como una.
// Solo informa: nada de permisos ni de dinero depende de esto.

export const PREFIJO_RESERVA_WHATSAPP = 'res-wa-';

export const esReservaPorWhatsapp = (reservaId: string): boolean => reservaId.startsWith(PREFIJO_RESERVA_WHATSAPP);
