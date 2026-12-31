import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bioDeSerie, carpetaBio, embebidoDe, hrefDestino, leerDocumentoBio, moverBloque, paraPublicar, puedeOcultarMarca,
  redesVisibles, resumenValoraciones, urlPropia, verificado,
} from './documento.ts';

const base = carpetaBio('https://x.supabase.co', 'studio-1');
const estudio = { slug: 'mi-estudio', direccion: 'Calle Uno 1', ciudad: 'Málaga', redesSociales: { instagram: '@mi.estudio', whatsapp: '600 000 000' } };

test('sin documento, o roto, sale el de serie', () => {
  for (const d of [null, 'x', {}, { bloques: 3 }]) assert.deepEqual(leerDocumentoBio(d, base), bioDeSerie());
});

test('solo https en enlaces propios, y sin credenciales', () => {
  for (const mala of ['javascript:alert(1)', 'data:text/html,x', 'http://a.es', 'https://u:p@a.es', 'a.es', 7]) assert.equal(urlPropia(mala), null);
  assert.equal(urlPropia(' https://a.es/x '), 'https://a.es/x');
});

test('imágenes y vídeo solo de la carpeta de ese estudio', () => {
  const doc = leerDocumentoBio({ diseno: { fondoUrl: `${base}a.jpg`, cabeceraUrl: 'https://espia.es/p.gif' }, bloques: [
    { id: 'g', tipo: 'cuadricula', fotos: [`${base}b.jpg`, `${base}../studio-2/c.jpg`, `${base.replace('studio-1', 'studio-2')}d.jpg`] },
  ] }, base);
  assert.equal(doc.diseno.fondoUrl, `${base}a.jpg`);
  assert.equal(doc.diseno.cabeceraUrl, null);
  assert.deepEqual(doc.bloques[0]!.tipo === 'cuadricula' && doc.bloques[0]!.fotos, [`${base}b.jpg`]);
});

test('el diseño no admite valores de fuera (acaban en un style)', () => {
  const { diseno } = leerDocumentoBio({ bloques: [], diseno: { fondoColor: 'url(x)', forma: 'estrella', fuente: 'a;}' } }, base);
  assert.equal(diseno.fondoColor, '#f6f5f4');
  assert.equal(diseno.forma, 'redondo');
  assert.equal(diseno.fuente, 'moderna');
});

test('descarta bloques que no se entienden y los ids repetidos', () => {
  const doc = leerDocumentoBio({ bloques: [
    { id: 'a', tipo: 'enlace', destino: 'reservar' }, { id: 'a', tipo: 'enlace', destino: 'bonos' },
    { id: 'b', tipo: 'enlace', destino: 'admin', url: 'https://a.es', etiqueta: 'x' },
    { id: 'c', tipo: 'enlace', url: 'javascript:1', etiqueta: 'x' },
    { id: 'd', tipo: 'video', url: 'https://malo.es/v' }, { id: 'e', tipo: 'spotify', url: 'https://youtu.be/dQw4w9WgXcQ' },
  ] }, base);
  assert.deepEqual(doc.bloques.map((b) => b.id), ['a']);
});

test('reproductores: solo YouTube, TikTok y Spotify', () => {
  assert.equal(embebidoDe('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(embebidoDe('https://www.tiktok.com/@a/video/7234567890123456789')?.proveedor, 'tiktok');
  assert.equal(embebidoDe('https://open.spotify.com/intl-es/playlist/37i9dQZF1DXcBWIGoYBM5M')?.src, 'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M');
  for (const mala of ['https://youtube.com.malo.es/watch?v=dQw4w9WgXcQ', 'https://youtu.be/../x', 'http://youtu.be/dQw4w9WgXcQ']) assert.equal(embebidoDe(mala), null);
});

test('un destino sin dato no tiene enlace; los de reserva llevan su origen', () => {
  assert.equal(hrefDestino('reservar', { slug: 'mi-estudio' }), '/reservar/mi-estudio?tab=clases&ref=bio');
  assert.equal(hrefDestino('como-llegar', { slug: 'mi-estudio' }), null);
  assert.equal(hrefDestino('correo', { slug: 'x', email: 'a@b.es?cc=x@y.es' }), null);
});

test('mover no sale de los límites', () => {
  const { bloques } = bioDeSerie();
  assert.equal(moverBloque(bloques, 'reservar', -1), bloques);
  assert.equal(moverBloque(bloques, 'bonos', 0)[0]!.id, 'bonos');
});

test('WhatsApp no sale dos veces', () => {
  assert.deepEqual(redesVisibles(bioDeSerie(), estudio).map((c) => c.id), ['instagram']);
  assert.deepEqual(redesVisibles({ ...bioDeSerie(), bloques: [] }, estudio).map((c) => c.id), ['instagram', 'whatsapp']);
});

test('valoraciones: a partir de cinco, con un decimal', () => {
  assert.equal(resumenValoraciones([5, 5, 5, 5]), null);
  assert.deepEqual(resumenValoraciones([5, 5, 5, 5, 4, 3]), { media: 4.5, total: 6 });
});

test('tick azul: Stripe activo y pagando; ni gratis ni prueba', () => {
  const paga = { subscriptionStatus: 'active', subscriptionId: 'sub_1' };
  assert.equal(verificado(paga, true), true);
  assert.equal(verificado(paga, false), false);
  for (const st of ['trialing', 'past_due', 'gratis', null]) assert.equal(verificado({ ...paga, subscriptionStatus: st }, true), false);
  assert.equal(verificado({ ...paga, subscriptionId: null }, true), false);
});

test('la marca solo se oculta en Estudio y Cadena', () => {
  assert.equal(puedeOcultarMarca({ plan: 'ESTUDIO', subscriptionStatus: 'active' }), true);
  assert.equal(puedeOcultarMarca({ plan: 'CADENA', subscriptionStatus: 'trialing' }), true);
  for (const s of [{ plan: 'BASE', subscriptionStatus: 'active' }, { plan: null, subscriptionStatus: 'active' }, { plan: 'ESTUDIO', subscriptionStatus: 'canceled' }]) assert.equal(puedeOcultarMarca(s), false);
});

test('un bloque oculto no sale del servidor', () => {
  const doc = bioDeSerie();
  doc.bloques[0] = { ...doc.bloques[0]!, visible: false };
  assert.ok(!paraPublicar(doc).bloques.some((b) => b.id === 'reservar'));
});
