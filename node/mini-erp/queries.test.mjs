// Las consultas de las pantallas sobre los JSON del respaldo: la suite de contrato (testing/contrato.mjs,
// la misma que correrá contra SQLite), el resumen del respaldo de ejemplo, cuándo se arma y se descarta el
// índice, y la escala con el caso «grande», contando lecturas del almacén y no milisegundos.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importarRespaldo } from './import.mjs';
import { POR_PAGINA, crearConsultas } from './queries.mjs';
import { abrirAlmacen } from './store.mjs';
import { RUT, armarRespaldo, respaldoDe } from './testing/backups.mjs';
import { probarContrato } from './testing/contrato.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const carpetas = [];
after(() => Promise.all(carpetas.map((carpeta) => rm(carpeta, { recursive: true, force: true }))));

async function almacenCon(zip) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-consultas-'));
  carpetas.push(carpeta);
  const almacen = abrirAlmacen(carpeta);
  if (zip) await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
  return almacen;
}

// Un almacén que cuenta cuántas veces se le pidió cada JSON.
function contando(almacen) {
  const lecturas = new Map();
  return {
    lecturas,
    total: () => [...lecturas.values()].reduce((a, b) => a + b, 0),
    almacen: {
      ...almacen,
      leer(nombre) {
        lecturas.set(nombre, (lecturas.get(nombre) ?? 0) + 1);
        return almacen.leer(nombre);
      },
    },
  };
}

probarContrato('JSON', async (zip) => {
  const almacen = await almacenCon(zip);
  return { consultas: crearConsultas(almacen, { hoy: '2026-12-14' }), leer: (nombre) => almacen.leer(nombre)?.items ?? [], cerrar: async () => {} };
});

test('el resumen del respaldo de ejemplo: las cifras, el período y lo que no entra', async () => {
  const consultas = crearConsultas(await almacenCon(EJEMPLO), { hoy: '2026-12-14' });
  const resumen = consultas.resumen();
  // El giro y la comuna salen de la venta más nueva: el encabezado del inicio los muestra.
  assert.deepEqual(resumen.empresa, { rut: '11111111-1', razon_social: 'Ferretería El Faro SpA', giro: 'Venta al por menor de artículos de ferretería', comuna: 'Valparaíso' });
  assert.equal(resumen.estado.fase, 'listo');
  assert.deepEqual(resumen.conteos, { ventas: 20, compras: 10, guias: 0, clientes: 5, proveedores: 4, productos: 12 });
  assert.deepEqual(resumen.periodo, { desde: '2025-11', hasta: '2026-10', anios: [2026], anio: null });
  assert.deepEqual(resumen.cifras, { ventas: 2_185_049, compras: 3_770_944, ivaDebito: 336_899, ivaCredito: 573_344, aCredito: 1_695_268, documentos: 30 });
  assert.equal(resumen.porMes.length, 12);
  assert.deepEqual(resumen.mejoresClientes.map((c) => c.razon_social), [
    'Constructora Los Robles SpA',
    'Inmobiliaria Puerto Claro Ltda.',
    'Servicios de Mantención Austral SpA',
    'Almacén Doña Rosa EIRL',
    'Colegio Técnico Las Araucarias',
  ]);
  assert.deepEqual(resumen.masVendidos.map((p) => p.codigo), ['PRD-008', 'PRD-004', 'PRD-002', 'PRD-009', 'PRD-003']);
  assert.deepEqual(resumen.otrasMonedas, []);
  assert.deepEqual(resumen.fueraDeSuma, []);
  assert.deepEqual(resumen.faltantes, []);
  assert.equal(resumen.catalogo.normalizado, true);
  assert.equal(resumen.catalogo.productos, 12);
  assert.equal(resumen.hoy, '2026-12-14');
  // Las diez ventas a crédito del ejemplo vencieron antes del 14 de diciembre.
  assert.deepEqual(resumen.vencimientos.pasada, { documentos: 10, monto: 1_757_029 });

  // Las listas del ejemplo: 20 ventas en una página, la nota de crédito enlazada a su factura.
  const ventas = consultas.listar('ventas', new URLSearchParams());
  assert.equal(ventas.total, 20);
  assert.equal(ventas.paginas, 1);
  assert.equal(ventas.porPagina, POR_PAGINA);
  assert.equal(ventas.pie.monto, 2_185_049);
  assert.equal(ventas.filas[0].contraparte.razon_social.length > 0, true);
  const factura = consultas.documento('ventas', '11111111-1_33_1205');
  assert.deepEqual(factura.referidoPor, [{ libro: 'ventas', id: '11111111-1_61_51', tipo: 61, folio: 51, fecha: '2026-06-24' }]);
  const nota = consultas.documento('ventas', '11111111-1_61_51');
  assert.equal(nota.refiereA[0].existe, true);
  assert.equal(nota.refiereA[0].libro, 'ventas');
  assert.equal(consultas.listar('compras', { tipo: '61' }).pie.monto, -43_435);

  const cliente = consultas.ficha('clientes', '22.222.222-2');
  assert.equal(cliente.contraparte.razon_social, 'Constructora Los Robles SpA');
  assert.deepEqual(cliente.cifras, { monto: 1_031_004, fuera: 0, documentosFuera: 0, documentos: 5, primero: '2026-05-06', ultimo: '2026-09-29' });
  assert.equal(cliente.productos[0].codigo, 'PRD-008');
  const proveedor = consultas.ficha('proveedores', '77777777-7');
  assert.ok(proveedor.productos.every((p) => p.codigo === null && p.nombre));
  const cemento = consultas.ficha('productos', 'PRD-008');
  assert.deepEqual(cemento.alias, ['CEMENTO SACO 25KG']);
  assert.deepEqual(cemento.precios.map((p) => p.precio), [5290, 5190, 5390]);
  assert.equal(cemento.cifras.cantidad, 140);
  assert.equal(cemento.movimientos.total, 4);
  assert.ok(cemento.movimientos.filas.some((m) => m.signo === -1));
});

test('sin datos importados el resumen es null, y las listas están vacías', async () => {
  const almacen = await almacenCon(null);
  const consultas = crearConsultas(almacen);
  assert.equal(consultas.resumen(), null);
  assert.equal(consultas.estado().fase, 'vacio');
  assert.deepEqual(consultas.conteos(), { ventas: 0, compras: 0, guias: 0, clientes: 0, proveedores: 0, productos: 0 });
  for (const libro of ['ventas', 'compras', 'clientes', 'proveedores', 'productos']) {
    const lista = consultas.listar(libro, { pagina: '7' });
    assert.deepEqual([lista.filas, lista.pagina, lista.paginas, lista.total, lista.pie.monto], [[], 1, 1, 0, 0], libro);
  }
  assert.equal(consultas.ficha('clientes', '22222222-2'), null);
  assert.equal(consultas.documento('ventas', '11111111-1_33_1'), null);
});

test('con el respaldo vacío hay resumen, en cero, y sus doce meses terminan en el mes de hoy', async () => {
  const resumen = crearConsultas(await almacenCon(respaldoDe('vacio')), { hoy: '2026-03-09' }).resumen();
  assert.deepEqual(resumen.periodo, { desde: '2025-04', hasta: '2026-03', anios: [], anio: null });
  assert.deepEqual(resumen.cifras, { ventas: 0, compras: 0, ivaDebito: 0, ivaCredito: 0, aCredito: 0, documentos: 0 });
  assert.ok(resumen.porMes.every((m) => m.ventas === 0 && m.compras === 0));
  assert.equal(resumen.catalogo.normalizado, false);
});

test('hoy entra por parámetro: un texto, una función, o la fecha de esta máquina', async () => {
  const almacen = await almacenCon(EJEMPLO);
  assert.equal(crearConsultas(almacen, { hoy: '2026-06-05' }).resumen().vencimientos.hoy.documentos, 1);
  let dia = '2026-06-04';
  const consultas = crearConsultas(almacen, { hoy: () => dia });
  const antes = consultas.resumen().vencimientos;
  dia = '2026-06-06';
  const despues = consultas.resumen().vencimientos;
  assert.equal(despues.pasada.documentos, antes.pasada.documentos + 1);
  assert.match(crearConsultas(almacen).resumen().hoy, /^\d{4}-\d{2}-\d{2}$/);
});

test('lo que el respaldo no sabe se dice aparte: faltantes, otras monedas, guías y catálogo sin normalizar', async () => {
  const faltantes = crearConsultas(await almacenCon(respaldoDe('con_faltantes'))).resumen().faltantes;
  assert.equal(faltantes.length, 2);
  assert.equal(faltantes[0].folio, 4001);

  const monedas = crearConsultas(await almacenCon(respaldoDe('varias_monedas')));
  assert.deepEqual(monedas.resumen().otrasMonedas.map((m) => [m.moneda, m.documentos]), [['USD', 2]]);
  const ventas = monedas.listar('ventas', {});
  assert.equal(ventas.pie.monto, ventas.filas.find((f) => f.moneda === 'CLP').total);
  assert.equal(ventas.pie.fuera, 2);
  assert.deepEqual(ventas.filas.map((f) => f.enSuma).sort(), [false, false, true]);

  const guias = crearConsultas(await almacenCon(respaldoDe('con_guias')));
  assert.deepEqual(guias.resumen().fueraDeSuma.map((f) => [f.tipo, f.documentos]), [[52, 1]]);
  const cliente = guias.ficha('clientes', guias.listar('clientes').filas[0].rut);
  assert.ok(cliente.cifras.fuera > 0);
  assert.equal(cliente.cifras.documentosFuera, 1);

  const almacen = await almacenCon(respaldoDe('catalogo_sin_normalizar'));
  assert.equal(crearConsultas(almacen).resumen().catalogo.normalizado, false);
  // Si quien llama sabe el modo por el aviso, manda.
  assert.equal(crearConsultas(almacen, { catalogo: 'normalizado' }).resumen().catalogo.normalizado, true);

  const desconocido = crearConsultas(await almacenCon(respaldoDe('tipo_desconocido')));
  assert.deepEqual(desconocido.listar('ventas').filtros.opciones.tipo.map((o) => o.texto), ['Documento tipo 999']);
});

test('el índice se arma una vez por juego de datos, y se descarta al reemplazar o borrar', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const espia = contando(almacen);
  const consultas = crearConsultas(espia.almacen, { hoy: '2026-12-14' });
  consultas.resumen();
  const despuesDeArmar = espia.total();
  assert.equal(despuesDeArmar, 6, 'cada JSON del respaldo, una vez');
  for (let i = 0; i < 5; i++) {
    consultas.resumen();
    consultas.listar('ventas', { pagina: i });
    consultas.ficha('clientes', '22222222-2');
    consultas.documento('compras', '77777777-7_33_8812');
  }
  assert.equal(espia.total(), despuesDeArmar);

  // Otro respaldo reemplaza al anterior: la próxima consulta ve el nuevo.
  await importarRespaldo(respaldoDe('un_documento'), { rut: RUT, bytesEsperados: respaldoDe('un_documento').length, almacen });
  assert.equal(consultas.conteos().ventas, 1);
  assert.equal(espia.total(), despuesDeArmar + 6);
  // Borrado: sin datos.
  almacen.borrar();
  assert.equal(consultas.resumen(), null);
  assert.equal(consultas.conteos().ventas, 0);
});

test('con un almacén que no dice su versión, el índice se descarta cuando cambian los JSON que devuelve', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const { version, ...sinVersion } = almacen;
  assert.equal(typeof version, 'function');
  const consultas = crearConsultas(sinVersion);
  assert.equal(consultas.conteos().ventas, 20);
  const indice = consultas.indice();
  assert.equal(consultas.indice(), indice, 'el mismo índice mientras no cambie nada');
  await importarRespaldo(respaldoDe('un_documento'), { rut: RUT, bytesEsperados: respaldoDe('un_documento').length, almacen });
  assert.notEqual(consultas.indice(), indice);
  assert.equal(consultas.conteos().ventas, 1);
});

test('escala: con 20.000 documentos, el índice se arma una vez aunque se pidan veinte páginas', async () => {
  const zip = respaldoDe('grande');
  const espia = contando(await almacenCon(zip));
  const consultas = crearConsultas(espia.almacen, { hoy: '2026-12-14' });
  const resumen = consultas.resumen();
  assert.equal(resumen.conteos.ventas + resumen.conteos.compras, 20_001);
  const lecturas = espia.total();
  assert.equal(lecturas, 6);
  const vistas = new Set();
  for (let pagina = 1; pagina <= 20; pagina++) {
    const lista = consultas.listar(pagina % 2 ? 'ventas' : 'compras', { pagina: String(pagina * 6) });
    assert.equal(lista.filas.length, POR_PAGINA);
    // Una página es chica aunque la empresa sea grande.
    assert.ok(Buffer.byteLength(JSON.stringify(lista)) < 100_000, `página ${pagina}: ${Buffer.byteLength(JSON.stringify(lista))} bytes`);
    for (const fila of lista.filas) vistas.add(fila.id);
  }
  assert.equal(vistas.size, 20 * POR_PAGINA);
  consultas.listar('ventas', { tipo: '61', orden: 'total' });
  consultas.ficha('clientes', resumen.mejoresClientes[0].rut);
  consultas.resumen({ anio: '2024' });
  assert.equal(espia.total(), lecturas, 'ninguna lectura más del almacén');
});

test('un respaldo armado a mano con referencias cruzadas entre compras', async () => {
  const proveedor = { rut: '77777777-7', razon_social: 'Distribuidora', giro: 'Venta' };
  const zip = armarRespaldo({
    compras: [
      { folio: 10, fecha: '2026-01-05', contraparte: proveedor, lineas: [{ nombre: 'Clavos', cantidad: 1, precio: 1000 }] },
      { tipo: 61, folio: 11, fecha: '2026-01-06', contraparte: proveedor, lineas: [{ nombre: 'Clavos', cantidad: 1, precio: 1000 }], referencias: [{ tipo_doc: '33', folio: '10', fecha: '2026-01-05', codigo: 1, razon: 'Anula' }] },
    ],
  });
  const consultas = crearConsultas(await almacenCon(zip));
  const factura = consultas.documento('compras', '77777777-7_33_10');
  assert.deepEqual(factura.referidoPor.map((r) => [r.libro, r.id]), [['compras', '77777777-7_61_11']]);
  assert.equal(consultas.ficha('proveedores', '77777777-7').cifras.monto, 0);
  assert.equal(consultas.resumen().cifras.compras, 0);
});

// Un almacén de mentira, con JSON a medio llenar: lo que un respaldo mal formado o un SQLite a medio migrar
// podría devolver. Ninguna consulta se cae; lo que falta queda en null o en cero.
test('con datos a medias: sin folio, sin tipo, sin fechas, sin detalle, sin maestro ni nombres', () => {
  const json = {
    compras: {
      empresa: {},
      items: [
        { id: 'c1', tipo_dte: '33', folio: 'A', fecha_emision: null, emisor: { rut: '1-9' }, totales: { total: 'mil' } },
        { id: 'c2', tipo_dte: 33, folio: 2, fecha_emision: '2026-02-01', emisor: { rut: '2-7', razon_social: null }, totales: { total: 500 }, detalle: [{ nombre: null }, { nombre: 'Clavos', cantidad: 2, monto: 100 }] },
        { id: 'c3', tipo_dte: 33, folio: 3, fecha_emision: '2026-02-02', emisor: null, totales: null },
        { id: 'c4', tipo_dte: 33, folio: 4, fecha_emision: '2026-02-03', emisor: { rut: '3-5', razon_social: 'B' }, totales: { total: 100 } },
        { id: 'c5', tipo_dte: 33, folio: 5, fecha_emision: '2026-02-04', emisor: { rut: '4-3', razon_social: 'B' }, totales: { total: 100 } },
      ],
    },
    proveedores: { items: [{ rut: '1-9', razon_social: null }, { razon_social: 'sin rut' }, { rut: '9-9', razon_social: 'Solo en el maestro' }] },
    productos: { items: [{ codigo: 'P1', nombre: 'Uno', precio: null }, { codigo: 'P2', nombre: 'Dos', alias: ['Dos', 'DOS grande'], precio: { ultimo: 10 } }] },
    ventas: null,
  };
  const almacen = { leer: (nombre) => json[nombre] ?? null, estado: () => ({ fase: 'listo' }) };
  const consultas = crearConsultas(almacen, { hoy: '2026-12-14' });
  const resumen = consultas.resumen();
  assert.deepEqual(resumen.empresa, { rut: null, razon_social: null, giro: null, comuna: null });
  assert.equal(resumen.cifras.compras, 700);
  assert.deepEqual(resumen.conteos, { ventas: 0, compras: 5, guias: 0, clientes: 0, proveedores: 5, productos: 2 });

  for (const orden of ['folio', 'tipo', 'contraparte', 'total']) {
    const lista = consultas.listar('compras', { orden });
    assert.equal(lista.total, 5, orden);
    assert.equal(new Set(lista.filas.map((f) => f.id)).size, 5);
  }
  const lista = consultas.listar('compras', {});
  assert.equal(lista.filas.find((f) => f.id === 'c1').total, null);
  assert.equal(lista.filas.find((f) => f.id === 'c3').contraparte.rut, null);
  // Sin nombre, la opción del filtro dice el RUT; a igual conteo y nombre, manda el RUT.
  const opciones = lista.filtros.opciones.contraparte;
  assert.equal(opciones.find((o) => o.valor === '2-7').texto, '2-7');
  assert.deepEqual(opciones.filter((o) => o.texto === 'B').map((o) => o.valor), ['3-5', '4-3']);

  // El proveedor que solo está en el maestro, y el que solo está en los documentos.
  const proveedores = consultas.listar('proveedores', { orden: 'ultimo' });
  assert.equal(proveedores.total, 5);
  assert.deepEqual(consultas.ficha('proveedores', '9-9').cifras, { monto: 0, fuera: 0, documentosFuera: 0, documentos: 0, primero: null, ultimo: null });
  const conDetalle = consultas.ficha('proveedores', '2-7');
  assert.deepEqual(conDetalle.productos.map((p) => [p.codigo, p.nombre, p.cantidad, p.monto]), [[null, 'Clavos', 2, 100], [null, null, 0, 0]]);
  assert.equal(consultas.ficha('proveedores', '1-9').contraparte.razon_social, null);

  const productos = consultas.listar('productos', { orden: 'precio' });
  assert.deepEqual(productos.filas.map((p) => p.codigo), ['P2', 'P1']);
  const uno = consultas.ficha('productos', 'P1');
  assert.deepEqual(uno.alias, []);
  assert.deepEqual(uno.cifras, { monto: 0, cantidad: 0, documentos: 0, primero: null, ultimo: null });
  assert.deepEqual(consultas.ficha('productos', 'P2').alias, ['DOS grande']);
  assert.equal(resumen.catalogo.normalizado, true);
});

test('con ventas a medias: líneas sin cantidad, monto ni precio, y referencias sin fecha', () => {
  const empresa = { rut: '11111111-1', razon_social: 'Yo' };
  const json = {
    ventas: {
      empresa,
      items: [
        { id: 'v1', tipo_dte: 33, folio: 1, fecha_emision: '2026-03-01', emisor: empresa, receptor: { rut: '5-1', razon_social: 'Cliente' }, totales: { total: 100 }, detalle: [{ linea: 1, codigo_producto: 'P1', nombre: 'Uno' }, { linea: 2, codigo_producto: 'P1', cantidad: 2, monto: 50, precio_unitario: 25 }] },
        { id: 'v2', tipo_dte: 61, folio: 2, emisor: empresa, receptor: { rut: '5-1' }, totales: { total: 10 }, referencias: [{ tipo_doc: '33', folio: '1' }] },
        { id: 'v3', tipo_dte: 33, folio: 3, fecha_emision: '2026-03-02', emisor: empresa, receptor: { rut: '6-K', razon_social: 'Otro' }, totales: { total: 100 }, detalle: [{ linea: 1, codigo_producto: 'P1', cantidad: 1, monto: 50 }] },
        { id: 'v4', tipo_dte: 33, folio: 4, fecha_emision: '2026-03-03', emisor: empresa, receptor: { rut: '7-8', razon_social: 'Tercero' }, totales: { total: 100 }, detalle: [{ linea: 1, codigo_producto: 'P1', cantidad: 1, monto: 50 }] },
      ],
    },
    productos: { items: [{ codigo: 'P1', nombre: 'Uno' }] },
  };
  const consultas = crearConsultas({ leer: (nombre) => json[nombre] ?? null, estado: () => ({ fase: 'listo' }) }, { hoy: '2026-12-14' });
  const p1 = consultas.ficha('productos', 'P1');
  assert.deepEqual(p1.precios.map((p) => p.precio), [25]);
  assert.equal(p1.movimientos.total, 4);
  assert.deepEqual(p1.cifras, { monto: 150, cantidad: 4, documentos: 3, primero: '2026-03-01', ultimo: '2026-03-03' });
  // Dos clientes con el mismo monto: por RUT.
  assert.deepEqual(p1.clientes.map((c) => c.rut), ['5-1', '6-K', '7-8']);
  const factura = consultas.documento('ventas', 'v1');
  assert.deepEqual(factura.referidoPor, []);
  const ficha = consultas.ficha('clientes', '5-1');
  assert.deepEqual(ficha.productos.map((p) => [p.codigo, p.nombre, p.cantidad, p.monto]), [['P1', 'Uno', 2, 50]]);
});
