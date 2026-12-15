// Guardas que leen el fuente del Mini ERP. Cuidan lo que una prueba de comportamiento no ve: que la
// interfaz no se mezcle con la integración, que nada salga en línea y que el ejemplo no gane dependencias.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const AQUI = new URL('./', import.meta.url);
const leer = (ruta) => readFile(new URL(ruta, AQUI), 'utf8');
const fuentesDe = async (carpeta) => (await readdir(new URL(carpeta, AQUI))).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs')).map((n) => `${carpeta}${n}`);

// Lo que importa un archivo: los especificadores de sus import y export … from.
const importa = (fuente) => [...fuente.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? m[2]);

// La integración: lo que usted copia a su sistema. La interfaz: las pantallas del ejemplo.
const INTEGRACION = ['notices.mjs', 'import.mjs', 'simulate.mjs'];
const VISTAS = await fuentesDe('views/');

test('G1: ninguna vista escribe un estilo, un script sin src ni un manejador en línea', async () => {
  for (const archivo of ['views.mjs', ...VISTAS]) {
    const fuente = await leer(archivo);
    assert.doesNotMatch(fuente, /<style\b/i, `${archivo}: <style>`);
    assert.doesNotMatch(fuente, /<[a-z][^>`]*\s(?:style|on[a-z]+)\s*=/i, `${archivo}: un atributo style u on…=`);
    assert.doesNotMatch(fuente, /<script(?![^>]*\bsrc=)/i, `${archivo}: un <script> sin src`);
  }
});

test('G2: la hoja de estilos no trae nada de otro sitio, y lo que se mueve respeta a quien pidió menos movimiento', async () => {
  const css = await leer('public/app.css');
  assert.doesNotMatch(css, /@import/i, 'un @import');
  assert.doesNotMatch(css, /url\(/i, 'un url(): la política de seguridad solo deja lo del propio origen');
  if (/\banimation\s*:/.test(css)) assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'hay animaciones y falta prefers-reduced-motion');
});

test('G3: lo que se sirve de public/ es una lista cerrada, y son los archivos que hay', async () => {
  const app = await leer('app.mjs');
  const lista = [...(/const PUBLICOS = \{([\s\S]*?)\n\};/.exec(app)?.[1] ?? '').matchAll(/'\/public\/([^']+)':\s*\['\.\/public\/([^']+)'/g)];
  assert.ok(lista.length > 0, 'no se pudo leer PUBLICOS de app.mjs');
  for (const [, servido, archivo] of lista) assert.equal(servido, archivo, 'cada archivo se sirve con su propio nombre');
  assert.deepEqual(lista.map((m) => m[1]).sort(), (await readdir(new URL('public/', AQUI))).sort());
});

test('G4: la interfaz no importa la integración ni el SDK, y la integración no importa la interfaz', async () => {
  for (const archivo of VISTAS) {
    for (const modulo of importa(await leer(archivo))) {
      assert.ok(modulo.startsWith('./') || modulo === '../config.mjs', `${archivo} importa ${modulo}: una vista solo importa otras vistas y la configuración`);
    }
  }
  for (const archivo of INTEGRACION) {
    for (const modulo of importa(await leer(archivo))) assert.doesNotMatch(modulo, /views|testing/, `${archivo} importa ${modulo}`);
  }
});

test('G5: las vistas no leen el almacén ni el disco: reciben los datos de quien las llama', async () => {
  for (const archivo of VISTAS) {
    // Sin los comentarios: uno puede nombrar al almacén para explicar de dónde llega un dato.
    const codigo = (await leer(archivo)).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codigo, /node:fs|store\.mjs|almacen\./, archivo);
  }
});

test('G6: ninguna ruta arma una expresión regular con un valor que llega del pedido', async () => {
  for (const archivo of ['app.mjs', 'store.mjs', 'queries.mjs', 'analytics.mjs', ...VISTAS]) assert.doesNotMatch(await leer(archivo), /new RegExp\(/, archivo);
});

test('las cuentas son puras y las consultas son la única puerta: analytics no importa nada ni mira el reloj', async () => {
  // Sin los comentarios: pueden nombrar el reloj para decir que no se usa.
  const analytics = (await leer('analytics.mjs')).replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(importa(analytics), [], 'analytics.mjs importa algo');
  assert.doesNotMatch(analytics, /\bDate\b|process\.|node:/, 'analytics.mjs mira el reloj, el proceso o el disco');
  for (const modulo of importa(await leer('queries.mjs'))) assert.ok(['./analytics.mjs', './store.mjs'].includes(modulo), `queries.mjs importa ${modulo}`);
});

test('G7: el ejemplo no ganó dependencias: el SDK y fflate, nada más', async () => {
  const paquete = JSON.parse(await leer('../package.json'));
  assert.deepEqual(Object.keys(paquete.dependencies).sort(), ['enrolamiento', 'fflate']);
  assert.equal(paquete.devDependencies, undefined);
});

test('lo de testing/ es de las pruebas: nada del ERP lo importa', async () => {
  for (const archivo of [...(await fuentesDe('./')), ...VISTAS]) {
    for (const modulo of importa(await leer(archivo))) assert.doesNotMatch(modulo, /testing\//, `${archivo} importa ${modulo}`);
  }
});

test('views.mjs solo reúne las pantallas: reexporta, sin código propio', async () => {
  const sinComentarios = (await leer('views.mjs')).replace(/^\/\/.*$/gm, '').trim();
  for (const renglon of sinComentarios.split('\n').filter(Boolean)) assert.match(renglon, /^export \{[^}]+\} from '\.\/views\/[a-z]+\.mjs';$/);
});
