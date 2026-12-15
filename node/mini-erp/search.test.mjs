// search.mjs: normalizar y buscar, sobre listas armadas a mano, sobre el respaldo de ejemplo del SDK
// y sobre respaldos al azar de la fábrica (con semilla: el fallo dice cuál y se repite igual).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { armarIndiceDeBusqueda, buscar, LARGO_MAXIMO, normalizar } from './search.mjs';
import { archivosDelRespaldo, CASOS, descripcionAlAzar } from './testing/backups.mjs';

const LIBROS = ['ventas', 'compras', 'clientes', 'proveedores', 'productos'];

// Los cinco JSON de un respaldo (sus archivos, como los arma la fábrica o como vienen en el .zip).
function datosDe(archivos) {
  const datos = {};
  for (const [ruta, contenido] of Object.entries(archivos)) {
    const libro = /\/([a-z]+)\.json$/.exec(ruta)?.[1];
    if (LIBROS.includes(libro)) datos[libro] = JSON.parse(strFromU8(contenido));
  }
  return datos;
}
const EJEMPLO = datosDe(unzipSync(await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url))));
const INDICE = armarIndiceDeBusqueda(EJEMPLO);

const grupo = (respuesta, nombre) => respuesta.grupos.find((g) => g.grupo === nombre);
const textos = (respuesta, nombre) => grupo(respuesta, nombre)?.resultados.map((r) => r.texto) ?? [];
// El texto marcado de un resultado: lo que el diálogo pondrá en <mark>.
const marcado = (r) => (r.coincidencia ? r.texto.slice(...r.coincidencia) : r.detalle.slice(...r.coincidenciaDetalle));

test('normalizar: minúsculas, sin tildes, espacios de más y RUT sin puntos ni guion', () => {
  assert.equal(normalizar('Almacén Doña Rosa'), 'almacen dona rosa');
  assert.equal(normalizar('ÁÉÍÓÚ Ü ñ Ç'), 'aeiou u n c');
  assert.equal(normalizar('  Los   Robles\t\n SpA  '), 'los robles spa');
  assert.equal(normalizar('22.222.222-2'), '222222222');
  assert.equal(normalizar('22222222-2'), '222222222');
  assert.equal(normalizar('11.111.111-K'), '11111111k');
  assert.equal(normalizar('11111111-k'), '11111111k');
  assert.equal(normalizar('$1.205'), '$1205');
  // Entre letras, el punto y el guion quedan: no es un RUT.
  assert.equal(normalizar('PRD-008'), 'prd-008');
  assert.equal(normalizar('Torn. autorr.'), 'torn. autorr.');
  assert.equal(normalizar('.*'), '.*');
  for (const vacio of [null, undefined, '', '   ']) assert.equal(normalizar(vacio), '');
  assert.equal(normalizar(1205), '1205');
});

test('con el respaldo de ejemplo: «robles» encuentra al cliente y sus documentos, con la marca en su lugar', () => {
  const respuesta = buscar(INDICE, 'robles');
  assert.equal(respuesta.q, 'robles');
  assert.deepEqual(textos(respuesta, 'clientes'), ['Constructora Los Robles SpA']);
  const cliente = grupo(respuesta, 'clientes').resultados[0];
  assert.equal(cliente.href, '/clientes/22222222-2');
  assert.equal(cliente.detalle, '22222222-2 · 5 documentos');
  assert.equal(marcado(cliente), 'Robles');
  // Sus ventas, por el nombre del cliente en el detalle, lo más nuevo primero y con el tope de 5.
  const ventas = grupo(respuesta, 'ventas');
  assert.equal(ventas.total, 5);
  assert.equal(ventas.resultados[0].texto, 'Factura Electrónica N° 1213');
  assert.equal(ventas.resultados[0].href, '/ventas/11111111-1_33_1213');
  assert.match(ventas.resultados[0].detalle, /^Constructora Los Robles SpA · \d{2}-\d{2}-2026$/);
  for (const r of ventas.resultados) assert.equal(marcado(r), 'Robles');
  assert.equal(respuesta.total, 6);
});

test('mayúsculas, tildes y eñes no importan, en la consulta ni en el dato', () => {
  for (const q of ['DOÑA ROSA', 'dona rosa', 'Dóña Rósa', 'almacen']) {
    const cliente = grupo(buscar(INDICE, q), 'clientes')?.resultados[0];
    assert.equal(cliente?.texto, 'Almacén Doña Rosa EIRL', q);
  }
  // La marca cubre el texto original, con su eñe.
  assert.equal(marcado(grupo(buscar(INDICE, 'dona'), 'clientes').resultados[0]), 'Doña');
  assert.equal(marcado(grupo(buscar(INDICE, 'mantencion'), 'clientes').resultados[0]), 'Mantención');
});

test('el RUT se encuentra con o sin puntos y guion, y la marca cae sobre el RUT del detalle', () => {
  for (const q of ['22.222.222-2', '22222222-2', '222222222', '22.222.222']) {
    const cliente = grupo(buscar(INDICE, q), 'clientes')?.resultados[0];
    assert.equal(cliente?.texto, 'Constructora Los Robles SpA', q);
    assert.equal(cliente.coincidencia, null);
    assert.ok(cliente.detalle.slice(...cliente.coincidenciaDetalle).startsWith('22222222'), q);
  }
  assert.equal(marcado(grupo(buscar(INDICE, '22.222.222-2'), 'clientes').resultados[0]), '22222222-2');
  assert.deepEqual(textos(buscar(INDICE, '77.777.777-7'), 'proveedores'), ['Distribuidora Ferretera Los Andes Ltda.']);
});

test('el dígito verificador K se encuentra en mayúscula o minúscula', () => {
  const indice = armarIndiceDeBusqueda({ clientes: [{ rut: '11111112-K', razon_social: 'Con K SpA' }, { rut: '22222222-2', razon_social: 'Otro' }] });
  for (const q of ['11.111.112-K', '11.111.112-k', '11111112k', '11111112-K']) {
    assert.deepEqual(textos(buscar(indice, q), 'clientes'), ['Con K SpA'], q);
  }
  assert.equal(marcado(grupo(buscar(indice, '11.111.112-k'), 'clientes').resultados[0]), '11111112-K');
});

test('el folio encuentra el documento, el exacto antes que el que lo contiene', () => {
  const respuesta = buscar(INDICE, '1205');
  assert.deepEqual(textos(respuesta, 'ventas'), ['Factura Electrónica N° 1205']);
  assert.equal(marcado(grupo(respuesta, 'ventas').resultados[0]), '1205');
  assert.deepEqual(textos(buscar(INDICE, '8812'), 'compras'), ['Factura Electrónica N° 8812']);
  assert.equal(grupo(buscar(INDICE, '8812'), 'compras').resultados[0].href, '/compras/77777777-7_33_8812');
  // «51» está en la nota de crédito 51 y no en un folio de cuatro cifras que lo contenga a medias.
  const nota = buscar(INDICE, 'credito 51');
  assert.equal(textos(nota, 'ventas')[0], 'Nota de Crédito Electrónica N° 51');
  // Un folio que es la palabra entera va antes que uno que solo lo contiene.
  const indice = armarIndiceDeBusqueda({ ventas: [{ id: 'a', folio: 1120, tipo_dte_nombre: 'Factura' }, { id: 'b', folio: 12, tipo_dte_nombre: 'Factura' }] });
  assert.deepEqual(textos(buscar(indice, '12'), 'ventas'), ['Factura N° 12', 'Factura N° 1120']);
});

test('un producto se encuentra por su nombre, su código o un alias, y el alias se muestra marcado', () => {
  assert.deepEqual(textos(buscar(INDICE, 'cemento'), 'productos'), ['Cemento 25 kg']);
  const porCodigo = grupo(buscar(INDICE, 'prd-008'), 'productos').resultados[0];
  assert.equal(porCodigo.texto, 'Cemento 25 kg');
  assert.equal(porCodigo.href, '/productos/PRD-008');
  assert.equal(marcado(porCodigo), 'PRD-008');

  const porAlias = grupo(buscar(INDICE, 'huincha'), 'productos').resultados[0];
  assert.equal(porAlias.texto, 'Cinta métrica 5 m');
  assert.equal(porAlias.detalle, 'PRD-005 · también «Huincha de medir 5 m»');
  assert.equal(marcado(porAlias), 'Huincha');
  // Un alias igual al nombre no se repite en el detalle.
  assert.equal(grupo(buscar(INDICE, 'cinta'), 'productos').resultados[0].detalle, 'PRD-005');
  // «saco» solo está en el alias en mayúsculas.
  assert.equal(marcado(grupo(buscar(INDICE, 'saco'), 'productos').resultados[0]), 'SACO');
  assert.equal(grupo(buscar(INDICE, 'flete'), 'productos').resultados[0].href, '/productos/SRV-001');
});

test('varias palabras: la frase, o todas las palabras en cualquier orden', () => {
  assert.deepEqual(textos(buscar(INDICE, 'los robles'), 'clientes'), ['Constructora Los Robles SpA']);
  assert.deepEqual(textos(buscar(INDICE, 'robles constructora'), 'clientes'), ['Constructora Los Robles SpA']);
  assert.deepEqual(textos(buscar(INDICE, 'robles inexistente'), 'clientes'), []);
  // La frase exacta va antes que las palabras sueltas.
  const indice = armarIndiceDeBusqueda({ clientes: [{ rut: '1-9', razon_social: 'Sur Comercial' }, { rut: '2-7', razon_social: 'Comercial Sur' }] });
  assert.deepEqual(textos(buscar(indice, 'comercial sur'), 'clientes'), ['Comercial Sur', 'Sur Comercial']);
});

test('el orden: igual, al principio, al principio de una palabra, adentro', () => {
  const nombres = ['Xcasa', 'La Casa', 'Casa Grande', 'Casa'];
  const indice = armarIndiceDeBusqueda({ clientes: nombres.map((razon_social, i) => ({ rut: `${i + 1}-9`, razon_social })) });
  assert.deepEqual(textos(buscar(indice, 'casa'), 'clientes'), ['Casa', 'Casa Grande', 'La Casa', 'Xcasa']);
});

test('los caracteres especiales son texto, no patrones', () => {
  const nombres = ['100% Ferretería', 'Ferretería_Sur', 'Precio * 2', 'Uno (dos)', 'Lista [a]', 'C:\\ruta', 'Punto.*final', 'Todo normal'];
  const indice = armarIndiceDeBusqueda({ clientes: nombres.map((razon_social, i) => ({ rut: `${i + 1}-9`, razon_social })) });
  const esperado = { '%': ['100% Ferretería'], _: ['Ferretería_Sur'], '*': ['Precio * 2', 'Punto.*final'], '(': ['Uno (dos)'], '[': ['Lista [a]'], '\\': ['C:\\ruta'], '.*': ['Punto.*final'], '^': [], $: [], '|': [], '?': [], '+': [] };
  for (const [q, nombresEsperados] of Object.entries(esperado)) assert.deepEqual(textos(buscar(indice, q), 'clientes'), nombresEsperados, q);
  // Lo que en una expresión regular calzaría con todo, acá no calza con nada.
  for (const q of ['.*', '.+', '[a-z]', '\\w', '(?:)']) assert.ok(!textos(buscar(indice, q), 'clientes').includes('Todo normal'), q);
});

test('consulta vacía, de espacios, rara o enorme: sin resultados ni errores', () => {
  for (const q of ['', '   ', '\t\n', null, undefined, 12, {}, []]) {
    const respuesta = buscar(INDICE, q);
    assert.ok(Array.isArray(respuesta.grupos), String(q));
    if (typeof q !== 'number') assert.deepEqual(respuesta.grupos, [], String(q));
  }
  assert.deepEqual(buscar(INDICE, '   ').q, '');
  const larga = 'robles '.repeat(100);
  assert.ok(larga.length >= 500);
  const respuesta = buscar(INDICE, larga);
  assert.ok(respuesta.q.length <= LARGO_MAXIMO, 'la consulta se corta');
  assert.deepEqual(textos(respuesta, 'clientes'), ['Constructora Los Robles SpA'], 'cortada, sigue siendo «robles» repetido');
  assert.deepEqual(buscar(INDICE, 'x'.repeat(100_000)).grupos, []);
  // Un índice que no es un índice no rompe.
  for (const indice of [null, undefined, {}, { grupos: null }]) assert.deepEqual(buscar(indice, 'robles').grupos, []);
});

test('el tope es por grupo; total cuenta todo; un tope inválido vuelve al de omisión', () => {
  const clientes = Array.from({ length: 12 }, (_, i) => ({ rut: `${i + 1}-9`, razon_social: `Comercial ${i}` }));
  const indice = armarIndiceDeBusqueda({ clientes, proveedores: clientes.slice(0, 3) });
  const respuesta = buscar(indice, 'comercial', { tope: 4 });
  assert.equal(grupo(respuesta, 'clientes').resultados.length, 4);
  assert.equal(grupo(respuesta, 'clientes').total, 12);
  assert.equal(grupo(respuesta, 'proveedores').resultados.length, 3);
  assert.equal(respuesta.total, 15);
  assert.equal(grupo(buscar(indice, 'comercial'), 'clientes').resultados.length, 5, 'por omisión, 5');
  for (const tope of [0, -1, 'muchos', Number.NaN, null]) assert.equal(grupo(buscar(indice, 'comercial', { tope }), 'clientes').resultados.length, 5, String(tope));
  assert.equal(grupo(buscar(indice, 'comercial', { tope: 2.9 }), 'clientes').resultados.length, 2);
  assert.equal(grupo(buscar(indice, 'comercial', { tope: 1e9 }), 'clientes').resultados.length, 12);
});

test('los grupos salen en orden fijo, con su título, y solo los que tienen algo', () => {
  const respuesta = buscar(INDICE, 'araucarias');
  assert.deepEqual(respuesta.grupos.map((g) => [g.grupo, g.titulo]), [['clientes', 'Clientes'], ['ventas', 'Ventas']]);
  const todos = buscar(INDICE, 'a');
  assert.deepEqual(todos.grupos.map((g) => g.grupo), ['clientes', 'proveedores', 'productos', 'ventas', 'compras']);
  assert.deepEqual(todos.grupos.map((g) => g.titulo), ['Clientes', 'Proveedores', 'Productos', 'Ventas', 'Compras']);
  for (const g of todos.grupos) {
    for (const r of g.resultados) assert.deepEqual(Object.keys(r).sort(), ['coincidencia', 'coincidenciaDetalle', 'detalle', 'href', 'texto']);
  }
});

test('los enlaces van codificados: un código con / o .. no arma otra ruta', () => {
  const indice = armarIndiceDeBusqueda({
    productos: [{ codigo: '../etc/passwd', nombre: 'Raro' }, { codigo: 'A B/C?d#e', nombre: 'Raro dos' }],
    clientes: [{ rut: '1-9/../../x', razon_social: 'Raro' }],
  });
  const respuesta = buscar(indice, 'raro');
  assert.deepEqual(grupo(respuesta, 'productos').resultados.map((r) => r.href), ['/productos/..%2Fetc%2Fpasswd', '/productos/A%20B%2FC%3Fd%23e']);
  assert.equal(grupo(respuesta, 'clientes').resultados[0].href, '/clientes/1-9%2F..%2F..%2Fx');
});

test('con la regla de las fichas, lo que no tiene ficha se encuentra igual y va sin enlace', () => {
  const enlace = (cual, clave) => (clave.includes('/') ? null : `/${cual}/${encodeURIComponent(clave)}`);
  const indice = armarIndiceDeBusqueda({ productos: [{ codigo: 'A/B', nombre: 'Raro' }, { codigo: 'C', nombre: 'Raro dos' }], clientes: [{ rut: '1-9', razon_social: 'Raro' }] }, { enlace });
  const respuesta = buscar(indice, 'raro');
  assert.deepEqual(grupo(respuesta, 'productos').resultados.map((r) => r.href), [null, '/productos/C']);
  assert.equal(grupo(respuesta, 'clientes').resultados[0].href, '/clientes/1-9');
});

test('datos incompletos o con otra forma no rompen el índice', () => {
  const indice = armarIndiceDeBusqueda({
    clientes: [null, 'texto', 7, { rut: '1-9' }, { razon_social: 'Sin RUT' }, { rut: null, razon_social: null }],
    productos: { items: [{ codigo: 'X-1', nombre: null, alias: 'no es lista' }, { nombre: 'Sin código', alias: [null, 3, 'Alias tres'] }] },
    ventas: [{ folio: null }, { id: 'v', folio: 3, tipo_dte: 999, tipo_dte_nombre: null, fecha_emision: 'mañana', receptor: null }],
    compras: 'no es lista',
  });
  assert.deepEqual(textos(buscar(indice, '1-9'), 'clientes'), ['1-9'], 'sin razón social, se muestra el RUT');
  // Sin la clave de su ficha no hay adónde llevar: no entra al índice.
  assert.deepEqual(textos(buscar(indice, 'sin rut'), 'clientes'), []);
  assert.deepEqual(textos(buscar(indice, 'sin codigo'), 'productos'), []);
  assert.deepEqual(textos(buscar(indice, 'x-1'), 'productos'), ['X-1']);
  assert.equal(grupo(buscar(indice, 'x-1'), 'productos').resultados[0].href, '/productos/X-1');
  const venta = grupo(buscar(indice, 'tipo 999'), 'ventas').resultados[0];
  assert.equal(venta.texto, 'Documento tipo 999 N° 3');
  assert.equal(venta.detalle, 'mañana');
  assert.doesNotThrow(() => armarIndiceDeBusqueda());
  assert.doesNotThrow(() => armarIndiceDeBusqueda({ clientes: { items: null } }));
});

test('el texto hostil se devuelve tal cual: escapar es cosa de quien lo pinta', () => {
  const archivos = archivosDelRespaldo(CASOS.hostil());
  const indice = armarIndiceDeBusqueda(datosDe(archivos));
  const respuesta = buscar(indice, '<script>');
  assert.ok(respuesta.total > 0);
  for (const g of respuesta.grupos) for (const r of g.resultados) assert.ok(marcado(r).toLowerCase().includes('<script>'));
  assert.ok(buscar(indice, '=hyperlink(').total > 0);
});

test('propiedad: en respaldos al azar, la razón social de cualquier contraparte la encuentra, y la marca calza', () => {
  for (let semilla = 1; semilla <= 30; semilla += 1) {
    const datos = datosDe(archivosDelRespaldo(descripcionAlAzar(semilla, { documentos: 12 })));
    const indice = armarIndiceDeBusqueda(datos);
    for (const [libro, ruta] of [['clientes', '/clientes/'], ['proveedores', '/proveedores/']]) {
      for (const c of datos[libro].items) {
        for (const q of [c.razon_social, normalizar(c.razon_social), c.razon_social.toUpperCase(), c.rut, c.rut.replace('-', '')]) {
          const encontrado = grupo(buscar(indice, q, { tope: 50 }), libro)?.resultados.find((r) => r.href === `${ruta}${encodeURIComponent(c.rut)}`);
          assert.ok(encontrado, `semilla ${semilla}: «${q}» no encuentra a ${c.rut}`);
          assert.equal(normalizar(marcado(encontrado)), normalizar(q), `semilla ${semilla}: la marca de «${q}»`);
        }
      }
    }
    // Y todo documento se encuentra por su folio.
    for (const libro of ['ventas', 'compras']) {
      for (const d of datos[libro].items) {
        const resultados = grupo(buscar(indice, String(d.folio), { tope: 50 }), libro)?.resultados ?? [];
        assert.ok(resultados.some((r) => r.href === `/${libro}/${encodeURIComponent(d.id)}`), `semilla ${semilla}: folio ${d.folio}`);
      }
    }
  }
});

test('escala: el índice de 20.000 documentos se arma una vez y una búsqueda lo recorre sin rehacerlo', () => {
  const datos = datosDe(archivosDelRespaldo({ ...CASOS.grande(), sinPdf: true }));
  const indice = armarIndiceDeBusqueda(datos);
  assert.equal(indice.grupos.find((g) => g.grupo === 'ventas').entradas.length + indice.grupos.find((g) => g.grupo === 'compras').entradas.length, 20_001);
  const congelado = JSON.stringify(indice.grupos.map((g) => g.entradas.length));
  const respuesta = buscar(indice, 'robles');
  assert.equal(grupo(respuesta, 'ventas').resultados.length, 5);
  assert.ok(grupo(respuesta, 'ventas').total > 1000);
  assert.equal(JSON.stringify(indice.grupos.map((g) => g.entradas.length)), congelado, 'buscar no cambia el índice');
});

test('search.mjs no arma expresiones regulares ni importa nada', async () => {
  const fuente = await readFile(new URL('./search.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(fuente, /new RegExp\(|RegExp\(/);
  assert.doesNotMatch(fuente, /^\s*import\b/m);
});
