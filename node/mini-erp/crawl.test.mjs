// Todo el sitio, de punta a punta: un rastreador parte del inicio y sigue cada enlace, sin JavaScript. En
// cada página revisa lo que tiene que cumplirse siempre, con cualquier respaldo: que responde, que trae
// la política de seguridad, que no tiene nada en línea, que no hay enlaces rotos y que ningún dato del
// respaldo llega sin escapar. Una pantalla nueva entra sola a esta prueba cuando algo la enlaza.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cspDe } from './app.mjs';
import { CRUDOS, armarRespaldo, descripcionAlAzar, respaldoDe } from './testing/backups.mjs';
import { WIDGET, cuantas, enLinea, etiquetas, levantarSitio, rastrear as rastrearTodo, textoDe } from './testing/site.mjs';
import { crearConsultas } from './queries.mjs';
import { escapar } from './views/layout.mjs';
import { direccion } from './views/lists.mjs';
import { hrefDeFicha } from './views/records.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const CSP = cspDe({ widget: WIDGET });
const abiertos = [];

// Las listas combinan filtros, orden y página, y cada combinación es una dirección: rastrearlas todas es
// el producto de las tres (miles de páginas con un respaldo chico). El rastreo pide cada orden de la lista
// sin filtros, y cada combinación de filtros y cada página una vez, con el orden con que llegó primero
// (el de omisión: la lista sin filtros enlaza sus filtros antes que sus órdenes). Que el orden se
// mantenga al filtrar y paginar lo prueban lists.test.mjs y queries.test.mjs.
function claveDelRastreo(ruta) {
  const [camino, consulta = ''] = ruta.split('?');
  if (!/^\/(?:ventas|compras|clientes|proveedores|productos)(?:\.csv)?$/.test(camino)) return ruta;
  const params = new URLSearchParams(consulta);
  if (!['tipo', 'contraparte', 'mes', 'pagina'].some((p) => params.has(p))) return ruta;
  params.delete('orden');
  params.delete('sentido');
  return `${camino}?${params}`;
}
const rastrear = (origen, opciones = {}) => rastrearTodo(origen, { clave: claveDelRastreo, ...opciones });

// Las rutas que muestran datos de la empresa: ni el navegador ni un proxy las guardan.
const CON_DATOS = /^\/(?:(?:ventas|compras|clientes|proveedores|productos|buscar)(?:[/.]|$))?$/;

after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

async function sitioCon(opciones) {
  const sitio = await levantarSitio(opciones);
  abiertos.push(sitio);
  return sitio;
}

// Dos regiones del mismo tipo (dos buscadores, dos <nav>) se distinguen por su nombre: un lector de pantalla
// las lista por nombre, y dos iguales no se saben cuál es cuál (axe: landmark-unique).
function regionesConNombreUnico(html, donde) {
  for (const [que, regiones] of [
    ['buscador', etiquetas(html, 'form').filter((f) => f.role === 'search')],
    ['<nav>', etiquetas(html, 'nav')],
  ]) {
    const nombres = regiones.map((r) => r['aria-label'] ?? r['aria-labelledby'] ?? '');
    assert.equal(new Set(nombres).size, nombres.length, `${donde}: dos regiones ${que} con el mismo nombre (${JSON.stringify(nombres)})`);
  }
}

// Lo que cumple toda respuesta del sitio. `ruta` y `desde` van en el mensaje: dicen dónde mirar.
// `empresa`: la del respaldo importado ({ rut, razon_social }), o null.
function revisar(ruta, pagina, empresa = null) {
  const donde = `${ruta} (enlazada desde ${pagina.desde ?? 'el comienzo'})`;
  assert.ok(pagina.status === 200 || pagina.status === 303, `${donde}: respondió ${pagina.status}`);
  // Una redirección no trae cuerpo: no hay tipo que el navegador pueda adivinar.
  if (pagina.status === 303) return;
  assert.equal(pagina.cabeceras.get('x-content-type-options'), 'nosniff', `${donde}: sin nosniff`);
  // Lo que muestra datos de la empresa no se guarda: por la ruta (las páginas, sus PDF y sus XML) y, para
  // las pantallas que vengan, por el contenido (si nombra a la empresa, es de ella).
  const nombraALaEmpresa = empresa !== null && pagina.html !== null && [empresa.rut, escapar(empresa.razon_social)].some((dato) => pagina.html.includes(dato));
  if (CON_DATOS.test(ruta.split('?')[0]) || nombraALaEmpresa) {
    assert.equal(pagina.cabeceras.get('cache-control'), 'no-store', `${donde}: trae datos de la empresa y no lleva no-store`);
  }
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
  // Todo gráfico se describe; un SVG que no es un gráfico es decorativo y se oculta al lector de pantalla.
  for (const svg of etiquetas(pagina.html, 'svg')) {
    if (svg.role === 'img') assert.ok(svg['aria-label'] || svg['aria-labelledby'], `${donde}: un gráfico sin texto alternativo`);
    else assert.equal(svg['aria-hidden'], 'true', `${donde}: un <svg> que no es gráfico ni decorativo`);
  }
  assert.doesNotMatch(pagina.html, /="[^"]*(?:NaN|Infinity)[^"]*"/, `${donde}: un atributo con NaN o Infinity`);
  for (const crudo of CRUDOS) assert.ok(!pagina.html.includes(crudo), `${donde}: llegó sin escapar ${JSON.stringify(crudo)}`);

  // El marco: «Saltar al contenido» es el primer enlace y lleva al <main>; el buscador funciona sin
  // JavaScript; ui.js llega a toda página, con defer.
  assert.equal(etiquetas(pagina.html, 'a')[0]?.href, '#contenido', `${donde}: el primer enlace no es «Saltar al contenido»`);
  assert.equal(etiquetas(pagina.html, 'main')[0]?.id, 'contenido', `${donde}: el <main> no es el destino de «Saltar al contenido»`);
  const buscador = etiquetas(pagina.html, 'form').find((f) => f.role === 'search');
  assert.ok(buscador && buscador.action === '/buscar' && buscador.method === 'get' && Object.hasOwn(buscador, 'data-buscador'), `${donde}: sin el buscador del encabezado`);
  assert.ok(etiquetas(pagina.html, 'script').some((s) => s.src === '/public/ui.js' && Object.hasOwn(s, 'defer')), `${donde}: sin /public/ui.js con defer`);
  regionesConNombreUnico(pagina.html, donde);
  // Todo campo tiene su etiqueta.
  const etiquetados = new Set(etiquetas(pagina.html, 'label').map((l) => l.for));
  for (const campo of [...etiquetas(pagina.html, 'input'), ...etiquetas(pagina.html, 'select'), ...etiquetas(pagina.html, 'textarea')]) {
    if (campo.type === 'hidden' || campo.type === 'submit') continue;
    assert.ok(etiquetados.has(campo.id) || campo['aria-label'], `${donde}: un campo sin etiqueta (${campo.name ?? campo.id})`);
  }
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
  // Cinco años y más de 50 ventas: las listas tienen más de una página y el filtro de mes, 60 opciones.
  'cinco años de historia': () => respaldoDe('varios_anios'),
  'guías de despacho': () => respaldoDe('con_guias'),
  'el catálogo sin normalizar': () => respaldoDe('catalogo_sin_normalizar'),
  'solo notas de crédito': () => respaldoDe('solo_notas_de_credito'),
};

// El rastreo siguió cada filtro, cada orden y cada página de cada lista, y su CSV.
function revisarQueLlegoATodo(paginas, almacen) {
  const consultas = crearConsultas(almacen);
  for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
    const ruta = `/${libro}`;
    const entera = consultas.listar(libro, {});
    for (const destino of [ruta, `${ruta}.csv`]) assert.ok(paginas.has(destino), `el rastreo no llegó a ${destino}`);
    for (let pagina = 2; pagina <= entera.paginas; pagina++) assert.ok(paginas.has(direccion(ruta, { pagina })), `el rastreo no llegó a la página ${pagina} de ${ruta}`);
    for (const [filtro, opciones] of Object.entries(entera.filtros.opciones)) {
      // Una sola opción no se ofrece en productos ni en las contrapartes: no hay nada que filtrar.
      if (['productos', 'clientes', 'proveedores'].includes(libro) && opciones.length < 2) continue;
      for (const { valor } of opciones) {
        for (const destino of [direccion(ruta, { [filtro]: valor }), direccion(`${ruta}.csv`, { [filtro]: valor })]) assert.ok(paginas.has(destino), `el rastreo no llegó a ${destino}`);
      }
    }
    const ordenes = [...paginas.keys()].filter((r) => r.startsWith(`${ruta}?orden=`) || r.startsWith(`${ruta}?sentido=`));
    assert.ok(entera.total === 0 || ordenes.length >= 3, `el rastreo no siguió los órdenes de ${ruta}: ${ordenes}`);
  }
}

for (const [nombre, zip] of Object.entries(RESPALDOS)) {
  test(`con ${nombre}, toda página que se alcanza desde el inicio cumple las reglas del sitio`, async () => {
    const sitio = await sitioCon({ zip: zip() });
    // También el inicio al volver del recorrido, con el cartel de llegada: nada lo enlaza.
    const paginas = await rastrear(sitio.url, { desde: ['/', '/?llego=1'] });
    const { empresa } = sitio.almacen.resumen();
    for (const [ruta, pagina] of paginas) revisar(ruta, pagina, empresa);

    // El rastreo llegó a todo: las cinco listas, el recorrido y el detalle de cada documento.
    for (const ruta of ['/', '/?llego=1', '/productos', '/clientes', '/proveedores', '/ventas', '/compras', '/recorrido', '/buscar', '/public/app.css', '/marca.css']) {
      assert.ok(paginas.has(ruta), `el rastreo no llegó a ${ruta}`);
    }
    revisarQueLlegoATodo(paginas, sitio.almacen);
    for (const libro of ['ventas', 'compras']) {
      for (const documento of sitio.almacen.leer(libro).items) assert.ok(paginas.has(`/${libro}/${documento.id}`), `el rastreo no llegó a ${libro}/${documento.id}`);
    }
    // Y a la ficha de cada contraparte y cada producto: las del maestro y las que solo nombra un documento.
    const fichas = [
      ...sitio.almacen.leer('clientes').items.map((c) => ['clientes', c.rut]),
      ...sitio.almacen.leer('proveedores').items.map((p) => ['proveedores', p.rut]),
      ...sitio.almacen.leer('ventas').items.map((d) => ['clientes', d.receptor?.rut]),
      ...sitio.almacen.leer('compras').items.map((d) => ['proveedores', d.emisor?.rut]),
      ...sitio.almacen.leer('productos').items.map((p) => ['productos', p.codigo]),
    ];
    for (const [cual, clave] of fichas) {
      const href = hrefDeFicha(cual, clave);
      assert.ok(href, `${cual} ${clave} no tiene ficha`);
      assert.equal(paginas.get(href)?.status, 200, `el rastreo no llegó a la ficha ${href}`);
    }
    // Cada página dice cuál es: no hay dos con el mismo <title>.
    const titulos = [...paginas.values()].filter((p) => p.html !== null).map((p) => textoDe(p.html, 'title'));
    assert.equal(new Set(titulos).size, titulos.length, 'hay dos páginas con el mismo <title>');
  });
}

test('sin datos, cada estado del inicio cumple las reglas del sitio', async () => {
  for (const estado of [null, { fase: 'esperando' }, { fase: 'importando' }, { fase: 'error', detalle: '<script>hostil1()</script>' }]) {
    const sitio = await sitioCon({ zip: null, estado });
    for (const [ruta, pagina] of await rastrear(sitio.url, { desde: ['/', '/?llego=1'] })) revisar(ruta, pagina);
  }
});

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
    for (const [ruta, pagina] of await rastrear(sitio.url)) revisar(ruta, pagina, sitio.almacen.resumen().empresa);
  }
});

test('una marca con HTML en el nombre no llega cruda a ninguna página', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO, marca: { nombre: '<script>hostil1()</script>' } });
  for (const [ruta, pagina] of await rastrear(sitio.url)) revisar(ruta, pagina, sitio.almacen.resumen().empresa);
});

test('una ruta que no existe responde 404 con las mismas cabeceras y la misma forma', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const respuesta = await fetch(`${sitio.url}/no-existe`);
  const html = await respuesta.text();
  assert.equal(respuesta.status, 404);
  assert.equal(respuesta.headers.get('content-security-policy'), CSP);
  assert.equal(enLinea(html), null);
  assert.equal(cuantas(html, 'h1'), 1);
  regionesConNombreUnico(html, '/no-existe');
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
