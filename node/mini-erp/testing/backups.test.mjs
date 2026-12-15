// La fábrica de respaldos se prueba contra el importador de verdad: lo que arma tiene que ser un respaldo
// que el Mini ERP acepta, con las reglas del respaldo real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importarRespaldo } from '../import.mjs';
import { abrirAlmacen } from '../store.mjs';
import { CASOS, RUT, armarRespaldo, azar, descripcionAlAzar, netoComoElRespaldo, respaldoDe, rutDe } from './backups.mjs';

const EJEMPLO = await readFile(new URL('../../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));

async function importar(zip) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-fabrica-'));
  const almacen = abrirAlmacen(carpeta);
  const resumen = await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
  return { almacen, resumen, borrar: () => rm(carpeta, { recursive: true, force: true }) };
}

// La regla del generador del respaldo: cantidad_documentos y monto_total de cada contraparte salen de sus documentos,
// y en el monto las notas de crédito (61 y 112) restan.
function contrapartesCoherentes(almacen) {
  for (const [maestro, libro, lado] of [['clientes', 'ventas', 'receptor'], ['proveedores', 'compras', 'emisor']]) {
    const documentos = almacen.leer(libro).items;
    const contrapartes = almacen.leer(maestro).items;
    assert.deepEqual(new Set(contrapartes.map((c) => c.rut)), new Set(documentos.map((d) => d[lado].rut)), `${maestro}: uno por cada RUT de ${libro}`);
    for (const c of contrapartes) {
      const suyos = documentos.filter((d) => d[lado].rut === c.rut);
      assert.equal(c.cantidad_documentos, suyos.length, `${maestro} ${c.rut}: cantidad_documentos`);
      assert.ok(Math.abs(c.monto_total - netoComoElRespaldo(suyos)) < 0.001, `${maestro} ${c.rut}: monto_total`);
    }
  }
}

test('rutDe calcula el dígito verificador, con 0 y con K', () => {
  assert.equal(rutDe(11111111), '11111111-1');
  assert.equal(rutDe(12345678), '12345678-5');
  assert.equal(rutDe(77777777), '77777777-7');
  assert.equal(rutDe(10000013), '10000013-K');
  assert.equal(rutDe(10000004), '10000004-0');
});

test('la misma semilla da el mismo respaldo, y otra semilla da otro', () => {
  assert.deepEqual(descripcionAlAzar(42), descripcionAlAzar(42));
  assert.notDeepEqual(descripcionAlAzar(42), descripcionAlAzar(43));
  assert.ok(armarRespaldo(descripcionAlAzar(42)).equals(armarRespaldo(descripcionAlAzar(42))));
  const r = azar(1);
  for (let i = 0; i < 1000; i++) assert.ok([3, 4, 5].includes(r.entre(3, 5)));
});

test('el respaldo de ejemplo del SDK cumple la regla que la fábrica copia', async () => {
  const { almacen, borrar } = await importar(EJEMPLO);
  try {
    contrapartesCoherentes(almacen);
  } finally {
    await borrar();
  }
});

for (const caso of Object.keys(CASOS).filter((c) => c !== 'grande')) {
  test(`el caso «${caso}» es un respaldo que el importador acepta, con sus contrapartes coherentes`, async () => {
    const { almacen, resumen, borrar } = await importar(respaldoDe(caso));
    try {
      assert.equal(resumen.empresa.rut, RUT);
      contrapartesCoherentes(almacen);
      // Toda línea de venta lleva el código de un producto del catálogo, y todo producto tiene alguna línea.
      const codigos = new Set(almacen.leer('productos').items.map((p) => p.codigo));
      const usados = new Set(almacen.leer('ventas').items.flatMap((d) => d.detalle.map((l) => l.codigo_producto)));
      assert.deepEqual(usados, codigos);
      for (const d of almacen.leer('compras').items) for (const l of d.detalle) assert.ok(!Object.hasOwn(l, 'codigo_producto'));
    } finally {
      await borrar();
    }
  });
}

test('diez respaldos al azar se importan y son coherentes', async () => {
  for (let semilla = 100; semilla < 110; semilla++) {
    const { almacen, borrar } = await importar(armarRespaldo(descripcionAlAzar(semilla, { documentos: 40, meses: 18, desde: '2025-06' })));
    try {
      contrapartesCoherentes(almacen);
    } catch (error) {
      error.message = `semilla ${semilla}: ${error.message}`;
      throw error;
    } finally {
      await borrar();
    }
  }
});

test('el caso «grande» trae 20.000 documentos', () => {
  const { ventas, compras } = CASOS.grande();
  assert.equal(ventas.length + compras.length, 20_001);
});

test('casos con sus archivos: sin PDF, con faltantes y con el XML en ISO-8859-1', async () => {
  const sinPdf = await importar(respaldoDe('sin_pdf'));
  const conFaltantes = await importar(respaldoDe('con_faltantes'));
  const latin1 = await importar(respaldoDe('xml_latin1'));
  try {
    const venta = sinPdf.almacen.leer('ventas').items[0];
    assert.equal(sinPdf.almacen.archivo('emitidos', venta.id, 'pdf'), null);
    assert.ok(sinPdf.almacen.archivo('emitidos', venta.id, 'xml'));
    assert.equal(conFaltantes.almacen.leer('faltantes').items.length, 2);
    const xml = latin1.almacen.archivo('emitidos', latin1.almacen.leer('ventas').items[0].id, 'xml');
    assert.ok(xml.includes(Buffer.from('Señor Ñandú', 'latin1')));
  } finally {
    await Promise.all([sinPdf.borrar(), conFaltantes.borrar(), latin1.borrar()]);
  }
});
