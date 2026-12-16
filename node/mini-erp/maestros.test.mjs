// Clientes, proveedores y productos: el estado de cada contraparte, la participación, las cifras de arriba
// de la lista, lo vendido mes a mes de cada producto y las piezas de la vista (avatar, nombre legible,
// hace cuánto). Las reglas puras sin servidor; las listas, con el almacén y por HTTP.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { concentracion, diasEntre, estadoDeActividad, frecuenciaEnDias, rangoHabitual, ventasPorMesDeProducto } from './analytics.mjs';
import { importarRespaldo } from './import.mjs';
import { crearConsultas } from './queries.mjs';
import { abrirAlmacen } from './store.mjs';
import { CRUDOS, HOSTILES, RUT, armarRespaldo, contraparte, linea } from './testing/backups.mjs';
import { etiquetas, levantarSitio, textoDe } from './testing/site.mjs';
import { miniSerie } from './views/charts.mjs';
import { avatar, colorDe, giroLegible, haceCuanto, iniciales, nombreLegible, nombreSinCodigo, porcentaje, puntoDeEstado } from './views/maestros.mjs';

const carpetas = [];
const abiertos = [];
after(() => Promise.all([...carpetas.map((c) => rm(c, { recursive: true, force: true })), ...abiertos.map((s) => s.cerrar())]));

async function consultasCon(zip, hoy) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-maestros-'));
  carpetas.push(carpeta);
  const almacen = abrirAlmacen(carpeta);
  await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
  return crearConsultas(almacen, { hoy });
}

// Cuatro clientes con su último documento a distinta distancia del 2026-12-15, y uno que solo recibió una
// guía de despacho (no suma).
const HOY = '2026-12-15';
const ACTIVO = contraparte(11111111, 'ACTIVO SPA', 'VENTA AL POR MAYOR');
const EN_RIESGO = contraparte(12121212, 'En Riesgo Ltda.');
const INACTIVO = contraparte(13131313, 'INACTIVO S A');
const SIN_VENTAS = contraparte(14141414, 'Solo Guías SpA');
const NUEVO = contraparte(15151515, 'Nuevo EIRL');
// Las fechas van a tantos días de `hoy`: con HOY son las de siempre (del 2026-11-20 al 2025-03-01), y el
// sitio, que cuenta los días con la fecha de la máquina, recibe el día de hoy y ve las mismas distancias.
const antesDe = (hoy, dias) => {
  const [a, m, d] = hoy.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias)).toISOString().slice(0, 10);
};
const hoyDeLaMaquina = () => {
  const ahora = new Date();
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
};
const RESPALDO = (hoy = HOY) =>
  armarRespaldo({
    ventas: [
      { folio: 1, fecha: antesDe(hoy, 25), contraparte: ACTIVO, lineas: [linea('Pellet (0040)', 10, 1000, { codigo: '0040' })] },
      { folio: 2, fecha: antesDe(hoy, 654), contraparte: ACTIVO, lineas: [linea('Pellet (0040)', 5, 1000, { codigo: '0040' })] },
      { folio: 3, fecha: antesDe(hoy, 197), contraparte: EN_RIESGO, lineas: [linea('Flete', 1, 3000, { codigo: 'SRV-1' })] },
      { folio: 4, fecha: antesDe(hoy, 562), contraparte: INACTIVO, lineas: [linea('Flete', 1, 1000, { codigo: 'SRV-1' })] },
      { tipo: 52, folio: 5, fecha: antesDe(hoy, 14), contraparte: SIN_VENTAS, lineas: [linea('Flete', 1, 1000, { codigo: 'SRV-1' })] },
      { folio: 6, fecha: antesDe(hoy, 5), contraparte: NUEVO, lineas: [linea('Pellet (0040)', 1, 6000, { codigo: '0040' })] },
    ],
  });

test('el respaldo de estas pruebas, con HOY, trae las fechas de siempre', () => {
  assert.deepEqual([25, 654, 197, 562, 14, 5].map((d) => antesDe(HOY, d)), ['2026-11-20', '2025-03-01', '2026-06-01', '2025-06-01', '2026-12-01', '2026-12-10']);
  assert.equal(antesDe('2027-03-01', 1), '2027-02-28');
});

test('diasEntre cuenta días civiles, con años bisiestos, y no inventa fechas', () => {
  assert.equal(diasEntre('2026-01-01', '2026-12-15'), 348);
  assert.equal(diasEntre('2024-02-28', '2024-03-01'), 2);
  assert.equal(diasEntre('2023-02-28', '2023-03-01'), 1);
  assert.equal(diasEntre('2026-12-15', '2026-12-01'), -14);
  assert.equal(diasEntre('1970-01-01', '1970-01-01'), 0);
  for (const malo of [null, undefined, '', '2026-13-01', 'ayer', 20261201]) assert.equal(diasEntre(malo, '2026-12-15'), null, String(malo));
});

test('estadoDeActividad: activo hasta 90 días, en riesgo hasta 365, inactivo después; sin montos aparte', () => {
  const con = (ultimo, monto = 1) => estadoDeActividad({ monto, ultimo }, HOY);
  assert.equal(con('2026-12-15'), 'activo');
  assert.equal(con('2026-09-16'), 'activo', '90 días');
  assert.equal(con('2026-09-15'), 'en_riesgo', '91 días');
  assert.equal(con('2025-12-15'), 'en_riesgo', '365 días');
  assert.equal(con('2025-12-14'), 'inactivo', '366 días');
  assert.equal(con(null), 'inactivo');
  assert.equal(con('2026-12-01', 0), 'sin_montos');
  assert.equal(con('2026-12-01', -500), 'activo', 'un neto negativo sí tuvo movimiento');
});

test('concentracion: lo que suman los cinco mayores sobre el total positivo', () => {
  assert.equal(concentracion([10, 5, 3, 1, 1, 0]), 1);
  assert.equal(concentracion([5, 4, 3, 2, 1, 5]), 0.95);
  assert.equal(concentracion([-3, 0, NaN]), null);
  assert.equal(concentracion([]), null);
  assert.equal(concentracion([1, 1, 1], 1), 1 / 3);
});

test('ventasPorMesDeProducto: neto de notas de crédito, solo lo que suma y solo dentro del período', () => {
  const doc = (tipo, fecha, codigo, monto) => ({ id: `${tipo}-${fecha}-${codigo}`, tipo_dte: tipo, fecha_emision: fecha, totales: { total: monto }, detalle: [{ codigo_producto: codigo, monto, cantidad: 1 }] });
  const ventas = [doc(33, '2026-01-10', 'A', 100), doc(33, '2026-03-02', 'A', 50), doc(61, '2026-03-20', 'A', 20), doc(52, '2026-02-01', 'A', 999), doc(33, '2025-12-31', 'A', 7), doc(33, '2026-02-01', 'B', 5)];
  const series = ventasPorMesDeProducto(ventas, { desde: '2026-01', hasta: '2026-03' });
  assert.deepEqual(series.get('A'), [100, 0, 30]);
  assert.deepEqual(series.get('B'), [0, 5, 0]);
});

test('las contrapartes traen su estado, sus días sin documentos y su participación; las cifras suman', async () => {
  const consultas = await consultasCon(RESPALDO(), HOY);
  const lista = consultas.listar('clientes', { por_pagina: 500 });
  const de = (c) => lista.filas.find((f) => f.rut === c.rut);
  assert.equal(de(ACTIVO).estado, 'activo');
  assert.equal(de(ACTIVO).dias, 25);
  assert.equal(de(EN_RIESGO).estado, 'en_riesgo');
  assert.equal(de(INACTIVO).estado, 'inactivo');
  assert.equal(de(SIN_VENTAS).estado, 'sin_montos');
  assert.equal(de(SIN_VENTAS).participacion, 0);
  const suma = lista.filas.reduce((s, f) => s + f.participacion, 0);
  assert.ok(Math.abs(suma - 1) < 1e-9, `las participaciones suman ${suma}`);
  assert.equal(lista.resumen.mayor, Math.max(...lista.filas.map((f) => f.participacion)));
  assert.deepEqual(
    { total: lista.resumen.total, activos: lista.resumen.activos, enRiesgo: lista.resumen.enRiesgo, inactivos: lista.resumen.inactivos, sinMontos: lista.resumen.sinMontos },
    { total: 5, activos: 2, enRiesgo: 1, inactivos: 1, sinMontos: 1 },
  );
  // Nuevos: el primer documento en los últimos 12 meses. ACTIVO tiene uno de 2025-03: no es nuevo.
  assert.equal(lista.resumen.nuevos, 3);
  // El filtro: las mismas cifras de arriba (son de todos) y solo las filas del estado.
  const enRiesgo = consultas.listar('clientes', { estado: 'en_riesgo' });
  assert.deepEqual(enRiesgo.filas.map((f) => f.rut), [EN_RIESGO.rut]);
  assert.deepEqual(enRiesgo.resumen, lista.resumen);
  assert.equal(enRiesgo.pie.monto, de(EN_RIESGO).monto);
  // El CSV, con el mismo filtro.
  assert.deepEqual(consultas.todas('clientes', { estado: 'inactivo' }).map((f) => f.rut), [INACTIVO.rut]);
  // Las filas del índice no se tocan: otro día, otro estado. Un estado sin nadie no se ofrece y, pedido,
  // se ignora como cualquier filtro que no está.
  const despues = (await consultasCon(RESPALDO(), '2027-12-15')).listar('clientes', { estado: 'activo' });
  assert.equal(despues.resumen.activos, 0);
  assert.deepEqual(despues.filtros.activos, {});
  assert.ok(!despues.filtros.opciones.estado.some((o) => o.valor === 'activo'));
});

test('cada producto trae lo vendido en los 12 meses del tablero y su participación', async () => {
  const consultas = await consultasCon(RESPALDO(), HOY);
  const lista = consultas.listar('productos', {});
  for (const p of lista.filas) assert.equal(p.serie.length, 12, p.codigo);
  const pellet = lista.filas.find((p) => p.codigo === '0040');
  // De ene a dic de 2026: noviembre 10.000 y diciembre 6.000; la venta de 2025 queda afuera.
  assert.equal(pellet.serie.at(-1), 6000);
  assert.equal(pellet.serie.at(-2), 10000);
  assert.equal(pellet.serie.reduce((s, m) => s + m, 0), 16000);
  assert.equal(lista.resumen.total, lista.filas.length);
  assert.equal(lista.resumen.vendidos + lista.resumen.sinVentas, lista.resumen.total);
  assert.ok(lista.resumen.top5 > 0 && lista.resumen.top5 <= 1);
});

test('nombreLegible: una razón social en mayúsculas se lee como se escribe; con minúsculas queda igual', () => {
  const casos = [
    ['BIOPLASTIC SPA', 'Bioplastic SpA'],
    ['CORESA S A CONTENEDORES REDES Y EN VASES', 'Coresa S.A. Contenedores Redes y en Vases'],
    ['COMERCIAL E INDUSTRIAL MEGAPLAST LTDA', 'Comercial e Industrial Megaplast Ltda.'],
    ['DICTUC S.A.', 'Dictuc S.A.'],
    ['CIA TRATAMIENTOS DE AGUA', 'Cía. Tratamientos de Agua'],
    ['DE LA FUENTE EIRL', 'De la Fuente EIRL'],
    ['ACERO 2000 LTDA', 'Acero 2000 Ltda.'],
    ['ÑUÑOA ÁRIDOS SPA', 'Ñuñoa Áridos SpA'],
    ['Asociación Chilena de Seguridad', 'Asociación Chilena de Seguridad'],
  ];
  for (const [entra, sale] of casos) assert.equal(nombreLegible(entra), sale, entra);
  for (const raro of [null, undefined, '', '   ', 7]) assert.equal(nombreLegible(raro), raro);
  assert.equal(giroLegible('VENTA AL POR MAYOR DE MATERIALES'), 'Venta al por mayor de materiales');
  assert.equal(giroLegible('Comercio'), 'Comercio');
});

test('iniciales y avatar: dos letras sin siglas ni relleno, un color fijo por clave y todo escapado', () => {
  assert.equal(iniciales('Bioplastic SpA'), 'BI');
  assert.equal(iniciales('Coresa S.A. Contenedores'), 'CC');
  assert.equal(iniciales('De la Fuente EIRL'), 'FU');
  assert.equal(iniciales('X'), 'X');
  assert.equal(iniciales(''), '?');
  assert.equal(iniciales(null), '?');
  assert.equal(colorDe('76000000-0'), colorDe('76000000-0'));
  const colores = new Set(Array.from({ length: 40 }, (_, i) => colorDe(`7600${String(i * 13).padStart(4, '0')}-${i % 10}`)));
  assert.ok(colores.size >= 6, `40 RUT parecidos dan solo ${colores.size} colores`);
  for (const hostil of Object.values(HOSTILES)) {
    const html = avatar(hostil, hostil);
    for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), `${JSON.stringify(hostil)}: ${crudo}`);
    assert.match(html, /^<span class="avatar avatar-[0-7]" aria-hidden="true">/);
  }
});

test('haceCuanto, porcentaje y el punto de estado', () => {
  assert.deepEqual([0, 1, 12, 44, 45, 92, 364, 365, 800].map(haceCuanto), ['hoy', 'ayer', 'hace 12 días', 'hace 44 días', 'hace 1 mes', 'hace 3 meses', 'hace 12 meses', 'hace 1 año', 'hace 2 años']);
  assert.equal(haceCuanto(-3), 'hoy');
  assert.equal(haceCuanto(null), null);
  assert.equal(haceCuanto(NaN), null);
  assert.deepEqual([0.3, 0.004, 0, -1, null, NaN].map(porcentaje), ['30 %', '0,4 %', '—', '—', '—', '—']);
  assert.match(puntoDeEstado('clientes', 'en_riesgo'), /estado-en_riesgo[\s\S]*En riesgo/);
  assert.match(puntoDeEstado('proveedores', 'sin_montos'), /Sin compras/);
  assert.equal(puntoDeEstado('clientes', 'otro'), '');
});

test('miniSerie: siempre un SVG decorativo bien formado, con cualquier serie', () => {
  for (const serie of [[], [5], [0, 0, 0], [1, 2, 3], [-5, 10, NaN, Infinity, 1e308], null, 'x']) {
    const svg = miniSerie(serie);
    assert.match(svg, /^<svg class="mini-serie[^"]*" viewBox="0 0 100 24"[^>]*aria-hidden="true"/);
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  }
  assert.match(miniSerie([0, 0]), /mini-serie-vacia/);
  assert.doesNotMatch(miniSerie([0, 3]), /mini-serie-vacia/);
});

test('nombreSinCodigo quita el código repetido al final, solo si es el suyo', () => {
  assert.equal(nombreSinCodigo('Pellet reciclado de PP (0040)', '0040'), 'Pellet reciclado de PP');
  assert.equal(nombreSinCodigo('Pellet reciclado de PP (0040)', '0056'), 'Pellet reciclado de PP (0040)');
  assert.equal(nombreSinCodigo('(0040)', '0040'), '(0040)');
  assert.equal(nombreSinCodigo('Flete', ''), 'Flete');
  assert.equal(nombreSinCodigo(null, '0040'), null);
});

test('/clientes y /productos: cifras arriba, filtro por estado, avatar, participación y la forma de las ventas', async () => {
  const sitio = await levantarSitio({ zip: RESPALDO(hoyDeLaMaquina()) });
  abiertos.push(sitio);
  const html = await (await fetch(`${sitio.url}/clientes`)).text();
  assert.equal(etiquetas(html, 'ul').filter((u) => u.class === 'maestro-cifras').length, 1);
  assert.match(html, /<span class="tarjeta-titulo">Activos<\/span>/);
  const filtros = etiquetas(html, 'a').filter((a) => a.class === 'filtro-opcion').map((a) => a.href);
  assert.ok(filtros.includes('/clientes?estado=activo'), String(filtros));
  assert.match(html, /<span class="avatar avatar-[0-7]" aria-hidden="true">AC<\/span>/);
  assert.match(html, />Activo SpA</, 'el nombre en mayúsculas se lee como se escribe');
  assert.match(html, /class="participacion"/);
  // Filtrado, el filtro elegido va marcado y el CSV lo conserva.
  const filtrada = await (await fetch(`${sitio.url}/clientes?estado=activo`)).text();
  assert.ok(etiquetas(filtrada, 'a').some((a) => a.href === '/clientes?estado=activo' && a['aria-current'] === 'true'));
  assert.ok(etiquetas(filtrada, 'a').some((a) => a.href === '/clientes.csv?estado=activo'));
  assert.match(textoDe(filtrada, 'title'), /Activos/);

  const productos = await (await fetch(`${sitio.url}/productos`)).text();
  assert.match(productos, /<svg class="mini-serie/);
  assert.match(productos, /class="tipo-icono tipo-icono-producto"/);
  assert.ok(!productos.includes('Pellet (0040)</a>'), 'el nombre no repite el código');
  assert.match(productos, />Pellet<\/a>/);
});

// ---- Fichas -------------------------------------------------------------------------------------------

test('rangoHabitual: un precio de tipeo no decide el rango; precios parecidos no son atípicos', () => {
  assert.deepEqual(rangoHabitual([800, 850, 820, 1, 800, 950, 1000, 800]), { minimo: 800, maximo: 1000, atipicos: [3] });
  assert.deepEqual(rangoHabitual([800, 800, 800, 850]), { minimo: 800, maximo: 850, atipicos: [] }, 'RIC cero: 850 no es un error');
  assert.deepEqual(rangoHabitual([1, 800, 800]), { minimo: 1, maximo: 800, atipicos: [] }, 'con menos de cuatro no hay atípicos');
  assert.deepEqual(rangoHabitual([800, 800, 800, 80000]).atipicos, [3], 'también hacia arriba');
  assert.equal(rangoHabitual([]), null);
  assert.equal(rangoHabitual([NaN, null, 'x']), null);
});

test('frecuenciaEnDias: el promedio entre días distintos con documentos', () => {
  assert.equal(frecuenciaEnDias(['2026-01-01', '2026-01-11', '2026-01-21', '2026-01-21']), 10);
  assert.equal(frecuenciaEnDias(['2026-01-01', '2026-01-01']), null);
  assert.equal(frecuenciaEnDias(['ayer', null]), null);
  assert.equal(frecuenciaEnDias([]), null);
});

test('la ficha de una contraparte trae su estado, su parte del total, su promedio y su frecuencia', async () => {
  const consultas = await consultasCon(RESPALDO(), HOY);
  const activo = consultas.ficha('clientes', ACTIVO.rut).actividad;
  assert.equal(activo.estado, 'activo');
  assert.equal(activo.dias, 25);
  assert.ok(activo.participacion > 0 && activo.participacion < 1);
  // Dos facturas con IVA: 11.900 y 5.950, en promedio 8.925; entre 2025-03-01 y 2026-11-20 hay 629 días.
  assert.equal(activo.ticket, 8925);
  assert.equal(activo.frecuencia, 629);
  const guia = consultas.ficha('clientes', SIN_VENTAS.rut).actividad;
  assert.deepEqual({ estado: guia.estado, participacion: guia.participacion, ticket: guia.ticket, frecuencia: guia.frecuencia }, { estado: 'sin_montos', participacion: 0, ticket: null, frecuencia: null });
});

test('la ficha de un producto: el rango habitual sin el precio de tipeo, que se nombra aparte', async () => {
  const precios = [800, 820, 850, 800, 1, 830];
  const zip = armarRespaldo({
    ventas: precios.map((precio, n) => ({ folio: 10 + n, fecha: `2026-0${n + 1}-10`, contraparte: ACTIVO, lineas: [linea('Pellet (0056)', 10, precio, { codigo: '0056' })] })),
  });
  const consultas = await consultasCon(zip, HOY);
  const ficha = consultas.ficha('productos', '0056');
  assert.deepEqual(ficha.rango, { minimo: 800, maximo: 850, atipicos: 1 });
  assert.deepEqual(ficha.precios.filter((x) => x.atipico).map((x) => x.folio), [14]);
  assert.deepEqual(ficha.peso, { participacion: 1, clientes: 1 });

  const sitio = await levantarSitio({ zip });
  abiertos.push(sitio);
  const html = await (await fetch(`${sitio.url}/productos/0056`)).text();
  assert.equal(textoDe(html, 'h1'), 'Pellet', 'sin el código repetido');
  assert.match(html, /<dt class="cifra-etiqueta">Precio habitual<\/dt><dd class="cifra">\$800 · \$850<\/dd><dd class="ficha-cifra-nota">Sin contar 1 precio atípico<\/dd>/);
  assert.match(html, /1 venta con un precio fuera de lo habitual/);
  // El gráfico no lo dibuja: cinco puntos de seis.
  const grafico = /<figure class="ficha-grafico">([\s\S]*?)<\/figure>/.exec(html)[1];
  assert.equal((grafico.match(/<circle/g) ?? []).length, 5);
  assert.match(html, /<ol class="ficha-primeros">[\s\S]*?href="\/clientes\/11111111-1">Activo SpA<\/a>/);
});

test('la ficha de un cliente: avatar, estado, etiquetas, seis cifras y lo que más compra', async () => {
  const sitio = await levantarSitio({ zip: RESPALDO(hoyDeLaMaquina()) });
  abiertos.push(sitio);
  const html = await (await fetch(`${sitio.url}/clientes/${ACTIVO.rut}`)).text();
  assert.equal(textoDe(html, 'h1'), 'Activo SpA');
  assert.match(html, /<span class="avatar avatar-[0-7] avatar-grande" aria-hidden="true">AC<\/span>/);
  assert.match(html, /<ul class="ficha-etiquetas"[\s\S]*?estado-activo[\s\S]*?Venta al por mayor/);
  assert.equal((/<dl class="ficha-cifras">([\s\S]*?)<\/dl>/.exec(html)[1].match(/<dt /g) ?? []).length, 6);
  assert.match(html, /Venta promedio[\s\S]*?\$8\.925/);
  assert.match(html, /hace 25 días/);
  assert.match(html, /<ol class="ficha-primeros">[\s\S]*?href="\/productos\/0040">Pellet<\/a> <span class="tenue mono">0040<\/span>/);
});
