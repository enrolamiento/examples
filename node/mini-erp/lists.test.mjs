// Las listas completas y el buscador, por HTTP: paginadas de a 50, filtros con su conteo (el tipo como
// enlaces; la contraparte y el mes en un desplegable de enlaces), orden por columna, el pie con la suma de lo filtrado, el CSV con los mismos filtros y /buscar
// como página y como JSON. Con el ERP de testing/site.mjs, en este mismo proceso.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BOM } from './csv.mjs';
import { crearConsultas } from './queries.mjs';
import { CLIENTES, CRUDOS, PROVEEDORES, armarRespaldo, linea, respaldoDe } from './testing/backups.mjs';
import { etiquetas, levantarSitio, sinEntidades, textoDe } from './testing/site.mjs';
import { direccion } from './views/lists.mjs';
import { conMarca } from './views/search.mjs';
import { paginaProductos } from './views.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const abiertos = [];
after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

// Un sitio por respaldo, levantado una vez para todas las pruebas que lo usan.
const sitios = new Map();
function sitioCon(nombre, zip) {
  if (!sitios.has(nombre)) {
    sitios.set(
      nombre,
      levantarSitio({ zip: zip() }).then((sitio) => (abiertos.push(sitio), sitio)),
    );
  }
  return sitios.get(nombre);
}
const ejemplo = () => sitioCon('ejemplo', () => EJEMPLO);
const variosAnios = () => sitioCon('varios_anios', () => respaldoDe('varios_anios'));

async function pedir(sitio, ruta) {
  const respuesta = await fetch(`${sitio.url}${ruta}`, { redirect: 'manual' });
  // Con el BOM: text() lo quitaría, y el CSV tiene que traerlo para Excel.
  const cuerpo = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await respuesta.arrayBuffer());
  return { respuesta, cuerpo };
}

// Las filas del cuerpo de la tabla.
const filasDe = (html) => (/<tbody>([\s\S]*?)<\/tbody>/.exec(html)?.[1].match(/<tr[\s>]/g) ?? []).length;
// Los enlaces con aria-current="true" de un grupo de filtros (por el id de su título).
const elegidas = (html, filtro) => {
  const grupo = new RegExp(`aria-labelledby="filtro-${filtro}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
  return etiquetas(grupo, 'a').filter((a) => a['aria-current'] === 'true');
};

// Los enlaces de un filtro (por el id de su título), con su texto y su conteo.
const opcionesDe = (html, filtro) => {
  const grupo = new RegExp(`aria-labelledby="filtro-${filtro}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
  return [...grupo.matchAll(/<a class="filtro-opcion" href="([^"]*)"[^>]*><span class="filtro-texto">([^<]*)<\/span><span class="filtro-cuenta"><span class="solo-lectores">, <\/span>([\d.]+)/g)].map(
    ([, href, texto, n]) => ({ href: sinEntidades(href), texto: sinEntidades(texto), cuantos: Number(n.replaceAll('.', '')) }),
  );
};
// Lo que muestra cerrado el botón de un desplegable.
const valorDe = (html, filtro) => {
  const grupo = new RegExp(`aria-labelledby="filtro-${filtro}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
  return sinEntidades(/<span class="desplegable-valor"[^>]*>([^<]*)</.exec(grupo)?.[1] ?? '');
};

// Un lector CSV mínimo (RFC 4180 con ';' y CRLF), lo justo para leer de vuelta lo que escribe csv.mjs.
function leerCsv(texto) {
  assert.ok(texto.startsWith(BOM), 'el CSV empieza con el BOM');
  const filas = [];
  let fila = [];
  let celda = '';
  let entreComillas = false;
  for (let i = BOM.length; i < texto.length; i += 1) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') (celda += '"'), (i += 1);
      else if (c === '"') entreComillas = false;
      else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ';') fila.push(celda), (celda = '');
    else if (c === '\r' && texto[i + 1] === '\n') fila.push(celda), filas.push(fila), (fila = []), (celda = ''), (i += 1);
    else celda += c;
  }
  return filas;
}

// --- Paginación --------------------------------------------------------------------------------------

test('una lista trae 50 filas por página, con Anterior y Siguiente como enlaces', async () => {
  const sitio = await variosAnios();
  const consultas = crearConsultas(sitio.almacen);
  const entera = consultas.listar('ventas', {});
  assert.ok(entera.paginas >= 2, 'el caso tiene más de una página de ventas');

  const primera = (await pedir(sitio, '/ventas')).cuerpo;
  assert.equal(filasDe(primera), 50);
  const siguiente = etiquetas(primera, 'a').find((a) => a.rel === 'next');
  assert.equal(siguiente.href, '/ventas?pagina=2');
  assert.ok(!etiquetas(primera, 'a').some((a) => a.rel === 'prev'), 'la primera página no tiene Anterior');
  assert.match(primera, /<span class="boton boton-chico" aria-disabled="true">Anterior<\/span>/);
  assert.match(sinEntidades(primera), new RegExp(`1–50 de ${entera.total} documentos · página 1 de ${entera.paginas}`));

  const ultima = (await pedir(sitio, `/ventas?pagina=${entera.paginas}`)).cuerpo;
  assert.equal(filasDe(ultima), entera.total - 50 * (entera.paginas - 1));
  assert.equal(etiquetas(ultima, 'a').find((a) => a.rel === 'prev').href, entera.paginas === 2 ? '/ventas' : `/ventas?pagina=${entera.paginas - 1}`);
  assert.match(textoDe(ultima, 'title'), new RegExp(`página ${entera.paginas} de ${entera.paginas}`));
});

test('una página inválida se corrige a la más cercana, nunca es un error', async () => {
  const sitio = await variosAnios();
  const { paginas } = crearConsultas(sitio.almacen).listar('ventas', {});
  for (const [pagina, esperada] of [['0', 1], ['-3', 1], ['1.6', 2], ['abc', 1], ['99999999999999999999', paginas], ['', 1], ['%00', 1]]) {
    const { respuesta, cuerpo } = await pedir(sitio, `/ventas?pagina=${pagina}`);
    assert.equal(respuesta.status, 200, pagina);
    assert.match(sinEntidades(cuerpo), new RegExp(`página ${esperada} de ${paginas}`), pagina);
  }
});

// --- Filtros -----------------------------------------------------------------------------------------

test('el tipo de documento es una fila de enlaces; la contraparte y el mes, desplegables de enlaces; con su conteo y lo elegido marcado', async () => {
  const sitio = await ejemplo();
  const sinFiltros = (await pedir(sitio, '/ventas')).cuerpo;
  assert.ok(!sinFiltros.includes('Quitar filtros'));
  // Sin filtros, lo elegido es «Todos» en cada filtro.
  for (const filtro of ['tipo', 'contraparte', 'mes']) assert.deepEqual(elegidas(sinFiltros, filtro).map((a) => a.href), ['/ventas'], filtro);
  // La contraparte y el mes van en un <details> (no un <select>: el de WebKit choca con la CSP), con su
  // título, y cerrados muestran lo elegido. Cada opción dice cuántos documentos trae y suman el total.
  assert.ok(!/<select\b/.test(sinFiltros), 'sin <select>');
  for (const [filtro, rotulo] of [['contraparte', 'Cliente'], ['mes', 'Mes']]) {
    assert.match(sinFiltros, new RegExp(`<h2 class="filtro-titulo" id="filtro-${filtro}">${rotulo}</h2>\\s*<details class="desplegable" data-desplegable>`));
    assert.equal(valorDe(sinFiltros, filtro), 'Todos');
    const opciones = opcionesDe(sinFiltros, filtro);
    assert.equal(opciones[0].texto, 'Todos');
    assert.equal(opciones[0].cuantos, 20, '«Todos» cuenta las 20 ventas');
    assert.equal(opciones.slice(1).reduce((suma, o) => suma + o.cuantos, 0), 20);
  }
  assert.ok(opcionesDe(sinFiltros, 'contraparte').some((o) => o.href === '/ventas?contraparte=22222222-2' && o.texto === 'Constructora Los Robles SpA'));

  const nota = etiquetas(sinFiltros, 'a').find((a) => a.href === '/ventas?tipo=61');
  assert.ok(nota, 'hay un enlace para filtrar las notas de crédito');
  const filtrada = (await pedir(sitio, '/ventas?tipo=61')).cuerpo;
  assert.equal(filasDe(filtrada), 3);
  assert.deepEqual(elegidas(filtrada, 'tipo').map((a) => a.href), ['/ventas?tipo=61']);
  assert.match(sinEntidades(filtrada), /Nota de Crédito Electrónica<\/span><span class="filtro-cuenta"><span class="solo-lectores">, <\/span>3</);
  const quitar = etiquetas(filtrada, 'a').find((a) => a.class?.includes('filtro-quitar'));
  assert.equal(quitar.href, '/ventas');
  // Los otros filtros cuentan lo que queda con este: suman 3, y sus enlaces conservan el tipo.
  const meses = opcionesDe(filtrada, 'mes');
  assert.equal(meses[0].cuantos, 3, '«Todos» del mes cuenta las 3 notas');
  assert.equal(meses.slice(1).reduce((suma, o) => suma + o.cuantos, 0), 3);
  assert.ok(meses.every((o) => o.href.startsWith('/ventas?tipo=61')));

  // Con una contraparte elegida, su opción va marcada y el botón muestra su nombre y su conteo.
  const delCliente = (await pedir(sitio, '/ventas?contraparte=22222222-2')).cuerpo;
  assert.deepEqual(elegidas(delCliente, 'contraparte').map((a) => a.href), ['/ventas?contraparte=22222222-2']);
  assert.equal(valorDe(delCliente, 'contraparte'), 'Constructora Los Robles SpA');
});

test('combinar filtros y ordenar: cada enlace conserva lo demás y vuelve a la primera página', async () => {
  const sitio = await ejemplo();
  const html = (await pedir(sitio, '/ventas?contraparte=22222222-2&orden=total&sentido=asc&pagina=2')).cuerpo;
  const hrefs = etiquetas(html, 'a').map((a) => a.href);
  // Elegir un mes conserva el cliente y el orden, sin la página.
  assert.ok(hrefs.includes('/ventas?contraparte=22222222-2&mes=2026-06&orden=total&sentido=asc'));
  // «Todos» en la contraparte la quita, y conserva el orden.
  assert.ok(opcionesDe(html, 'contraparte').some((o) => o.texto === 'Todos' && o.href === '/ventas?orden=total&sentido=asc'));
  const deFiltros = ['tipo', 'contraparte', 'mes'].flatMap((f) => opcionesDe(html, f).map((o) => o.href));
  assert.ok(deFiltros.length > 0 && deFiltros.every((d) => !d.includes('pagina=')), 'cambiar un filtro vuelve a la primera página');
  // El tipo también conserva el cliente y el orden.
  assert.ok(hrefs.includes('/ventas?tipo=33&contraparte=22222222-2&orden=total&sentido=asc'));
  // El encabezado de la columna que ordena da vuelta el sentido; el de omisión del campo no se escribe.
  const encabezados = etiquetas(html, 'th');
  assert.deepEqual(encabezados.filter((th) => th['aria-sort']).map((th) => th['aria-sort']), ['ascending']);
  assert.ok(hrefs.includes('/ventas?contraparte=22222222-2&orden=total'));
  // La fecha es el orden de omisión de la lista: su enlace no lleva orden.
  assert.ok(hrefs.includes('/ventas?contraparte=22222222-2'));
  // CSV con lo mismo.
  assert.ok(hrefs.includes('/ventas.csv?contraparte=22222222-2&orden=total&sentido=asc'));
  // «Quitar filtros» conserva el orden.
  assert.equal(etiquetas(html, 'a').find((a) => a.class?.includes('filtro-quitar')).href, '/ventas?orden=total&sentido=asc');
});

test('las filas siguen el orden pedido: del total menor al mayor', async () => {
  const sitio = await ejemplo();
  const html = (await pedir(sitio, '/ventas?contraparte=22222222-2&orden=total&sentido=asc')).cuerpo;
  // La nota de crédito, negativa, primero.
  const totales = [...html.matchAll(/<td class="num( monto-negativo)?">(-?)\$([\d.]+)</g)].map((m) => Number(`${m[2]}${m[3].replaceAll('.', '')}`));
  assert.deepEqual(totales.slice(0, -1), [...totales.slice(0, -1)].sort((a, b) => a - b));
});

test('un nombre largo de contraparte lleva su nombre entero en el title, escapado', async () => {
  const sitio = await sitioCon('hostil', () => respaldoDe('hostil'));
  const html = (await pedir(sitio, '/ventas')).cuerpo;
  const nombres = etiquetas(html, 'a').filter((a) => a.class === 'nombre-largo');
  assert.ok(nombres.length > 0);
  for (const a of nombres) assert.ok(a.title && a.title.length > 0, 'cada nombre lleva su title');
  for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), `«${crudo}» no llega crudo`);
});

test('un filtro o un orden desconocido se ignora y la lista sale entera', async () => {
  const sitio = await ejemplo();
  for (const query of ['tipo=999', 'tipo=abc', 'contraparte=1-9', 'mes=2026-13', 'orden=__proto__', 'orden=constructor&sentido=arriba', 'tipo=33&tipo=61', 'otro=1', 'contraparte=%3Cscript%3E']) {
    const { respuesta, cuerpo } = await pedir(sitio, `/ventas?${query}`);
    assert.equal(respuesta.status, 200, query);
    if (query !== 'tipo=33&tipo=61') assert.equal(filasDe(cuerpo), 20, query);
    assert.ok(!cuerpo.includes('<script>'), query);
  }
  // Repetido, vale el primero.
  assert.equal(filasDe((await pedir(sitio, '/ventas?tipo=33&tipo=61')).cuerpo), 15);
});

test('productos se filtran por tipo con una fila de enlaces', async () => {
  const sitio = await ejemplo();
  const html = (await pedir(sitio, '/productos')).cuerpo;
  const opciones = crearConsultas(sitio.almacen).listar('productos', {}).filtros.opciones.tipo;
  assert.ok(opciones.length >= 2, 'el ejemplo trae productos y servicios');
  for (const { valor, cuantos } of opciones) {
    assert.ok(etiquetas(html, 'a').some((a) => a.href === direccion('/productos', { tipo: valor })), valor);
    assert.equal(filasDe((await pedir(sitio, direccion('/productos', { tipo: valor }))).cuerpo), cuantos, valor);
  }
});

// --- Filas y pie -------------------------------------------------------------------------------------

test('cada fila lleva al documento y a la ficha de su contraparte o producto, con la clave codificada', async () => {
  const sitio = await ejemplo();
  const ventas = (await pedir(sitio, '/ventas')).cuerpo;
  const hrefs = etiquetas(ventas, 'a').map((a) => a.href);
  assert.ok(hrefs.includes('/ventas/11111111-1_33_1201'));
  assert.ok(hrefs.includes('/clientes/22222222-2'));
  assert.ok(etiquetas((await pedir(sitio, '/compras')).cuerpo, 'a').some((a) => a.href === '/proveedores/77777777-7'));
  assert.ok(etiquetas((await pedir(sitio, '/clientes')).cuerpo, 'a').some((a) => a.href === '/clientes/22222222-2' && a.class === 'estirar'));
  assert.match((await pedir(sitio, '/clientes')).cuerpo, /<tr class="fila-enlace">/);

  // Un código con ? o & sigue siendo un solo segmento. Uno con / no tiene ficha (claveDeFicha: app.mjs
  // responde 404 a /productos/A%2FB), así que su fila va sin enlace.
  const lista = {
    filas: [
      { codigo: 'A?x=1&y', nombre: 'Raro', tipo: 'producto', monto: 0 },
      { codigo: 'A/B', nombre: 'Con barra', tipo: 'producto', monto: 0 },
    ],
    pagina: 1, paginas: 1, total: 2, porPagina: 50, pie: { monto: 0 }, filtros: { activos: {}, opciones: {} }, orden: { campo: 'nombre', sentido: 'asc' },
  };
  const html = paginaProductos({ modo: 'prueba', marca: { nombre: 'Andes ERP', color: '#1D4ED8' } }, lista);
  assert.ok(etiquetas(html, 'a').some((a) => a.href === '/productos/A%3Fx%3D1%26y'));
  assert.ok(!etiquetas(html, 'a').some((a) => a.href?.startsWith('/productos/A%2FB')));
  assert.match(html, /Con barra/);
});

test('el pie suma lo filtrado, no la página, y dice qué documentos no entran', async () => {
  const sitio = await variosAnios();
  const consultas = crearConsultas(sitio.almacen);
  const entera = consultas.listar('ventas', {});
  const html = sinEntidades((await pedir(sitio, '/ventas')).cuerpo);
  const pie = /<tfoot>([\s\S]*?)<\/tfoot>/.exec(html)[1];
  assert.match(pie, new RegExp(`Total de lo filtrado \\(${entera.total} documentos, notas de crédito restadas\\)`));
  const monto = `$${entera.pie.monto.toLocaleString('de-DE')}`;
  assert.ok(pie.includes(monto), `${monto} en el pie`);

  const monedas = await sitioCon('varias_monedas', () => respaldoDe('varias_monedas'));
  const conDolares = sinEntidades((await pedir(monedas, '/ventas')).cuerpo);
  assert.match(conDolares, /2 documentos en USD no entran en el total/);
  assert.match(conDolares, /No entra en el total/);
  const guias = await sitioCon('con_guias', () => respaldoDe('con_guias'));
  // Las guías de despacho no están en Ventas: tienen su propio libro, que dice que no suman.
  assert.doesNotMatch(sinEntidades((await pedir(guias, '/ventas')).cuerpo), /Guía de Despacho/);
  // Clientes: la nota también, sobre los documentos de sus ventas.
  assert.match(sinEntidades((await pedir(monedas, '/clientes')).cuerpo), /2 documentos en USD no entran en el total/);
});

// --- CSV ---------------------------------------------------------------------------------------------

test('cada lista se exporta a CSV como adjunto, sin guardarse, con sus cabeceras', async () => {
  const sitio = await ejemplo();
  for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
    const html = (await pedir(sitio, `/${libro}`)).cuerpo;
    const exportar = etiquetas(html, 'a').find((a) => a.href === `/${libro}.csv`);
    assert.ok(exportar && Object.hasOwn(exportar, 'download'), `${libro}: el enlace «Exportar CSV»`);
    const { respuesta, cuerpo } = await pedir(sitio, `/${libro}.csv`);
    assert.equal(respuesta.status, 200);
    assert.equal(respuesta.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(respuesta.headers.get('content-disposition'), `attachment; filename="${libro}.csv"`);
    assert.equal(respuesta.headers.get('cache-control'), 'no-store');
    assert.equal(respuesta.headers.get('x-content-type-options'), 'nosniff');
    const filas = leerCsv(cuerpo);
    assert.equal(filas.length - 1, crearConsultas(sitio.almacen).listar(libro, {}).total, libro);
    assert.ok(filas.every((f) => f.length === filas[0].length), `${libro}: todas las filas con las mismas columnas`);
  }
  const [cabecera] = leerCsv((await pedir(sitio, '/ventas.csv')).cuerpo);
  assert.deepEqual(cabecera, ['Tipo', 'Nombre del tipo', 'Folio', 'Fecha de emisión', 'RUT del cliente', 'Cliente', 'Moneda', 'Neto', 'Exento', 'IVA', 'Total', 'Entra en el total']);
});

test('el CSV trae lo mismo que la lista: los mismos filtros, el mismo orden y todas las páginas', async () => {
  const sitio = await variosAnios();
  const consultas = crearConsultas(sitio.almacen);
  for (const query of ['', 'tipo=61', 'orden=total&sentido=asc', `mes=${consultas.listar('ventas', {}).filtros.opciones.mes[0].valor}`, 'tipo=999&pagina=7']) {
    const filas = leerCsv((await pedir(sitio, `/ventas.csv?${query}`)).cuerpo).slice(1);
    const esperadas = consultas.todas('ventas', new URLSearchParams(query));
    assert.deepEqual(filas.map((f) => f[2]), esperadas.map((d) => String(d.folio)), query);
    // La suma de la columna Total, de lo que entra, es el pie de la lista.
    const suma = filas.filter((f) => f[11] === 'sí').reduce((s, f) => s + Number(f[10].replace(',', '.')), 0);
    assert.equal(suma, consultas.listar('ventas', new URLSearchParams(query)).pie.monto, query);
  }
});

test('el CSV neutraliza las fórmulas del respaldo y, sin datos, lleva al inicio', async () => {
  const hostil = await sitioCon('hostil', () => respaldoDe('hostil'));
  for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
    const filas = leerCsv((await pedir(hostil, `/${libro}.csv`)).cuerpo);
    for (const celda of filas.flat()) assert.ok(!/^[=+\-@\t\r]/.test(celda) || /^-?\d/.test(celda), `${libro}: ${JSON.stringify(celda)}`);
    assert.ok(filas.flat().some((c) => c.startsWith("'=HYPERLINK")), `${libro}: la fórmula sale con apóstrofo`);
  }
  const vacio = await levantarSitio({ zip: null });
  abiertos.push(vacio);
  const { respuesta } = await pedir(vacio, '/ventas.csv');
  assert.equal(respuesta.status, 303);
  assert.equal(respuesta.headers.get('location'), '/');
});

// --- Buscar ------------------------------------------------------------------------------------------

test('/buscar como página y como JSON dan el mismo resultado', async () => {
  const sitio = await ejemplo();
  for (const q of ['robles', 'ROBLES', '22.222.222-2', '1201', 'cemento', 'zzzz']) {
    const { respuesta: rJson, cuerpo: cJson } = await pedir(sitio, `/buscar?q=${encodeURIComponent(q)}&formato=json`);
    assert.equal(rJson.headers.get('content-type'), 'application/json');
    assert.equal(rJson.headers.get('cache-control'), 'no-store');
    const datos = JSON.parse(cJson);
    assert.deepEqual(Object.keys(datos), ['q', 'grupos', 'total']);
    assert.deepEqual(datos, crearConsultas(sitio.almacen).buscar(q, { tope: 5 }));

    const { respuesta, cuerpo } = await pedir(sitio, `/buscar?q=${encodeURIComponent(q)}`);
    assert.equal(respuesta.status, 200);
    assert.equal(respuesta.headers.get('cache-control'), 'no-store');
    assert.equal(textoDe(cuerpo, 'h1'), `Resultados para «${q}»`);
    // Los mismos grupos, con los mismos totales, y lo que trae el JSON está primero en la página.
    const grupos = [...cuerpo.matchAll(/<section class="tarjeta busqueda-grupo" aria-labelledby="busqueda-([a-z]+)">[\s\S]*?<span class="tenue">(\d+)<\/span>([\s\S]*?)<\/section>/g)];
    assert.deepEqual(grupos.map((g) => [g[1], Number(g[2])]), datos.grupos.map((g) => [g.grupo, g.total]), q);
    for (const [i, g] of datos.grupos.entries()) {
      const hrefs = etiquetas(grupos[i][3], 'a').filter((a) => a.class === 'busqueda-resultado').map((a) => a.href);
      assert.deepEqual(hrefs.slice(0, g.resultados.length), g.resultados.map((r) => r.href), `${q} ${g.grupo}`);
    }
    if (datos.total === 0) assert.match(cuerpo, /No encontramos nada con/);
    else assert.match(cuerpo, /<mark>/);
  }
});

test('/buscar marca la coincidencia en el texto o en el detalle, escapando lo demás', async () => {
  const sitio = await ejemplo();
  const html = (await pedir(sitio, '/buscar?q=robles')).cuerpo;
  assert.match(html, /Constructora Los <mark>Robles<\/mark> SpA<\/span>/);
  assert.match(html, /<span class="secundario">Constructora Los <mark>Robles<\/mark> SpA · /);
  // Un RUT con puntos marca el RUT sin puntos del detalle.
  assert.match((await pedir(sitio, '/buscar?q=22.222.222-2')).cuerpo, /<mark>22222222-2<\/mark>/);

  assert.equal(conMarca('<b>Los Robles</b>', [7, 13]), '&lt;b&gt;Los <mark>Robles</mark>&lt;/b&gt;');
  for (const tramo of [null, [5, 2], [-1, 3], [0, 999], ['0', '3'], [0], [1.5, 3]]) assert.equal(conMarca('<b>x</b>', tramo), '&lt;b&gt;x&lt;/b&gt;', JSON.stringify(tramo));
});

test('/buscar con parámetros basura responde bien, sin expresiones regulares ni datos crudos', async () => {
  const sitio = await sitioCon('hostil', () => respaldoDe('hostil'));
  for (const query of ['q=.*', 'q=(', 'q=[', 'q=%5C', 'q=%25', 'q=_', `q=${'a'.repeat(10_000)}`, 'q=robles&q=otra', 'q=', '', 'formato=json', 'q=x&formato=xml', 'q=%00', 'q=%3Cscript%3Ehostil1()%3C/script%3E']) {
    const { respuesta, cuerpo } = await pedir(sitio, `/buscar?${query}`);
    assert.equal(respuesta.status, 200, query);
    for (const crudo of CRUDOS) assert.ok(!cuerpo.includes(crudo) || respuesta.headers.get('content-type') === 'application/json', `${query}: ${crudo}`);
  }
  // Lo que encuentra con datos hostiles, en la página, sale escapado y marcado.
  const html = (await pedir(sitio, '/buscar?q=hostil')).cuerpo;
  assert.match(html, /<mark>hostil<\/mark>/);
  for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), crudo);
  // JSON con una consulta de 10.000 caracteres: se corta, no falla.
  const largo = JSON.parse((await pedir(sitio, `/buscar?q=${'a'.repeat(10_000)}&formato=json`)).cuerpo);
  assert.equal(largo.q.length, 200);
});

test('/buscar sin consulta sugiere búsquedas de los datos, y sin datos invita a traer la empresa', async () => {
  const sitio = await ejemplo();
  const html = (await pedir(sitio, '/buscar')).cuerpo;
  assert.equal(textoDe(html, 'h1'), 'Buscar');
  const sugerencias = etiquetas(/<ul class="busqueda-sugerencias">[\s\S]*?<\/ul>/.exec(html)[0], 'a').map((a) => a.href);
  assert.ok(sugerencias.length >= 2);
  for (const href of sugerencias) {
    const datos = JSON.parse((await pedir(sitio, `${href}&formato=json`)).cuerpo);
    assert.ok(datos.total > 0, `${href} encuentra algo`);
  }
  const vacio = await levantarSitio({ zip: null });
  abiertos.push(vacio);
  const { respuesta, cuerpo } = await pedir(vacio, '/buscar?q=robles');
  assert.equal(respuesta.status, 200);
  assert.match(cuerpo, /Todavía no hay datos donde buscar/);
  assert.deepEqual(JSON.parse((await pedir(vacio, '/buscar?q=robles&formato=json')).cuerpo), { q: 'robles', grupos: [], total: 0 });
});

test('/buscar ve el almacén nuevo después de importar otro respaldo', async () => {
  const sitio = await levantarSitio({ zip: respaldoDe('un_documento') });
  abiertos.push(sitio);
  assert.equal(JSON.parse((await pedir(sitio, '/buscar?q=robles&formato=json')).cuerpo).grupos[0].grupo, 'clientes');
  sitio.almacen.borrar();
  assert.equal(JSON.parse((await pedir(sitio, '/buscar?q=robles&formato=json')).cuerpo).total, 0);
});

// --- Escala ------------------------------------------------------------------------------------------

test('escala: con 20.000 documentos, una página trae 50 filas y pesa menos de 100 KB; el CSV sale entero', async () => {
  const sitio = await sitioCon('grande', () => respaldoDe('grande'));
  const consultas = crearConsultas(sitio.almacen);
  for (const ruta of ['/ventas', '/ventas?pagina=100', '/compras?orden=total', '/clientes', '/productos', '/buscar?q=cemento']) {
    const { respuesta, cuerpo } = await pedir(sitio, ruta);
    assert.equal(respuesta.status, 200, ruta);
    assert.ok(Buffer.byteLength(cuerpo) < 100_000, `${ruta}: ${Buffer.byteLength(cuerpo)} bytes`);
    if (/^\/(ventas|compras)/.test(ruta)) assert.equal(filasDe(cuerpo), 50, ruta);
  }
  const { respuesta, cuerpo } = await pedir(sitio, '/ventas.csv');
  assert.equal(respuesta.headers.get('transfer-encoding'), 'chunked', 'el CSV se escribe por partes, sin largo conocido');
  assert.equal(leerCsv(cuerpo).length - 1, consultas.listar('ventas', {}).total);
});

// --- Guías de despacho -------------------------------------------------------------------------------

// Una guía emitida, una recibida, una venta y una compra.
const conGuias = () =>
  sitioCon('guias_emitidas_y_recibidas', () =>
    armarRespaldo({
      ventas: [
        { tipo: 52, folio: 10, fecha: '2026-05-04', contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 40, 5290)] },
        { folio: 11, fecha: '2026-05-05', contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 40, 5290)] },
      ],
      compras: [
        { tipo: 52, folio: 70, fecha: '2026-05-06', contraparte: PROVEEDORES[0], lineas: [linea('Cemento 25 kg', 100, 3900)] },
        { folio: 71, fecha: '2026-05-07', contraparte: PROVEEDORES[0], lineas: [linea('Cemento 25 kg', 100, 3900)] },
      ],
    }),
  );

test('las guías de despacho van en su propio libro: ni en ventas ni en compras, ni en sus conteos', async () => {
  const sitio = await conGuias();
  const consultas = crearConsultas(sitio.almacen);
  assert.deepEqual([consultas.conteos().ventas, consultas.conteos().compras, consultas.conteos().guias], [1, 1, 2]);
  assert.deepEqual(consultas.listar('ventas', {}).filas.map((d) => d.folio), [11]);
  assert.deepEqual(consultas.listar('compras', {}).filas.map((d) => d.folio), [71]);
  // Del más nuevo al más antiguo, cada una con si se emitió o se recibió y el libro de su detalle.
  assert.deepEqual(consultas.listar('guias', {}).filas.map((d) => [d.folio, d.lado, d.libro]), [[70, 'recibidas', 'compras'], [10, 'emitidas', 'ventas']]);
  // Filtrar por emitidas o recibidas; un valor desconocido se ignora.
  assert.deepEqual(consultas.listar('guias', { lado: 'emitidas' }).filas.map((d) => d.folio), [10]);
  assert.equal(consultas.listar('guias', { lado: 'otras' }).total, 2);
  assert.deepEqual(consultas.listar('guias', {}).filtros.opciones.lado, [{ valor: 'emitidas', texto: 'Emitidas', cuantos: 1 }, { valor: 'recibidas', texto: 'Recibidas', cuantos: 1 }]);
  // El detalle de una guía y la ficha del cliente las siguen viendo.
  assert.ok(consultas.ficha('clientes', CLIENTES[0].rut).documentos.filas.some((d) => d.tipo_dte === 52));
});

test('la página de guías: emitidas y recibidas, cada folio a su detalle, sin sumar, y su CSV', async () => {
  const sitio = await conGuias();
  const { respuesta, cuerpo } = await pedir(sitio, '/guias');
  assert.equal(respuesta.status, 200);
  const html = sinEntidades(cuerpo);
  assert.equal(textoDe(cuerpo, 'h1'), 'Guías de despacho');
  assert.match(html, /2 guías de despacho emitidas y recibidas, de la más nueva a la más antigua\./);
  assert.ok(etiquetas(cuerpo, 'a').some((a) => a.href === `/ventas/${encodeURIComponent(`11111111-1_52_10`)}`), 'la emitida, a su detalle en ventas');
  assert.ok(etiquetas(cuerpo, 'a').some((a) => a.href === `/compras/${encodeURIComponent(`${PROVEEDORES[0].rut}_52_70`)}`), 'la recibida, a su detalle en compras');
  assert.match(html, /Emitida/);
  assert.match(html, /Recibida/);
  assert.match(/<tfoot>([\s\S]*?)<\/tfoot>/.exec(html)[1], /2 guías\. No son venta ni compra: no se suman\./);
  assert.doesNotMatch(html, /No entra en el total/);
  // El menú las cuenta y la marca como la sección actual.
  assert.ok(etiquetas(cuerpo, 'a').some((a) => a.href === '/guias' && a['aria-current'] === 'page'));
  const csv = await pedir(sitio, '/guias.csv?lado=recibidas');
  assert.equal(csv.respuesta.headers.get('content-disposition'), 'attachment; filename="guias.csv"');
  const lineas = csv.cuerpo.replace(BOM, '').trim().split(/\r?\n/);
  assert.equal(lineas.length, 2, 'el encabezado y la recibida');
  assert.match(lineas[0], /^Tipo;Nombre del tipo;Folio;Fecha de emisión;Emitida o recibida;RUT del cliente o proveedor;/);
  assert.match(lineas[1], /;70;2026-05-06;Recibida;/);
});

test('el detalle de una guía: las migas y el menú llevan a Guías de despacho', async () => {
  const sitio = await conGuias();
  const { cuerpo } = await pedir(sitio, `/ventas/${encodeURIComponent('11111111-1_52_10')}`);
  const migas = /<nav class="migas"[\s\S]*?<\/nav>/.exec(cuerpo)[0];
  assert.match(migas, /<a href="\/guias">Guías de despacho<\/a>/);
  assert.ok(etiquetas(cuerpo, 'a').some((a) => a.href === '/guias' && a['aria-current'] === 'page'));
  assert.equal(textoDe(cuerpo, 'h1'), 'Guía de Despacho Electrónica N° 10');
});

test('sin datos, /guias lleva al inicio', async () => {
  const vacio = await levantarSitio({});
  abiertos.push(vacio);
  for (const ruta of ['/guias', '/guias.csv']) {
    const { respuesta } = await pedir(vacio, ruta);
    assert.equal(respuesta.status, 303, ruta);
    assert.equal(respuesta.headers.get('location'), '/');
  }
});
