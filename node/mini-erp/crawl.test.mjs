// Todo el sitio, de punta a punta: un rastreador parte del inicio y sigue cada enlace, sin JavaScript. En
// cada página revisa lo que tiene que cumplirse siempre, con cualquier respaldo: que responde, que trae
// la política de seguridad, que no tiene nada en línea, que no hay enlaces rotos y que ningún dato del
// respaldo llega sin escapar. Una pantalla nueva entra sola a esta prueba cuando algo la enlaza.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cspDe } from './app.mjs';
import { CRUDOS, armarRespaldo, descripcionAlAzar, respaldoDe } from './testing/backups.mjs';
import { WIDGET, cuantas, enLinea, etiquetas, levantarSitio, rastrear, textoDe } from './testing/site.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const CSP = cspDe({ widget: WIDGET });
const abiertos = [];

after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

async function sitioCon(opciones) {
  const sitio = await levantarSitio(opciones);
  abiertos.push(sitio);
  return sitio;
}

// Lo que cumple toda respuesta del sitio. `ruta` y `desde` van en el mensaje: dicen dónde mirar.
function revisar(ruta, pagina) {
  const donde = `${ruta} (enlazada desde ${pagina.desde ?? 'el comienzo'})`;
  assert.ok(pagina.status === 200 || pagina.status === 303, `${donde}: respondió ${pagina.status}`);
  // Una redirección no trae cuerpo: no hay tipo que el navegador pueda adivinar.
  if (pagina.status === 303) return;
  assert.equal(pagina.cabeceras.get('x-content-type-options'), 'nosniff', `${donde}: sin nosniff`);
  if (pagina.html === null) return;

  assert.equal(pagina.cabeceras.get('content-security-policy'), CSP, `${donde}: la política de seguridad`);
  assert.equal(enLinea(pagina.html), null, `${donde}: trae un script, un estilo o un manejador en línea`);
  assert.equal(etiquetas(pagina.html, 'html')[0]?.lang, 'es', `${donde}: sin lang="es"`);
  assert.equal(cuantas(pagina.html, 'h1'), 1, `${donde}: tiene que haber un solo <h1>`);
  assert.equal(cuantas(pagina.html, 'main'), 1, `${donde}: tiene que haber un solo <main>`);
  assert.ok(textoDe(pagina.html, 'title'), `${donde}: sin <title>`);
  assert.ok(textoDe(pagina.html, 'h1'), `${donde}: el <h1> está vacío`);
  for (const marco of etiquetas(pagina.html, 'iframe')) assert.ok(marco.title, `${donde}: un <iframe> sin title`);
  for (const imagen of etiquetas(pagina.html, 'img')) assert.ok(Object.hasOwn(imagen, 'alt'), `${donde}: una <img> sin alt`);
  for (const crudo of CRUDOS) assert.ok(!pagina.html.includes(crudo), `${donde}: llegó sin escapar ${JSON.stringify(crudo)}`);
}

const RESPALDOS = {
  'el respaldo de ejemplo': () => EJEMPLO,
  'datos hostiles en cada campo': () => respaldoDe('hostil'),
  'un respaldo sin ventas ni compras': () => respaldoDe('vacio'),
  'varias monedas': () => respaldoDe('varias_monedas'),
  'documentos faltantes': () => respaldoDe('con_faltantes'),
  'documentos sin PDF': () => respaldoDe('sin_pdf'),
  'el XML en ISO-8859-1': () => respaldoDe('xml_latin1'),
  'totales nulos': () => respaldoDe('totales_nulos'),
  'un tipo de documento desconocido': () => respaldoDe('tipo_desconocido'),
  'una nota de crédito a un folio ausente': () => respaldoDe('nc_a_folio_ausente'),
  'un respaldo al azar': () => armarRespaldo(descripcionAlAzar(2026)),
};

for (const [nombre, zip] of Object.entries(RESPALDOS)) {
  test(`con ${nombre}, toda página que se alcanza desde el inicio cumple las reglas del sitio`, async () => {
    const sitio = await sitioCon({ zip: zip() });
    const paginas = await rastrear(sitio.url);
    for (const [ruta, pagina] of paginas) revisar(ruta, pagina);

    // El rastreo llegó a todo: las cinco listas, el recorrido y el detalle de cada documento.
    for (const ruta of ['/', '/productos', '/clientes', '/proveedores', '/ventas', '/compras', '/recorrido', '/public/app.css', '/marca.css']) {
      assert.ok(paginas.has(ruta), `el rastreo no llegó a ${ruta}`);
    }
    for (const libro of ['ventas', 'compras']) {
      for (const documento of sitio.almacen.leer(libro).items) assert.ok(paginas.has(`/${libro}/${documento.id}`), `el rastreo no llegó a ${libro}/${documento.id}`);
    }
    // Cada página dice cuál es: no hay dos con el mismo <title>.
    const titulos = [...paginas.values()].filter((p) => p.html !== null).map((p) => textoDe(p.html, 'title'));
    assert.equal(new Set(titulos).size, titulos.length, 'hay dos páginas con el mismo <title>');
  });
}

test('con el ERP vacío, el rastreo ve el inicio, el recorrido y que las listas llevan al inicio', async () => {
  const sitio = await sitioCon({ zip: null });
  const paginas = await rastrear(sitio.url, { desde: ['/', '/productos', '/clientes', '/proveedores', '/ventas', '/compras'] });
  for (const [ruta, pagina] of paginas) revisar(ruta, pagina);
  for (const lista of ['/productos', '/clientes', '/proveedores', '/ventas', '/compras']) {
    assert.equal(paginas.get(lista).status, 303);
    assert.equal(paginas.get(lista).cabeceras.get('location'), '/');
  }
  assert.ok(paginas.has('/recorrido'));
});

test('en modo real, con y sin el RUT de la empresa, el sitio cumple las mismas reglas', async () => {
  for (const rut of ['11111111-1', null]) {
    const sitio = await sitioCon({ zip: EJEMPLO, modo: 'real', rut });
    for (const [ruta, pagina] of await rastrear(sitio.url)) revisar(ruta, pagina);
  }
});

test('una marca con HTML en el nombre no llega cruda a ninguna página', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO, marca: { nombre: '<script>hostil1()</script>' } });
  for (const [ruta, pagina] of await rastrear(sitio.url)) revisar(ruta, pagina);
});

test('una ruta que no existe responde 404 con las mismas cabeceras y la misma forma', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const respuesta = await fetch(`${sitio.url}/no-existe`);
  const html = await respuesta.text();
  assert.equal(respuesta.status, 404);
  assert.equal(respuesta.headers.get('content-security-policy'), CSP);
  assert.equal(enLinea(html), null);
  assert.equal(cuantas(html, 'h1'), 1);
});

test('el rastreador se detiene si los enlaces no terminan', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  await assert.rejects(rastrear(sitio.url, { tope: 5 }), /pasó de 5 páginas/);
});

test('el detector de cosas en línea ve las de verdad y no se confunde con texto escapado', () => {
  assert.equal(enLinea('<p class="a">hola</p><script src="/public/journey.js"></script>'), null);
  assert.equal(enLinea('<iframe title="PDF de &quot;&gt;&lt;img src=x onerror=hostil()&gt;"></iframe>'), null);
  assert.equal(enLinea('<p>style= y onclick= como texto</p>'), null);
  assert.ok(enLinea('<p style="color: red">'));
  assert.ok(enLinea('<p class="a" STYLE = "x">'));
  assert.ok(enLinea('<a href="/" onclick="x()">'));
  assert.ok(enLinea('<script>x()</script>'));
  assert.ok(enLinea('<style>p{}</style>'));
});
