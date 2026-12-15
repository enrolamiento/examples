// Las cuentas de analytics.mjs: las cifras exactas del respaldo de ejemplo, la consistencia con el
// monto_total del respaldo en todos los casos de la fábrica, la tabla de tipos, las monedas, el período,
// las referencias y el «hoy» que entra por parámetro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import {
  TIPOS_DE_DTE,
  catalogoDe,
  cifrasDe,
  entraEnLaSuma,
  fueraDeLasCifras,
  idReferido,
  masVendidosDe,
  mejoresClientesDe,
  mesDe,
  mesesEntre,
  monedaDe,
  nombreDelMes,
  periodoAnteriorDe,
  periodoDe,
  plazoDe,
  porContraparte,
  porMesDe,
  referencias,
  sumarMeses,
  textoComparable,
  tipoDe,
  totalConSigno,
  variacion,
  vencimientosDe,
} from './analytics.mjs';
import { CASOS, CLIENTES, NOTAS_DE_CREDITO, archivosDelRespaldo, descripcionAlAzar, netoComoElRespaldo } from './testing/backups.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const TODO = { desde: '0000-01', hasta: '9999-12' };

// Los JSON de un respaldo, por nombre: { ventas, compras, clientes, proveedores, productos, faltantes } con
// sus items (sin archivo, una lista vacía). Del .zip, o directo de la fábrica, sin pasar por el disco.
function jsonDe(archivos) {
  const json = {};
  for (const [ruta, bytes] of Object.entries(archivos)) {
    const nombre = /^[^/]+\/([a-z]+)\.json$/.exec(ruta)?.[1];
    if (nombre) json[nombre] = JSON.parse(strFromU8(bytes)).items;
  }
  for (const nombre of ['ventas', 'compras', 'clientes', 'proveedores', 'productos', 'faltantes']) json[nombre] ??= [];
  return json;
}
const ejemplo = jsonDe(unzipSync(new Uint8Array(EJEMPLO)));
const deLaFabrica = (descripcion) => jsonDe(archivosDelRespaldo(descripcion));

test('con el respaldo de ejemplo: las cifras que conoce la empresa', () => {
  const periodo = periodoDe([...ejemplo.ventas, ...ejemplo.compras], { hoy: '2026-12-14' });
  assert.deepEqual(periodo, { desde: '2025-11', hasta: '2026-10', anios: [2026], anio: null });
  const cifras = cifrasDe(ejemplo, periodo);
  assert.equal(cifras.ventas, 2_185_049);
  assert.equal(cifras.compras, 3_770_944);
  assert.equal(cifras.ivaDebito, 336_899);
  assert.equal(cifras.ivaCredito, 573_344);
  assert.equal(cifras.documentos, 30);
  // Vendido a crédito: las facturas con forma de pago 2, menos las notas de crédito que corrigen una de
  // ellas. Las notas del ejemplo dicen forma de pago 1 (contado): manda la factura que corrigen, no la nota.
  const creditoPorFolio = new Map(ejemplo.ventas.filter((d) => !NOTAS_DE_CREDITO.includes(d.tipo_dte)).map((d) => [`${d.tipo_dte}/${d.folio}`, d.forma_pago === 2]));
  const notas = ejemplo.ventas.filter((d) => NOTAS_DE_CREDITO.includes(d.tipo_dte));
  assert.ok(notas.length > 0 && notas.every((n) => n.forma_pago !== 2), 'el ejemplo tiene notas de crédito que no dicen crédito');
  const aMano =
    ejemplo.ventas.filter((d) => !NOTAS_DE_CREDITO.includes(d.tipo_dte) && d.forma_pago === 2).reduce((s, d) => s + d.totales.total, 0) -
    notas.filter((n) => n.referencias.some((r) => creditoPorFolio.get(`${Number(r.tipo_doc)}/${Number(r.folio)}`))).reduce((s, n) => s + n.totales.total, 0);
  assert.equal(cifras.aCredito, aMano);
  assert.equal(cifras.aCredito, 1_695_268);
  // Lo vendido a crédito nunca pasa de las ventas.
  assert.ok(cifras.aCredito <= cifras.ventas);
});

test('lo vendido a crédito resta la nota de crédito que corrige una venta a crédito, aunque la nota no traiga forma de pago', () => {
  const emisor = { rut: '11111111-1' };
  const doc = (tipo, folio, total, extra = {}) => ({ id: `11111111-1_${tipo}_${folio}`, tipo_dte: tipo, folio, fecha_emision: '2026-05-10', emisor, receptor: { rut: '22222222-2' }, totales: { total, iva: 0 }, ...extra });
  const ventas = [
    doc(33, 1, 1000, { forma_pago: 2 }),
    doc(33, 2, 500, { forma_pago: 1 }),
    // Corrige la factura a crédito, sin forma de pago, como las del facturador gratuito: resta.
    doc(61, 7, 300, { referencias: [{ tipo_doc: '33', folio: '1' }] }),
    // Corrige la de contado: no resta de lo vendido a crédito.
    doc(61, 8, 100, { referencias: [{ tipo_doc: 33, folio: 2 }] }),
    // No se encuentra lo que corrige: manda su propia forma de pago.
    doc(61, 9, 50, { forma_pago: 2, referencias: [{ tipo_doc: 33, folio: 999 }] }),
  ];
  const cifras = cifrasDe({ ventas, compras: [] }, { desde: '2026-01', hasta: '2026-12', anio: 2026 });
  assert.equal(cifras.ventas, 1000 + 500 - 300 - 100 - 50);
  assert.equal(cifras.aCredito, 1000 - 300 - 50);
});

test('con el respaldo de ejemplo: los seis meses con documentos, dentro de doce', () => {
  const periodo = periodoDe([...ejemplo.ventas, ...ejemplo.compras], { hoy: '2026-12-14' });
  const meses = porMesDe(ejemplo, periodo);
  assert.equal(meses.length, 12);
  assert.deepEqual(meses.filter((m) => m.ventas !== 0 || m.compras !== 0).map((m) => m.mes), ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
  assert.equal(meses.reduce((s, m) => s + m.ventas, 0), 2_185_049);
  assert.equal(meses.reduce((s, m) => s + m.compras, 0), 3_770_944);
  assert.deepEqual(meses.find((m) => m.mes === '2026-05'), { mes: '2026-05', ventas: 537_559, compras: 1_717_884 });
});

test('con el respaldo de ejemplo: los cinco mejores clientes y los cinco más vendidos', () => {
  const periodo = periodoDe(ejemplo.ventas, {});
  const nombres = new Map(ejemplo.clientes.map((c) => [c.rut, c.razon_social]));
  const mejores = mejoresClientesDe(ejemplo.ventas, periodo, { nombres });
  assert.deepEqual(
    mejores.map((c) => [c.rut, c.monto, c.documentos]),
    [
      ['22222222-2', 1_031_004, 5],
      ['33333333-3', 589_264, 4],
      ['55555555-5', 264_204, 4],
      ['44444444-4', 225_577, 5],
      ['66666666-6', 75_000, 2],
    ],
  );
  assert.equal(mejores[0].razon_social, 'Constructora Los Robles SpA');
  // Coinciden con el monto_total de clientes.json: el ejemplo es todo en pesos y de tipos que suman.
  for (const c of mejores) assert.equal(c.monto, ejemplo.clientes.find((x) => x.rut === c.rut).monto_total);

  const productos = new Map(ejemplo.productos.map((p) => [p.codigo, p.nombre]));
  const vendidos = masVendidosDe(ejemplo.ventas, periodo, { nombres: productos });
  assert.deepEqual(
    vendidos.map((p) => [p.codigo, p.monto, p.cantidad]),
    [
      ['PRD-008', 740_600, 140],
      ['PRD-004', 308_310, 19],
      ['PRD-002', 139_970, 3],
      ['PRD-009', 119_970, 3],
      ['PRD-003', 106_190, 31],
    ],
  );
  assert.equal(vendidos[0].nombre, 'Cemento 25 kg');
  // Sin nombre en el catálogo, el código; con otro tope, otra cantidad.
  assert.equal(masVendidosDe(ejemplo.ventas, periodo, { tope: 2 })[0].nombre, 'PRD-008');
  assert.equal(mejoresClientesDe(ejemplo.ventas, periodo, { tope: 2 }).length, 2);
  assert.equal(mejoresClientesDe(ejemplo.ventas, periodo)[0].razon_social, 'Constructora Los Robles SpA');
});

// La regla del generador del respaldo, desde los documentos: lo que entra en las cifras más lo que queda fuera es el
// monto_total de cada contraparte; la cantidad y las fechas, las suyas.
function consistente(json, donde) {
  for (const [maestro, libro, lado] of [['clientes', 'ventas', 'receptor'], ['proveedores', 'compras', 'emisor']]) {
    const calculado = porContraparte(json[libro], lado);
    assert.equal(calculado.size, json[maestro].length, `${donde}: ${maestro}, uno por RUT`);
    let enLasCifras = 0;
    for (const c of json[maestro]) {
      const mio = calculado.get(c.rut);
      assert.ok(mio, `${donde}: ${maestro} ${c.rut} sin documentos`);
      assert.ok(Math.abs(mio.monto + mio.fuera - c.monto_total) < 0.001, `${donde}: ${maestro} ${c.rut}: ${mio.monto} + ${mio.fuera} ≠ ${c.monto_total}`);
      assert.equal(mio.documentos, c.cantidad_documentos, `${donde}: ${maestro} ${c.rut}: documentos`);
      assert.equal(mio.primero, c.primer_documento, `${donde}: ${maestro} ${c.rut}: primero`);
      assert.equal(mio.ultimo, c.ultimo_documento, `${donde}: ${maestro} ${c.rut}: último`);
      enLasCifras += mio.monto;
    }
    // Y la cifra del libro, en toda la historia, es la suma de lo que entra de cada contraparte.
    assert.ok(Math.abs(cifrasDe({ ventas: [], compras: [], [libro]: json[libro] }, TODO)[libro] - enLasCifras) < 0.001, `${donde}: ${libro} total`);
  }
}

test('consistencia: el respaldo de ejemplo del SDK', () => consistente(ejemplo, 'ejemplo'));

for (const caso of Object.keys(CASOS)) {
  test(`consistencia: el caso «${caso}» de la fábrica`, () => consistente(deLaFabrica(CASOS[caso]()), caso));
}

test('consistencia: veinte respaldos al azar', () => {
  for (let semilla = 1; semilla <= 20; semilla++) {
    try {
      consistente(deLaFabrica(descripcionAlAzar(semilla, { documentos: 60, meses: 30, desde: '2024-03' })), `semilla ${semilla}`);
    } catch (error) {
      error.message = `semilla ${semilla}: ${error.message}`;
      throw error;
    }
  }
});

test('la tabla de tipos: las notas de crédito restan, las de débito suman, la guía y lo desconocido no entran', () => {
  for (const [tipo, { signo, suma, nombre }] of Object.entries(TIPOS_DE_DTE)) {
    assert.equal(signo, NOTAS_DE_CREDITO.includes(Number(tipo)) ? -1 : 1, `tipo ${tipo}: el signo del generador`);
    assert.equal(typeof suma, 'boolean');
    assert.ok(nombre, `tipo ${tipo}: sin nombre`);
  }
  // Los tipos del respaldo están todos en la tabla.
  for (const tipo of [33, 34, 43, 46, 52, 56, 61, 110, 111, 112]) assert.ok(TIPOS_DE_DTE[tipo], `falta el tipo ${tipo}`);
  assert.equal(tipoDe(56).signo, 1);
  assert.equal(tipoDe(111).signo, 1);
  assert.equal(tipoDe(52).suma, false);
  assert.equal(tipoDe(46).suma, false);
  assert.deepEqual(tipoDe(999), { nombre: null, signo: 1, suma: false });
  assert.deepEqual(tipoDe('33'), TIPOS_DE_DTE[33]);
  const nota = { tipo_dte: 61, totales: { total: 1000 } };
  assert.equal(totalConSigno(nota), -1000);
  assert.equal(totalConSigno({ tipo_dte: 33, totales: { total: null } }), 0);
  assert.equal(totalConSigno({ tipo_dte: 33, totales: { total: 'mil' } }), 0);
  assert.equal(totalConSigno({ tipo_dte: 33 }), 0);
});

test('la guía de despacho y el tipo desconocido no suman, y se cuentan aparte', () => {
  for (const [caso, tipo] of [['con_guias', 52], ['tipo_desconocido', 999]]) {
    const json = deLaFabrica(CASOS[caso]());
    const cifras = cifrasDe(json, TODO);
    const queSuman = json.ventas.filter((d) => d.tipo_dte !== tipo);
    assert.equal(cifras.ventas, netoComoElRespaldo(queSuman), caso);
    assert.equal(cifras.documentos, json.ventas.length, `${caso}: el documento se cuenta, aunque no sume`);
    const { fueraDeSuma, otrasMonedas } = fueraDeLasCifras(json.ventas, TODO);
    assert.deepEqual(otrasMonedas, []);
    assert.equal(fueraDeSuma.length, 1, caso);
    assert.equal(fueraDeSuma[0].tipo, tipo);
    assert.equal(fueraDeSuma[0].documentos, 1);
  }
  assert.equal(fueraDeLasCifras(deLaFabrica(CASOS.con_guias()).ventas, TODO).fueraDeSuma[0].nombre, 'Guía de Despacho Electrónica');
  // Sin nombre en la tabla ni en el documento, null: la pantalla dirá el número.
  assert.equal(fueraDeLasCifras(deLaFabrica(CASOS.tipo_desconocido()).ventas, TODO).fueraDeSuma[0].nombre, null);
  const conNombre = [{ tipo_dte: 801, tipo_dte_nombre: 'Orden de compra', fecha_emision: '2026-01-01', totales: { total: 1 } }];
  assert.equal(fueraDeLasCifras(conNombre, TODO).fueraDeSuma[0].nombre, 'Orden de compra');
  // Varios tipos fuera, en orden de número.
  const varios = [52, 999, 46].map((tipo_dte, i) => ({ tipo_dte, fecha_emision: `2026-01-0${i + 1}`, totales: { total: 1 } }));
  assert.deepEqual(fueraDeLasCifras(varios, TODO).fueraDeSuma.map((f) => f.tipo), [46, 52, 999]);
});

test('monedas: solo los pesos entran al total; lo demás se cuenta con su moneda', () => {
  const json = deLaFabrica(CASOS.varias_monedas());
  const cifras = cifrasDe(json, TODO);
  const enPesos = json.ventas.filter((d) => d.moneda === 'CLP');
  assert.equal(cifras.ventas, netoComoElRespaldo(enPesos));
  assert.equal(cifras.ivaDebito, enPesos.reduce((s, d) => s + d.totales.iva, 0));
  const { otrasMonedas, fueraDeSuma } = fueraDeLasCifras(json.ventas, TODO);
  assert.deepEqual(fueraDeSuma, []);
  assert.equal(otrasMonedas.length, 1);
  assert.equal(otrasMonedas[0].moneda, 'USD');
  assert.equal(otrasMonedas[0].documentos, 2);
  // La factura de exportación suma y su nota de crédito resta, en dólares.
  assert.equal(otrasMonedas[0].monto, 100 * 12.5 - 4 * 12.5);
  // Sin moneda, el documento es en pesos; varias monedas, en orden.
  assert.equal(monedaDe({}), 'CLP');
  assert.equal(monedaDe({ moneda: '' }), 'CLP');
  // El respaldo copia TpoMoneda del XML: una exportación en pesos dice «PESO CL», y suma.
  assert.equal(monedaDe({ moneda: 'PESO CL' }), 'CLP');
  assert.equal(monedaDe({ moneda: 'DOLAR USA' }), 'DOLAR USA');
  const enPesosChilenos = { tipo_dte: 110, moneda: 'PESO CL', fecha_emision: '2026-01-01', totales: { total: 1000, iva: 0 } };
  assert.equal(entraEnLaSuma(enPesosChilenos), true);
  assert.equal(cifrasDe({ ventas: [enPesosChilenos], compras: [] }, TODO).ventas, 1000);
  assert.deepEqual(fueraDeLasCifras([enPesosChilenos], TODO).otrasMonedas, []);
  assert.equal(entraEnLaSuma({ tipo_dte: 33 }), true);
  const mezcla = ['USD', 'EUR', 'USD'].map((moneda) => ({ tipo_dte: 110, moneda, fecha_emision: '2026-01-01', totales: { total: 10 } }));
  assert.deepEqual(fueraDeLasCifras(mezcla, TODO).otrasMonedas.map((m) => [m.moneda, m.documentos]), [['EUR', 1], ['USD', 2]]);
  // Una guía en dólares cuenta como guía, no como moneda: cada documento cae en un solo lado.
  const guia = [{ tipo_dte: 52, moneda: 'USD', fecha_emision: '2026-01-01', totales: { total: 1 } }];
  assert.deepEqual(fueraDeLasCifras(guia, TODO).otrasMonedas, []);
});

test('el período: doce meses, el cambio de año y los meses sin documentos en cero', () => {
  const documentos = [
    { tipo_dte: 33, fecha_emision: '2025-11-30', totales: { total: 100 } },
    { tipo_dte: 33, fecha_emision: '2026-02-01', totales: { total: 50 } },
  ];
  const periodo = periodoDe(documentos, {});
  assert.deepEqual(periodo, { desde: '2025-03', hasta: '2026-02', anios: [2025, 2026], anio: null });
  const meses = porMesDe({ ventas: documentos }, periodo);
  assert.deepEqual(meses.map((m) => m.mes), ['2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(meses.map((m) => m.ventas), [0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 50]);
  assert.ok(meses.every((m) => m.compras === 0));
  // Con un año elegido: ese año de enero a diciembre.
  const de2025 = periodoDe(documentos, { anio: '2025' });
  assert.deepEqual(de2025, { desde: '2025-01', hasta: '2025-12', anios: [2025, 2026], anio: 2025 });
  assert.equal(cifrasDe({ ventas: documentos, compras: [] }, de2025).ventas, 100);
  assert.equal(periodoDe(documentos, { anio: 2026 }).hasta, '2026-12');
  // Un año sin documentos, o algo que no es un año, se ignora.
  for (const anio of ['2019', 'abc', '', '2025.5', null, undefined]) assert.equal(periodoDe(documentos, { anio }).anio, null, `anio ${anio}`);
  // Sin documentos, los doce meses terminan en el de hoy; sin hoy, en una fecha fija y no en el reloj.
  assert.deepEqual(periodoDe([], { hoy: '2026-12-14' }), { desde: '2026-01', hasta: '2026-12', anios: [], anio: null });
  assert.equal(periodoDe([], {}).hasta, '1970-01');
  assert.equal(periodoDe([]).hasta, '1970-01');
  // Fechas sin forma de fecha no cuentan para ningún mes.
  const raros = [{ tipo_dte: 33, fecha_emision: null, totales: { total: 1 } }, { tipo_dte: 33, fecha_emision: '26-1-1', totales: { total: 1 } }];
  assert.equal(cifrasDe({ ventas: raros, compras: [] }, TODO).documentos, 0);
});

test('con varios años: el selector tiene cada año y las cifras del año suman las del total', () => {
  const json = deLaFabrica(CASOS.varios_anios());
  const todos = [...json.ventas, ...json.compras];
  const periodo = periodoDe(todos, {});
  assert.deepEqual(periodo.anios, [2022, 2023, 2024, 2025, 2026]);
  assert.equal(periodo.hasta, [...todos].map((d) => d.fecha_emision.slice(0, 7)).sort().at(-1));
  assert.equal(porMesDe(json, periodo).length, 12);
  const porAnio = periodo.anios.map((anio) => cifrasDe(json, periodoDe(todos, { anio })).ventas);
  assert.equal(porAnio.reduce((a, b) => a + b, 0), cifrasDe(json, TODO).ventas);
});

test('los meses: cortados del texto, sin Date', () => {
  assert.equal(mesDe('2026-05-06'), '2026-05');
  assert.equal(mesDe('2026-05'), '2026-05');
  for (const raro of ['2026-13-01', '2026-00-01', '2026-5-1', '', null, 20260506, 'mayo']) assert.equal(mesDe(raro), null, String(raro));
  assert.equal(sumarMeses('2025-12', 1), '2026-01');
  assert.equal(sumarMeses('2026-01', -1), '2025-12');
  assert.equal(sumarMeses('2026-10', -11), '2025-11');
  assert.deepEqual(mesesEntre('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(mesesEntre('2026-02', '2026-01'), []);
  assert.equal(nombreDelMes('2026-05'), 'mayo de 2026');
  assert.equal(nombreDelMes('2025-12'), 'diciembre de 2025');
});

test('referencias: la nota de crédito aparece en la factura que refiere, en los dos sentidos', () => {
  const { refiereA, referidoPor } = referencias(ejemplo.ventas);
  assert.deepEqual(referidoPor.get('11111111-1_33_1205'), ['11111111-1_61_51']);
  const suya = refiereA.get('11111111-1_61_51');
  assert.equal(suya.length, 1);
  assert.equal(suya[0].existe, true);
  assert.equal(suya[0].id, '11111111-1_33_1205');
  assert.equal(suya[0].razon, 'Devolución de 10 sacos');
  assert.deepEqual(refiereA.get('11111111-1_33_1201'), []);
  // En compras, la nota del proveedor refiere a una factura del mismo proveedor.
  const compras = referencias(ejemplo.compras);
  assert.equal([...compras.referidoPor.values()].flat().length, 1);
});

test('referencias: la que apunta a un folio ausente, o a algo que no es un DTE, no rompe', () => {
  const json = deLaFabrica(CASOS.nc_a_folio_ausente());
  const { refiereA, referidoPor } = referencias(json.ventas);
  const [nota] = json.ventas;
  assert.deepEqual(refiereA.get(nota.id).map((r) => [r.existe, r.id, r.folio]), [[false, null, '99999']]);
  assert.equal(referidoPor.size, 0);
  // Las del caso hostil, sin tipo ni folio numéricos: ninguna existe.
  const hostil = deLaFabrica(CASOS.hostil());
  for (const suyas of referencias(hostil.ventas).refiereA.values()) for (const r of suyas) assert.equal(r.existe, false);
  // Formas raras: ceros a la izquierda, espacios, sin emisor, sin referencias, referencia a sí mismo.
  const factura = { id: '11111111-1_33_7', emisor: { rut: '11111111-1' } };
  assert.equal(idReferido(factura, { tipo_doc: ' 33 ', folio: '007' }), '11111111-1_33_7');
  assert.equal(idReferido(factura, { tipo_doc: '801', folio: 'OC-12' }), null);
  assert.equal(idReferido({}, { tipo_doc: '33', folio: '7' }), null);
  assert.equal(idReferido(factura, null), null);
  const raros = referencias([{ ...factura, referencias: [{ tipo_doc: '33', folio: '7' }] }, { id: 'x', referencias: 'no es lista' }]);
  assert.deepEqual(raros.refiereA.get(factura.id)[0].existe, false);
  assert.deepEqual(raros.refiereA.get('x'), []);
});

test('hoy entra por parámetro: un vencimiento el mismo día, el anterior y el siguiente', () => {
  assert.equal(plazoDe('2026-12-14', '2026-12-14'), 'hoy');
  assert.equal(plazoDe('2026-12-13', '2026-12-14'), 'pasada');
  assert.equal(plazoDe('2026-12-15', '2026-12-14'), 'futura');
  // Hoy con hora: vale el día.
  assert.equal(plazoDe('2026-12-14', '2026-12-14T23:59:59'), 'hoy');
  for (const raro of [null, '', '14-12-2026', 20261214]) assert.equal(plazoDe(raro, '2026-12-14'), null);
  assert.equal(plazoDe('2026-12-14', undefined), null);

  const venta = (vencimiento, extras = {}) => ({ tipo_dte: 33, forma_pago: 2, fecha_emision: '2026-12-01', fecha_vencimiento: vencimiento, moneda: 'CLP', totales: { total: 1000 }, ...extras });
  const ventas = [
    venta('2026-12-13'),
    venta('2026-12-14'),
    venta('2026-12-15'),
    venta('2026-12-15', { tipo_dte: 61, totales: { total: 300 } }),
    venta('2026-12-15', { forma_pago: 1 }),
    venta(null),
    venta('2026-12-15', { moneda: 'USD' }),
  ];
  assert.deepEqual(vencimientosDe(ventas, '2026-12-14'), { pasada: { documentos: 1, monto: 1000 }, hoy: { documentos: 1, monto: 1000 }, futura: { documentos: 2, monto: 700 } });
  // Otro hoy, otra respuesta: no se mira el reloj.
  assert.deepEqual(vencimientosDe(ventas, '2027-01-01').pasada, { documentos: 4, monto: 2700 });
  assert.deepEqual(vencimientosDe(ventas, '2026-01-01').futura, { documentos: 4, monto: 2700 });
});

test('el catálogo: normalizado si reúne nombres distintos; sin normalizar, no', () => {
  const delEjemplo = catalogoDe(ejemplo.productos);
  assert.equal(delEjemplo.normalizado, true);
  assert.equal(delEjemplo.productos, 12);
  assert.ok(delEjemplo.reunidos > 0 && delEjemplo.alias >= delEjemplo.reunidos);

  const sinNormalizar = deLaFabrica(CASOS.catalogo_sin_normalizar()).productos;
  assert.deepEqual(catalogoDe(sinNormalizar), { normalizado: false, productos: 3, alias: 0, reunidos: 0 });
  // El mismo respaldo, normalizado: el cemento reúne sus dos nombres.
  const normalizado = deLaFabrica({ ...CASOS.catalogo_sin_normalizar(), catalogo: 'normalizado' }).productos;
  assert.deepEqual(catalogoDe(normalizado), { normalizado: true, productos: 2, alias: 1, reunidos: 1 });
  // Nombres que solo cambian en mayúsculas, tildes o puntuación no cuentan como reunidos.
  assert.equal(catalogoDe([{ nombre: 'Pintura látex', alias: ['PINTURA LATEX', 'pintura  látex.'] }]).normalizado, false);
  assert.equal(catalogoDe([{ nombre: 'Clavo', alias: 'no es lista' }]).normalizado, false);
  // Quien sabe el modo por el aviso, manda.
  assert.equal(catalogoDe(ejemplo.productos, { modo: 'sin_normalizar' }).normalizado, false);
  assert.equal(catalogoDe(sinNormalizar, { modo: 'normalizado' }).normalizado, true);
  assert.equal(catalogoDe(ejemplo.productos, { modo: 'otra cosa' }).normalizado, true);
  assert.deepEqual(catalogoDe([]), { normalizado: false, productos: 0, alias: 0, reunidos: 0 });
  assert.equal(textoComparable('  Martillo, «carpintero» 16 OZ '), 'martillo carpintero 16 oz');
  assert.equal(textoComparable(null), '');
});

test('las cuentas con datos raros: sin RUT, sin detalle, líneas sin código ni montos', () => {
  const ventas = [
    { id: 'a', tipo_dte: 33, fecha_emision: '2026-01-02', receptor: {}, totales: { total: 10 } },
    { id: 'b', tipo_dte: 33, fecha_emision: '2026-01-03', receptor: { rut: '1-9', razon_social: 'Uno' }, totales: { total: 10 }, detalle: [{ codigo_producto: null, monto: 5 }, { codigo_producto: 'X', monto: 'cinco', cantidad: null }] },
    { id: 'c', tipo_dte: 33, fecha_emision: null, receptor: { rut: '1-9', razon_social: null }, totales: { total: 10 } },
    { id: 'd', tipo_dte: 33, fecha_emision: '2026-01-04', receptor: null, totales: { total: 10 } },
  ];
  const porRut = porContraparte(ventas, 'receptor');
  assert.deepEqual([...porRut.keys()], ['1-9']);
  assert.deepEqual(porRut.get('1-9'), { rut: '1-9', razon_social: 'Uno', monto: 20, fuera: 0, documentos: 2, primero: '2026-01-03', ultimo: '2026-01-03' });
  // Una línea con monto que no es número cuenta 0 y no se muestra entre los más vendidos.
  assert.deepEqual(masVendidosDe(ventas, TODO), []);
  // Un cliente con neto cero o negativo no es de los mejores.
  const soloNotas = deLaFabrica(CASOS.solo_notas_de_credito());
  assert.deepEqual(mejoresClientesDe(soloNotas.ventas, TODO), []);
  assert.ok(cifrasDe(soloNotas, TODO).ventas < 0);
});

test('el caso de un documento: un cliente, un producto, un mes', () => {
  const json = deLaFabrica(CASOS.un_documento());
  const periodo = periodoDe(json.ventas, {});
  assert.equal(periodo.hasta, '2026-06');
  assert.equal(mejoresClientesDe(json.ventas, periodo)[0].rut, CLIENTES[0].rut);
  assert.deepEqual(masVendidosDe(json.ventas, periodo).map((p) => [p.cantidad, p.monto]), [[2, 2 * 5290]]);
  assert.equal(porMesDe(json, periodo).at(-1).ventas, json.ventas[0].totales.total);
  // Lo fuera del período no entra.
  assert.equal(cifrasDe(json, { desde: '2020-01', hasta: '2020-12' }).ventas, 0);
  assert.deepEqual(mejoresClientesDe(json.ventas, { desde: '2020-01', hasta: '2020-12' }), []);
});

test('periodoAnteriorDe: el mismo período un año antes, solo si los documentos lo cubren entero', () => {
  const periodo = { desde: '2026-01', hasta: '2026-12' };
  const desde = (fecha) => [{ fecha_emision: fecha }, { fecha_emision: '2026-06-01' }];
  assert.deepEqual(periodoAnteriorDe(desde('2025-01-15'), periodo), { desde: '2025-01', hasta: '2025-12' });
  assert.deepEqual(periodoAnteriorDe(desde('2023-07-01'), periodo), { desde: '2025-01', hasta: '2025-12' });
  // La historia empieza en febrero de 2025: comparar contra un enero sin datos exageraría el cambio.
  assert.equal(periodoAnteriorDe(desde('2025-02-01'), periodo), null);
  assert.equal(periodoAnteriorDe([], periodo), null);
  // Cruzando el año.
  assert.deepEqual(periodoAnteriorDe(desde('2020-01-01'), { desde: '2025-06', hasta: '2026-05' }), { desde: '2024-06', hasta: '2025-05' });
});

test('variacion: la fracción del cambio, o null si la anterior es cero o negativa', () => {
  assert.equal(variacion(112, 100), 0.12);
  assert.equal(variacion(50, 100), -0.5);
  assert.equal(variacion(100, 100), 0);
  for (const [a, b] of [[10, 0], [10, -5], [NaN, 1], [1, Infinity]]) assert.equal(variacion(a, b), null, `${a} vs ${b}`);
});
