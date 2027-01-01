import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bioDeSerie, comparable, conArchivos, embebidoDe, hrefDestino, leerDocumentoBio, moverBloque, paraPublicar, puedeOcultarMarca,
  redesVisibles, resumenValoraciones, sinPublicacion, urlPropia, verificado,
} from './documento.ts';

import { f } from './almacen-falso.ts';

const estudio = { slug: 'mi-estudio', direccion: 'Calle Uno 1', ciudad: 'Málaga', redesSociales: { instagram: '@mi.estudio', whatsapp: '600 000 000' } };

test('sin documento, o roto, sale el de serie', () => {
  for (const d of [null, 'x', {}, { bloques: 3 }]) assert.deepEqual(leerDocumentoBio(d), bioDeSerie());
});

test('solo https en enlaces propios, y sin credenciales', () => {
  for (const mala of ['javascript:alert(1)', 'data:text/html,x', 'http://a.es', 'https://u:p@a.es', 'a.es', 7]) assert.equal(urlPropia(mala), null);
  assert.equal(urlPropia(' https://a.es/x '), 'https://a.es/x');
});

test('imágenes y vídeo: solo nombres de archivo, nunca una URL ni una ruta', () => {
  const doc = leerDocumentoBio({ diseno: { fondoArchivo: f(1), cabeceraArchivo: 'https://espia.es/p.gif' }, bloques: [
    { id: 'g', tipo: 'cuadricula', fotos: [f(2), `../studio-2/${f(3)}`, `studio-2/${f(4)}`, 'foto.svg'] },
  ] });
  assert.equal(doc.diseno.fondoArchivo, f(1));
  assert.equal(doc.diseno.cabeceraArchivo, null);
  assert.deepEqual('fotos' in doc.bloques[0]! && doc.bloques[0]!.fotos, [f(2)]);
});

test('lo publicado lleva nombre propio y no cuenta como cambio sin publicar', () => {
  const doc = leerDocumentoBio({ diseno: { fondo: 'imagen', fondoArchivo: f(1) }, bloques: [] });
  const copia = conArchivos(doc, (n) => `${f(9).replace('.jpg', '')}__${n}`);
  assert.deepEqual(leerDocumentoBio(copia), copia);
  assert.equal(comparable(copia), comparable(doc));
  assert.equal(sinPublicacion(copia.diseno.fondoArchivo!), f(1));
});

test('lo que la página no enseña no se publica', () => {
  const doc = leerDocumentoBio({ diseno: { fondo: 'color', fondoArchivo: f(1) }, bloques: [
    { id: 'a', tipo: 'enlace', destino: 'reservar', vista: 'normal', imagen: f(2) },
    { id: 'b', tipo: 'carrusel', visible: false, fotos: [f(3)] },
  ] });
  const p = paraPublicar(doc);
  assert.equal(p.diseno.fondoArchivo, null);
  assert.deepEqual(p.bloques.map((b) => b.id), ['a']);
  assert.equal(p.bloques[0]!.tipo === 'enlace' && p.bloques[0]!.imagen, null);
});

test('el diseño no admite valores de fuera (acaban en un style)', () => {
  const { diseno } = leerDocumentoBio({ bloques: [], diseno: { fondoColor: 'url(x)', forma: 'estrella', fuente: 'a;}' } });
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
  ] });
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
  assert.equal(moverBloque(bloques, 'precios', 0)[0]!.id, 'precios');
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
