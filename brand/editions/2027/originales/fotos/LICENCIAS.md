# Fotos de Tentare Editions 2027 — origen y licencia

Todas con la **Licencia de Unsplash** (https://unsplash.com/license): uso comercial gratuito, sin atribución obligatoria,
sin permiso de por medio. No permite revenderlas tal cual ni usarlas para montar un servicio de fotos que compita con
Unsplash. Descargadas el 21-dic-2026 desde la búsqueda filtrada por licencia gratuita (no son Unsplash+); se descartó una
foto marcada como generada por IA y otra en la que el móvil enseñaba la App Store de otra marca. Ninguna lleva logotipos
de ropa visibles. El 21-dic-2026 se sustituyeron las cuatro de la sesión beige de reformer (Roxana Popovici): el
fundador no quiere las fotos que repiten los demás softwares.

| Fichero | Se usa en | Foto en Unsplash | Autoría |
|---|---|---|---|
| portada.jpg | Portada | https://unsplash.com/photos/vpVE1Xk1eR4 | Jaspinder Singh |
| membresias.jpg | 01 · En su bolsillo | https://unsplash.com/photos/ZXq7xoo98b0 | bruce mars |
| encuentran.jpg | 02 · Te encuentran | https://unsplash.com/photos/GQuXJnv4t60 | Maverick Frame |
| comunidad.jpg | 03 · Comunidad | https://unsplash.com/photos/KCLuRlZxITU | Performance Medicine |
| diadia.jpg | 04 · Tu día a día | https://unsplash.com/photos/7UoAoaVVyRE | Ahmet Kurt |
| crecimiento.jpg | 05 · Membresías y pagos | https://unsplash.com/photos/2sXYx7sd-kg | Ahmet Kurt |
| confianza.jpg | 06 · Crecimiento | https://unsplash.com/photos/Cyg-KzSypWE | Carl Barcelo |

Los ficheros servidos (public/editions/2027/fotos/<clave>-{800,1600,2400}.webp) salen de estos JPG con `cwebp -q 74`.
El nombre del fichero es la clave de components/editions/2027/foto.tsx, no el capítulo.

## Portadas de los estudios de ejemplo del buscador (captura app-buscar)

Misma Licencia de Unsplash, descargadas el 21-dic-2026; originales en estudios-ejemplo/, versión de 900 px en
e2e/fixtures/editions-portadas/ (solo las sirve la spec de capturas, no la web).

| Fichero | Foto en Unsplash | Autoría |
|---|---|---|
| recepcion.jpg | https://unsplash.com/photos/BB13Zm9jWPU | Performance Medicine |
| reformer.jpg | https://unsplash.com/photos/0xn-8kRWOhE | Ahmet Kurt |
| sala.jpg | https://unsplash.com/photos/oaJaBFVMUQ4 | eran design |
| material.jpg | https://unsplash.com/photos/m56-PAdMhM0 | Caroline Badran |

Los logos de esos estudios (e2e/fixtures/editions-logos/) son dibujos propios para la captura.

Las capturas de producto (../*.png) son de Tentare, hechas con e2e/editions-capturas.spec.ts sobre datos inventados.
La fuente Archivo (../fuente/) es SIL Open Font License 1.1.
