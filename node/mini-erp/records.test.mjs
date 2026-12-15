// Las fichas (cliente, proveedor, producto) y el documento con su línea de tiempo, por HTTP contra el ERP
// de testing/site.mjs; las claves que no son de una ficha, contando que el disco no se toca; y los gráficos
// mínimos de views/records.mjs con datos raros.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { crearConsultas } from './queries.mjs';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { CLIENTES, CRUDOS, HOSTILES, archivosDelRespaldo, armarRespaldo, descripcionAlAzar, linea } from './testing/backups.mjs';
import { cuantas, enLinea, etiquetas, levantarSitio, textoDe } from './testing/site.mjs';
import { barrasPorMes, claveDeFicha, hrefDeFicha, lineaDePrecios, rutConPuntos } from './views/records.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const abiertos = [];
after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

async function sitioCon(opciones) {
  const sitio = await levantarSitio(opciones);
  abiertos.push(sitio);
  return sitio;
}

const ejemplo = await sitioCon({ zip: EJEMPLO });

async function pedir(ruta, sitio = ejemplo) {
  const respuesta = await fetch(`${sitio.url}${ruta}`, { redirect: 'manual' });
  return { respuesta, html: await respuesta.text() };
}

// Lo que toda página de este archivo cumple: 200, sin guardar, sin nada en línea, un <h1> y un <main>.
async function pagina(ruta, sitio = ejemplo) {
  const { respuesta, html } = await pedir(ruta, sitio);
  assert.equal(respuesta.status, 200, ruta);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store', ruta);
  assert.equal(enLinea(html), null, ruta);
  assert.equal(cuantas(html, 'h1'), 1, ruta);
  assert.equal(cuantas(html, 'main'), 1, ruta);
  return html;
}

const hrefs = (html) => etiquetas(html, 'a').map((a) => a.href);

// ---- Fichas -----------------------------------------------------------------------------------------

test('la ficha de un cliente: cifras, ventas por mes, contacto, sus documentos y lo que le vendes', async () => {
  const html = await pagina('/clientes/22222222-2');
  assert.equal(textoDe(html, 'h1'), 'Constructora Los Robles SpA');
  for (const texto of ['22.222.222-2', 'Construcción de edificios', '$1.031.004', 'Cliente desde', '06-05-2026', '29-09-2026', 'Paula Riquelme', 'compras@losrobles.example', 'Calle Los Aromos 230']) {
    assert.ok(html.includes(texto), texto);
  }
  // Las migas y el menú: la ficha es de la lista de clientes.
  assert.match(html, /<nav class="migas"[\s\S]*?<a href="\/clientes">Clientes<\/a>/);
  assert.match(html, /<a href="\/clientes" aria-current="page"/);
  // El gráfico, con su texto alternativo, sin un alto negativo ni un NaN.
  const svg = etiquetas(html, 'svg').find((s) => s.role === 'img');
  assert.ok(svg && svg['aria-labelledby'], 'el gráfico sin texto alternativo');
  assert.doesNotMatch(html, /NaN|height="-/);
  // Sus cinco documentos, cada uno enlazado; la nota de crédito, en negativo.
  for (const id of ['11111111-1_33_1201', '11111111-1_33_1205', '11111111-1_61_51', '11111111-1_33_1209', '11111111-1_33_1213']) assert.ok(hrefs(html).includes(`/ventas/${id}`), id);
  assert.ok(html.includes('-$61.761'));
  // La condición de la nota de crédito dice qué corrige, no una forma de pago.
  assert.match(html, /<td>Corrige el N° 1205<\/td>/);
  // Sus documentos no se desplazan en su propia caja: con la página, como una lista.
  assert.match(html, /<div class="tabla-caja tabla-caja-lista" tabindex="0" role="region" aria-label="Documentos">/);
  // Lo que le vendes, con enlace a la ficha de cada producto.
  assert.ok(hrefs(html).includes('/productos/PRD-008'));
  // Copiar el RUT: un botón oculto sin JavaScript y la región que anuncia.
  assert.ok(etiquetas(html, 'button').some((b) => b['data-copiar'] === '22222222-2' && Object.hasOwn(b, 'hidden')));
  assert.equal(etiquetas(html, 'p').filter((p) => Object.hasOwn(p, 'data-anuncio') && p['aria-live'] === 'polite').length, 1);
});

test('la ficha de un proveedor agrupa sus líneas por nombre y enlaza sus compras', async () => {
  const html = await pagina('/proveedores/77777777-7');
  assert.equal(textoDe(html, 'h1'), 'Distribuidora Ferretera Los Andes Ltda.');
  assert.ok(html.includes('Total comprado'));
  assert.ok(hrefs(html).includes('/compras/77777777-7_33_8812'));
  assert.ok(html.includes('Martillo carpintero 16 oz'));
  assert.match(html, /<a href="\/proveedores" aria-current="page"/);
});

test('la ficha de un producto: precios, la línea de precios, sus otros nombres, quién lo compra y sus movimientos', async () => {
  const html = await pagina('/productos/PRD-008');
  assert.equal(textoDe(html, 'h1'), 'Cemento 25 kg');
  for (const texto of ['PRD-008', 'se vende por SAC', '$5.390', '$5.190 · $5.390', '140 SAC', '$740.600', 'CEMENTO SACO 25KG', 'También aparece como']) assert.ok(html.includes(texto), texto);
  // Los otros nombres, sin repetir el del producto ni decir de dónde salieron.
  const otros = /<ul class="ficha-alias">([\s\S]*?)<\/ul>/.exec(html)[1];
  assert.ok(!otros.includes('<li>Cemento 25 kg</li>'));
  assert.doesNotMatch(html, /respaldo|unió/);
  // La línea de precios: tres ventas, tres puntos, con su descripción.
  const grafico = /<figure class="ficha-grafico">([\s\S]*?)<\/figure>/.exec(html)[1];
  assert.equal(cuantas(grafico, 'circle'), 3);
  assert.equal(cuantas(grafico, 'polyline'), 1);
  assert.doesNotMatch(html, /NaN/);
  // Quién lo compra y los movimientos, enlazados; la devolución resta.
  assert.ok(hrefs(html).includes('/clientes/22222222-2'));
  assert.ok(hrefs(html).includes('/ventas/11111111-1_61_51'));
  assert.match(html, /<td class="num">-10<\/td>/);
  assert.ok(etiquetas(html, 'button').some((b) => b['data-copiar'] === 'PRD-008'));
});

test('con el catálogo sin normalizar, la ficha no dice que unió nombres', async () => {
  const sitio = await sitioCon({ zip: armarRespaldo({ catalogo: 'sin_normalizar', ventas: [{ folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 2, 5290)] }] }) });
  const html = await pagina('/productos/PRD-0001', sitio);
  assert.ok(!html.includes('unió estos nombres'));
});

test('la ficha muestra los otros contactos y correos como los trae el respaldo: objetos con nombre y email', async () => {
  // El generador del respaldo (extract.py, _historial) arma cada uno como { nombre | email, ultimo_documento }.
  const archivos = archivosDelRespaldo({ ventas: [{ folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 1, 5290)] }] });
  const ruta = Object.keys(archivos).find((nombre) => nombre.endsWith('/clientes.json'));
  const clientes = JSON.parse(strFromU8(archivos[ruta]));
  clientes.items[0].otros_contactos = [{ nombre: 'Luis Rojas', ultimo_documento: '2026-05-02' }, { nombre: HOSTILES.etiqueta, ultimo_documento: '2026-04-01' }];
  clientes.items[0].otros_emails = [{ email: 'luis@robles.example', ultimo_documento: '2026-05-02' }, 'suelto@robles.example', 7, null];
  archivos[ruta] = strToU8(JSON.stringify(clientes));
  const html = await pagina(hrefDeFicha('clientes', CLIENTES[0].rut), await sitioCon({ zip: Buffer.from(zipSync(archivos)) }));
  assert.match(html, /<dt>Otros contactos<\/dt><dd>Luis Rojas · /);
  assert.match(html, /<dt>Otros correos<\/dt><dd>luis@robles\.example · suelto@robles\.example<\/dd>/);
  for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), crudo);
  assert.doesNotMatch(html, /\[object Object\]/);
});

test('la ficha de un producto vendido en pesos y en dólares dice cada precio en su moneda', async () => {
  // El generador anota en productos.json las monedas ordenadas (['CAD', 'CLP'] si se vendió en las dos):
  // la primera no es la de cada venta. Un movimiento en dólares no se lee en pesos, y la línea de precios
  // (solo ventas en pesos) no se lee en la otra moneda.
  const archivos = archivosDelRespaldo({ ventas: [
    { folio: 1, fecha: '2026-05-02', contraparte: CLIENTES[0], lineas: [linea('Martillo', 2, 9490, { codigo: 'MAR-1' })] },
    { tipo: 110, folio: 2, fecha: '2026-05-03', moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo', 100, 12.5, { codigo: 'MAR-1' })] },
  ] });
  const ruta = Object.keys(archivos).find((nombre) => nombre.endsWith('/productos.json'));
  const productos = JSON.parse(strFromU8(archivos[ruta]));
  productos.items[0].monedas = ['CAD', 'CLP'];
  archivos[ruta] = strToU8(JSON.stringify(productos));
  const sitio = await sitioCon({ zip: Buffer.from(zipSync(archivos)) });
  const html = await pagina('/productos/MAR-1', sitio);
  const movimientos = /id="ficha-movimientos"[\s\S]*?<\/tbody>/.exec(html)[0];
  assert.match(movimientos, /<td class="num">USD 12,5<\/td>/, 'el precio de la venta en dólares, en dólares');
  assert.match(movimientos, /<td class="num">\$9\.490<\/td>/, 'el precio de la venta en pesos, en pesos');
  assert.doesNotMatch(movimientos, /\$12,5/);
  const precios = /id="ficha-precios"[\s\S]*?<\/section>/.exec(html)[0];
  assert.match(precios, /\$9\.490/);
  assert.doesNotMatch(precios, /CAD|USD/, 'la línea de precios es solo de ventas en pesos');
});

test('la ficha cuenta los documentos que no entran en el total, no su monto', async () => {
  // Una factura de exportación de USD 1.250 y su nota de crédito de USD 50: dos documentos fuera, que
  // suman USD 1.200. La ficha dice «2 documentos», nunca «1.200».
  const dos = await sitioCon({ zip: armarRespaldo({ ventas: [
    { folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 10, 5290)] },
    { tipo: 110, folio: 2, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 100, 12.5)] },
    { tipo: 112, folio: 3, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 4, 12.5)] },
  ] }) });
  const conDos = await pagina(hrefDeFicha('clientes', CLIENTES[1].rut), dos);
  assert.match(conDos, /<p class="tenue ficha-nota">2 documentos no entran en el total: están en otra moneda o no son una venta/);
  assert.doesNotMatch(conDos, /1\.200 documentos/);

  // Una factura y una nota de crédito por lo mismo, en dólares: el monto fuera es cero, y los dos
  // documentos se cuentan igual.
  const cero = await sitioCon({ zip: armarRespaldo({ ventas: [
    { tipo: 110, folio: 2, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 4, 12.5)] },
    { tipo: 112, folio: 3, moneda: 'USD', contraparte: CLIENTES[1], lineas: [linea('Martillo carpintero 16 oz', 4, 12.5)] },
  ] }) });
  assert.match(await pagina(hrefDeFicha('clientes', CLIENTES[1].rut), cero), /2 documentos no entran en el total/);

  // Sin documentos fuera, no hay nota.
  assert.doesNotMatch(await pagina('/clientes/22222222-2'), /ficha-nota/);
});

test('una ficha con muchos documentos se pagina: 50 por página, la página fuera de rango se corrige', async () => {
  const sitio = await sitioCon({ zip: armarRespaldo(descripcionAlAzar(11, { documentos: 300 })) });
  const rut = CLIENTES[0].rut;
  const primera = await pagina(`/clientes/${rut}`, sitio);
  const enlaces = etiquetas(primera, 'a').filter((a) => a.rel === 'next');
  assert.equal(enlaces.length, 1);
  assert.equal(enlaces[0].href, `/clientes/${rut}?pagina=2#documentos`);
  const documentos = (html) => hrefs(html).filter((h) => /^\/ventas\/\d/.test(h)).length;
  assert.equal(documentos(primera), 50);
  const segunda = await pagina(`/clientes/${rut}?pagina=2`, sitio);
  assert.match(textoDe(segunda, 'title'), /página 2/);
  // La anterior a la segunda es la ficha misma: una sola dirección por página.
  assert.equal(etiquetas(segunda, 'a').find((a) => a.rel === 'prev').href, `/clientes/${rut}#documentos`);
  const ultima = await pagina(`/clientes/${rut}?pagina=99999`, sitio);
  assert.equal(etiquetas(ultima, 'a').filter((a) => a.rel === 'next').length, 0);
  assert.ok(documentos(ultima) > 0);
  // Los movimientos del producto también.
  const producto = await pagina('/productos/PRD-001', sitio);
  assert.ok(etiquetas(producto, 'a').some((a) => a.rel === 'next' && a.href === '/productos/PRD-001?pagina=2#movimientos'));
});

// Cuenta lo que el proceso abre del disco mientras corre `hacer`, y lo que se le pide al almacén.
async function sinTocarElDisco(sitio, hacer) {
  const nombres = ['readFileSync', 'openSync', 'readdirSync', 'existsSync', 'statSync'];
  const originales = Object.fromEntries(nombres.map((n) => [n, fs[n]]));
  const delAlmacen = ['leer', 'documento', 'archivo'];
  const originalesDelAlmacen = Object.fromEntries(delAlmacen.map((n) => [n, sitio.almacen[n]]));
  const vistos = [];
  for (const n of nombres) fs[n] = (...args) => (vistos.push(`${n} ${args[0]}`), originales[n](...args));
  for (const n of delAlmacen) sitio.almacen[n] = (...args) => (vistos.push(`almacen.${n}`), originalesDelAlmacen[n](...args));
  syncBuiltinESMExports();
  try {
    await hacer();
  } finally {
    Object.assign(fs, originales);
    Object.assign(sitio.almacen, originalesDelAlmacen);
    syncBuiltinESMExports();
  }
  return vistos;
}

test('la guarda del disco ve una lectura de verdad', async () => {
  const vistos = await sinTocarElDisco(ejemplo, async () => {
    fs.readFileSync(new URL(import.meta.url));
  });
  assert.ok(vistos.some((v) => v.startsWith('readFileSync ')), 'no vio la lectura');
});

test('una clave que no es de una ficha es 404 sin tocar el disco: inexistente, de la otra lista, con /, .. o %2F', async () => {
  // El índice ya armado (lo arma la primera ficha): desde ahí, una ficha no abre ningún archivo.
  await pagina('/clientes/22222222-2');
  const rutas = [
    '/clientes/99999998-6',
    '/clientes/77777777-7',
    '/proveedores/22222222-2',
    '/productos/22222222-2',
    '/clientes/PRD-008',
    '/productos/PRD-999',
    '/clientes/..%2F..%2Fserver.mjs',
    '/clientes/%2e%2e%2fstore.mjs',
    '/productos/..%2F..%2Fpackage.json',
    '/productos/PRD-008%2F..',
    '/productos/PRD-008/',
    '/productos/PRD-008/xml',
    '/productos/%00',
    '/productos/%E0%A4%A',
    '/proveedores/77777777-7%2F',
    '/productos/..%5C..%5Cserver.mjs',
    '/clientes/22.222.222-2..',
  ];
  const respuestas = [];
  const vistos = await sinTocarElDisco(ejemplo, async () => {
    for (const ruta of rutas) {
      const respuesta = await fetch(`${ejemplo.url}${ruta}`, { redirect: 'manual' });
      respuestas.push([ruta, respuesta.status, await respuesta.text()]);
    }
  });
  // (Un .. suelto, /clientes/.., lo resuelve el cliente antes de pedir: llega como /, que no es una ficha.)
  for (const [ruta, status, html] of respuestas) {
    assert.equal(status, 404, ruta);
    assert.equal(enLinea(html), null, ruta);
  }
  assert.deepEqual(vistos, [], 'una ficha inexistente tocó el disco o el almacén');
});

test('una clave mal formada es 404 aunque el índice no esté armado, y tampoco toca el disco', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const vistos = await sinTocarElDisco(sitio, async () => {
    for (const ruta of ['/clientes/..%2F..%2Fserver.mjs', '/productos/a%2Fb', '/clientes/no-es-un-rut', '/productos/%00']) {
      assert.equal((await fetch(`${sitio.url}${ruta}`)).status, 404, ruta);
    }
  });
  assert.deepEqual(vistos, []);
});

test('sin datos importados, una ficha es 404', async () => {
  const sitio = await sitioCon({ zip: null });
  for (const ruta of ['/clientes/22222222-2', '/productos/PRD-008']) assert.equal((await fetch(`${sitio.url}${ruta}`)).status, 404, ruta);
});

test('la k del RUT se acepta en minúscula; con puntos, no: la dirección de una ficha es una', async () => {
  assert.equal(claveDeFicha('clientes', '12345678-k'), '12345678-K');
  assert.equal(claveDeFicha('clientes', '22.222.222-2'), null);
  assert.equal(claveDeFicha('otra', '22222222-2'), null);
  assert.equal(claveDeFicha('productos', 'a/b'), null);
  assert.equal(claveDeFicha('productos', 'a\\b'), null);
  assert.equal(claveDeFicha('productos', 'x..y'), null);
  assert.equal(claveDeFicha('productos', ''), null);
  assert.equal(claveDeFicha('productos', 'x'.repeat(201)), null);
  assert.equal(claveDeFicha('productos', 7), null);
  assert.equal(hrefDeFicha('productos', 'PRD #1?&ñ'), '/productos/PRD%20%231%3F%26%C3%B1');
  assert.equal(hrefDeFicha('clientes', 'no'), null);
  assert.equal(rutConPuntos('12345678-k'), '12.345.678-K');
  assert.equal(rutConPuntos('raro'), 'raro');
});

test('un código de producto con comillas, HTML o espacios tiene su ficha y sale escapado; uno con / no se enlaza', async () => {
  const codigos = [HOSTILES.atributo, HOSTILES.comilla, 'PRD 1 #?&ñ', 'A/B'];
  const sitio = await sitioCon({
    zip: armarRespaldo({ ventas: codigos.map((codigo, i) => ({ folio: i + 1, contraparte: CLIENTES[0], lineas: [linea(`Artículo ${i}`, 1, 1000, { codigo })] })) }),
  });
  const lista = await pagina('/productos', sitio);
  for (const codigo of codigos.slice(0, 3)) {
    const href = hrefDeFicha('productos', codigo);
    assert.ok(hrefs(lista).includes(href), codigo);
    const html = await pagina(href, sitio);
    for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), crudo);
    assert.ok(etiquetas(html, 'button').some((b) => b['data-copiar'] === codigo));
  }
  assert.ok(!hrefs(lista).some((h) => h.startsWith('/productos/A')));
  assert.ok(lista.includes('Artículo 3'));

  // Lo más vendido del inicio usa la misma dirección: los tres primeros enlazan a su ficha y el de / no.
  const inicio = await pagina('/', sitio);
  for (const codigo of codigos.slice(0, 3)) assert.ok(hrefs(inicio).includes(hrefDeFicha('productos', codigo)), codigo);
  assert.ok(!hrefs(inicio).some((h) => h.startsWith('/productos/A')));
  assert.ok(inicio.includes('Artículo 3'));

  // El buscador también: encuentra el de /, sin enlace, y todo lo que enlaza abre (ningún 404).
  const json = await (await fetch(`${sitio.url}/buscar?q=${encodeURIComponent('artículo')}&formato=json`)).json();
  const productos = json.grupos.find((g) => g.grupo === 'productos').resultados;
  assert.equal(productos.length, 4);
  assert.equal(productos.find((r) => r.texto === 'Artículo 3').href, null);
  for (const r of json.grupos.flatMap((g) => g.resultados).filter((r) => r.href !== null)) {
    assert.equal((await fetch(`${sitio.url}${r.href}`)).status, 200, r.href);
  }
  const buscar = await pagina(`/buscar?q=${encodeURIComponent('artículo')}`, sitio);
  assert.ok(buscar.replace(/<\/?mark>/g, '').includes('Artículo 3'));
  assert.ok(!hrefs(buscar).some((h) => h.startsWith('/productos/A')));
  for (const href of hrefs(buscar).filter((h) => h.startsWith('/productos/'))) assert.equal((await fetch(`${sitio.url}${href}`)).status, 200, href);
});

test('las listas enlazan cada contraparte y cada producto a su ficha', async () => {
  const clientes = await pagina('/clientes');
  for (const rut of ['22222222-2', '33333333-3']) assert.ok(hrefs(clientes).includes(`/clientes/${rut}`), rut);
  assert.ok(hrefs(await pagina('/proveedores')).includes('/proveedores/77777777-7'));
  assert.ok(hrefs(await pagina('/productos')).includes('/productos/SRV-001'));
  assert.ok(hrefs(await pagina('/ventas')).includes('/clientes/22222222-2'));
  assert.ok(hrefs(await pagina('/compras')).includes('/proveedores/77777777-7'));
  // La fila entera es el enlace, con el enlace de verdad adentro.
  assert.match(clientes, /<tr class="fila-enlace">[\s\S]*?<a class="estirar" href="\/clientes\//);
});

// ---- Documento -------------------------------------------------------------------------------------

test('el documento: el PDF primero, la línea de tiempo y las referencias en los dos sentidos, enlazadas', async () => {
  const html = await pagina('/ventas/11111111-1_33_1205');
  // El PDF va antes que las partes y el detalle.
  assert.ok(html.indexOf('<iframe') < html.indexOf('class="partes"'));
  assert.ok(html.indexOf('<iframe') < html.indexOf('<table'));
  // La línea de tiempo: emitida, la nota de crédito y el vencimiento, en orden, sin decir si se pagó.
  const tiempo = /<ol class="linea-de-tiempo">([\s\S]*?)<\/ol>/.exec(html)[1];
  const emitida = tiempo.indexOf('Emitida a Constructora Los Robles SpA');
  const nota = tiempo.indexOf('href="/ventas/11111111-1_61_51"');
  const vence = tiempo.indexOf('Vencimiento');
  assert.ok(emitida >= 0 && nota > emitida && vence > nota, 'el orden de la línea de tiempo');
  assert.doesNotMatch(tiempo, /respaldo/);
  assert.doesNotMatch(html, /\bpagad[oa]\b|por cobrar|utilidad/i);
  assert.ok(html.includes('Con nota de crédito'));
  assert.ok(html.includes('Se refieren a este'));
  // Lo que el ERP reconoce: el cliente y el producto de cada línea, con sus fichas.
  assert.ok(hrefs(html).includes('/clientes/22222222-2'));
  assert.ok(hrefs(html).includes('/productos/PRD-008'));
  assert.ok(hrefs(html).includes('/productos/PRD-009'));

  // Y desde la nota de crédito, el camino de vuelta.
  const desdeLaNota = await pagina('/ventas/11111111-1_61_51');
  assert.ok(hrefs(desdeLaNota).includes('/ventas/11111111-1_33_1205'));
  assert.ok(desdeLaNota.includes('Devolución de 10 sacos'));
});

test('el XML va plegado y cerrado; copiar el folio y el RUT con su región que anuncia', async () => {
  const html = await pagina('/ventas/11111111-1_33_1201');
  const plegado = etiquetas(html, 'details').find((d) => d.class === 'xml-plegado');
  assert.ok(plegado, 'sin el <details> del XML');
  assert.ok(!Object.hasOwn(plegado, 'open'), 'el XML viene abierto');
  assert.match(html, /<details class="xml-plegado">\s*<summary>[\s\S]*?<\/summary>\s*<pre class="xml"><code>&lt;\?xml/);
  const copiar = etiquetas(html, 'button').filter((b) => Object.hasOwn(b, 'data-copiar'));
  // Junto al dato que copian: el RUT en la línea de arriba, el folio junto a la fecha.
  assert.deepEqual(copiar.map((b) => b['data-copiar']), ['22222222-2', '1201']);
  assert.ok(copiar.every((b) => Object.hasOwn(b, 'hidden') && b.type === 'button'));
  assert.equal(etiquetas(html, 'p').filter((p) => Object.hasOwn(p, 'data-anuncio')).length, 1);
});

test('una referencia a un folio que no está se nombra sin enlace', async () => {
  const sitio = await sitioCon({
    zip: armarRespaldo({ ventas: [{ tipo: 61, folio: 7, contraparte: CLIENTES[1], lineas: [linea('Martillo', 1, 9490)], referencias: [{ tipo_doc: '33', folio: '99999', fecha: '2020-01-01', codigo: 1, razon: 'Anula' }] }] }),
  });
  const html = await pagina(`/ventas/11111111-1_61_7`, sitio);
  assert.ok(html.includes('Factura N° 99999'));
  assert.ok(html.includes('(no registrado)'));
  assert.ok(!hrefs(html).some((h) => h.includes('99999')));
});

test('en una compra, «lo compras a… y lo vendes a…» solo con las líneas que calzan exacto con el catálogo', async () => {
  const html = await pagina('/compras/77777777-7_33_8812');
  const bloque = /<ul class="compra-venta">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  assert.ok(bloque, 'sin el bloque');
  assert.ok(bloque.includes('Martillo carpintero 16 oz') && bloque.includes('$5.400') && bloque.includes('$9.490'));
  assert.ok(bloque.includes('Taladro percutor 650 W') && bloque.includes('$31.000') && bloque.includes('$47.990'));
  assert.ok(hrefs(bloque).includes('/productos/PRD-001'));
  assert.doesNotMatch(html, /margen|utilidad|ganancia/i);
  assert.ok(hrefs(html).includes('/proveedores/77777777-7'));

  // «Candado bronce 40 mm» no es «Candado bronce 40mm» (el alias): solo entra la cinta métrica.
  const otra = /<ul class="compra-venta">([\s\S]*?)<\/ul>/.exec(await pagina('/compras/77777777-7_33_8907'))[1];
  assert.ok(otra.includes('Cinta métrica 5 m'));
  assert.ok(!otra.includes('Candado'));
  // Ningún nombre calza: no hay bloque.
  assert.ok(!(await pagina('/compras/99999999-9_33_20455')).includes('compra-venta'));
});

test('las consultas del documento: la contraparte y el producto de cada línea, exacto y sin ambigüedad', async () => {
  const sitio = await sitioCon({
    zip: armarRespaldo({
      ventas: [
        { folio: 1, contraparte: CLIENTES[0], lineas: [linea('Cemento', 1, 5000, { codigo: 'A' })] },
        { folio: 2, contraparte: CLIENTES[0], lineas: [linea('Arena', 1, 3000, { codigo: 'B', producto: 'Arena' }), linea('Cemento', 1, 5000, { codigo: 'C', producto: 'Otro cemento' })] },
      ],
      compras: [{ folio: 9, contraparte: { rut: '77777777-7', razon_social: 'Proveedor' }, lineas: [linea('Cemento', 1, 3000), linea('Arena', 1, 1000), linea('arena', 1, 1000)] }],
    }),
  });
  const consultas = crearConsultas(sitio.almacen);
  const compra = consultas.documento('compras', '77777777-7_33_9');
  // «Cemento» es nombre de dos productos (A y el alias de C): ambiguo, no se reconoce. «arena» no es «Arena».
  assert.deepEqual(compra.lineas.map((l) => l.producto?.codigo ?? null), [null, 'B', null]);
  assert.equal(compra.contraparte.cual, 'proveedores');
  assert.equal(compra.contraparte.documentos, 1);
  const venta = consultas.documento('ventas', '11111111-1_33_2');
  assert.deepEqual(venta.lineas.map((l) => l.producto.codigo), ['B', 'C']);
  assert.equal(consultas.listar('ventas').filas[0].totalConSigno, consultas.listar('ventas').filas[0].total);
});

// ---- Gráficos ---------------------------------------------------------------------------------------

test('las barras por mes con datos raros: nunca un NaN ni un alto negativo, siempre con texto alternativo', () => {
  const casos = [
    [],
    [{ mes: '2026-05', monto: 1000 }],
    [{ mes: '2026-05', monto: 0 }, { mes: '2026-06', monto: 0 }],
    [{ mes: '2026-05', monto: 5 }, { mes: '2026-06', monto: 5 }],
    [{ mes: '2026-05', monto: -500 }, { mes: '2026-06', monto: 100 }],
    [{ mes: '2026-05', monto: Number.MAX_SAFE_INTEGER }, { mes: '2026-06', monto: 1 }],
    [{ mes: 'raro', monto: NaN }, { mes: null, monto: Infinity }, { mes: '2026-13', monto: '7' }],
    null,
  ];
  for (const datos of casos) {
    const svg = barrasPorMes(datos, { titulo: 'Ventas por mes', id: 'g' });
    assert.doesNotMatch(svg, /NaN|Infinity|="-/, JSON.stringify(datos));
    assert.match(svg, /role="img" aria-labelledby="g-titulo g-desc"/);
    assert.match(svg, /<title id="g-titulo">Ventas por mes<\/title>/);
    assert.match(svg, /<desc id="g-desc">[^<]+<\/desc>/);
    for (const rect of etiquetas(svg, 'rect')) assert.ok(Number(rect.height) >= 0 && Number(rect.height) <= 120, rect.height);
  }
  // El mayor llena el alto; un valor chico pero positivo se ve.
  const alturas = etiquetas(barrasPorMes([{ mes: '2026-05', monto: 1_000_000 }, { mes: '2026-06', monto: 1 }], { titulo: 't', id: 'g' }), 'rect').map((r) => Number(r.height));
  assert.deepEqual(alturas, [120, 2]);
  assert.match(barrasPorMes([{ mes: '2026-05', monto: -500 }], { titulo: 't', id: 'g' }), /-\$500/);
});

test('la línea de precios con datos raros: vacía, un punto, todos iguales y enormes', () => {
  const casos = [[], [{ fecha: '2026-05-01', precio: 5290 }], [{ fecha: 'a', precio: 10 }, { fecha: 'b', precio: 10 }], [{ precio: 1 }, { precio: 1e15 }], [{ precio: NaN }, { precio: null }], undefined];
  for (const datos of casos) {
    const svg = lineaDePrecios(datos, { titulo: 'Precios', id: 'p' });
    assert.doesNotMatch(svg, /NaN|Infinity/, JSON.stringify(datos));
    assert.match(svg, /<desc id="p-desc">[^<]+<\/desc>/);
    for (const punto of etiquetas(svg, 'circle')) {
      assert.ok(Number(punto.cx) >= 0 && Number(punto.cx) <= 560 && Number(punto.cy) >= 0 && Number(punto.cy) <= 140, JSON.stringify(punto));
    }
  }
  // Un solo precio: un punto al medio y sin línea.
  const uno = lineaDePrecios([{ fecha: '2026-05-01', precio: 5290 }], { titulo: 't', id: 'p' });
  assert.equal(cuantas(uno, 'polyline'), 0);
  assert.deepEqual(etiquetas(uno, 'circle').map((c) => [c.cx, c.cy]), [['280', '70']]);
  // Con un texto hostil en la fecha, sale escapado.
  assert.ok(!lineaDePrecios([{ fecha: HOSTILES.etiqueta, precio: 1 }], { titulo: HOSTILES.atributo, id: 'p' }).includes('<script>'));
});

// El recorrido accesibilidad (e2e/) lo encontró en un teléfono: una caja que se corre de lado sin nada enfocable
// adentro no se puede leer con el teclado. Cada caja de tabla de las fichas y el detalle del documento reciben el
// foco y tienen nombre.
test('las tablas de las fichas y el detalle del documento se pueden desplazar con el teclado', async () => {
  const proveedor = (await pagina('/proveedores')).match(/href="(\/proveedores\/[^"]+)"/)[1];
  const producto = (await pagina('/productos')).match(/href="(\/productos\/[^"]+)"/)[1];
  for (const ruta of ['/clientes/22222222-2', proveedor, producto, '/ventas/11111111-1_33_1205']) {
    const cajas = etiquetas(await pagina(ruta), 'div').filter((d) => /\btabla-(?:caja|marco)\b/.test(d.class ?? ''));
    assert.ok(cajas.length > 0, ruta);
    for (const caja of cajas) {
      assert.equal(caja.tabindex, '0', `${ruta}: ${caja.class}`);
      assert.equal(caja.role, 'region', `${ruta}: ${caja.class}`);
      assert.ok(caja['aria-label'], `${ruta}: ${caja.class} sin nombre`);
    }
  }
});
