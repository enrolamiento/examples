// Lo calculado una vez por importación: el tablero y las fichas de queries.mjs se calculan una sola vez por
// juego de datos y por lo que los cambia (el año del tablero, la ficha, el día), y se recalculan cuando el
// almacén cambia. Se cuenta trabajo (alCalcular, lecturas del almacén, identidad de lo devuelto), nunca
// milisegundos. Y lo guardado es idéntico a lo calculado sin guardar, en todos los casos de la fábrica.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importarRespaldo } from './import.mjs';
import { TOPE_DE_FICHAS, crearConsultas } from './queries.mjs';
import { abrirAlmacen } from './store.mjs';
import { CASOS, RUT, armarRespaldo, descripcionAlAzar, respaldoDe } from './testing/backups.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const HOY = '2026-12-14';
const carpetas = [];
after(() => Promise.all(carpetas.map((carpeta) => rm(carpeta, { recursive: true, force: true }))));

async function almacenCon(zip) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-agregados-'));
  carpetas.push(carpeta);
  const almacen = abrirAlmacen(carpeta);
  if (zip) await importar(almacen, zip);
  return almacen;
}
// Tres clientes con unas ochenta ventas cada uno: fichas con varias páginas de documentos.
const VARIAS_PAGINAS = armarRespaldo(descripcionAlAzar(21, { documentos: 240, meses: 24, desde: '2024-01' }));
const importar = (almacen, zip) => importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });

// Consultas que anotan cada cálculo de verdad: [['resumen', anio], ['ficha', 'clientes/…'], …].
function contando(almacen, opciones = {}) {
  const calculos = [];
  const consultas = crearConsultas(almacen, { hoy: HOY, ...opciones, alCalcular: (que, clave) => calculos.push([que, clave]) });
  const cuantos = (que) => calculos.filter(([q]) => q === que).length;
  return { consultas, calculos, cuantos };
}

test('veinte pedidos del inicio calculan el tablero una sola vez, y le dan a cada uno el mismo cálculo', async () => {
  const { consultas, cuantos } = contando(await almacenCon(EJEMPLO));
  const primero = consultas.resumen();
  for (let i = 0; i < 19; i++) {
    const otro = consultas.resumen();
    assert.deepEqual(otro, primero);
    // El mismo objeto calculado, no uno igual: prueba que no se volvió a calcular.
    assert.equal(otro.porMes, primero.porMes);
    assert.equal(otro.cifras, primero.cifras);
  }
  assert.equal(cuantos('resumen'), 1);
  // Cada año es su propio cálculo, también una vez.
  const anio = primero.periodo.anios[0];
  for (let i = 0; i < 20; i++) consultas.resumen({ anio: i % 2 ? String(anio) : anio });
  assert.equal(cuantos('resumen'), 2);
  assert.equal(consultas.resumen({ anio }).periodo.anio, anio);
  assert.notEqual(consultas.resumen({ anio }).porMes, primero.porMes);
});

test('un año que no tiene documentos (o que no es un año) usa el cálculo de sin año y no ocupa lugar', async () => {
  const { consultas, cuantos } = contando(await almacenCon(EJEMPLO));
  const sinAnio = consultas.resumen();
  for (const anio of [null, undefined, '', 'x', '1999', '2026.5', '<script>', 0, -1, 1e12, '9'.repeat(400)]) {
    assert.equal(consultas.resumen({ anio }).porMes, sinAnio.porMes, String(anio).slice(0, 20));
  }
  for (let i = 0; i < 500; i++) consultas.resumen({ anio: String(3000 + i) });
  assert.equal(cuantos('resumen'), 1);
  assert.equal(consultas.indice().resumenes.tamano, 1);
});

test('el estado del aviso se lee en cada pedido aunque el tablero salga de lo guardado', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const { consultas, cuantos } = contando(almacen);
  assert.equal(consultas.resumen().estado.fase, 'listo');
  almacen.anotar({ fase: 'importando', detalle: 'otro respaldo en camino' });
  assert.deepEqual(consultas.resumen().estado, almacen.estado());
  assert.equal(consultas.resumen().estado.fase, 'importando');
  assert.equal(cuantos('resumen'), 1);
});

test('el tablero se recalcula cuando cambia el día: los vencimientos dependen de hoy', async () => {
  const almacen = await almacenCon(EJEMPLO);
  let dia = '2026-06-04';
  const { consultas, cuantos } = contando(almacen, { hoy: () => dia });
  const antes = consultas.resumen();
  consultas.resumen();
  dia = '2026-06-06';
  const despues = consultas.resumen();
  assert.equal(cuantos('resumen'), 2);
  assert.equal(despues.hoy, '2026-06-06');
  assert.equal(despues.vencimientos.pasada.documentos, antes.vencimientos.pasada.documentos + 1);
  dia = '2026-06-04';
  assert.deepEqual(consultas.resumen(), antes);
  assert.equal(cuantos('resumen'), 2, 'el día anterior sigue guardado');
});

test('veinte pedidos de una ficha, en páginas distintas, la calculan una sola vez', async () => {
  const { consultas, cuantos } = contando(await almacenCon(VARIAS_PAGINAS));
  const rut = consultas.listar('clientes', { orden: 'documentos' }).filas[0].rut;
  const primera = consultas.ficha('clientes', rut);
  assert.ok(primera.documentos.paginas > 1, 'el cliente tiene más de una página de documentos');
  for (let i = 0; i < 19; i++) {
    const pagina = (i % primera.documentos.paginas) + 1;
    // Con y sin puntos: es la misma ficha.
    const ficha = consultas.ficha('clientes', i % 2 ? rut : rut.replace(/^(\d+)(\d{3})(\d{3})-/, '$1.$2.$3-'), { pagina: String(pagina) });
    assert.equal(ficha.documentos.pagina, pagina);
    assert.equal(ficha.productos, primera.productos);
  }
  assert.equal(cuantos('ficha'), 1);

  const codigo = consultas.listar('productos', { orden: 'monto' }).filas[0].codigo;
  const producto = consultas.ficha('productos', codigo);
  for (let i = 0; i < 19; i++) assert.equal(consultas.ficha('productos', codigo, { pagina: String(i) }).precios, producto.precios);
  assert.equal(cuantos('ficha'), 2);
  // Lo que no está no se calcula ni se guarda.
  for (let i = 0; i < 50; i++) assert.equal(consultas.ficha('clientes', `${i}-${i % 10}`), null);
  assert.equal(cuantos('ficha'), 2);
  assert.equal(consultas.indice().fichas.tamano, 2);
});

test('tras reemplazar o borrar, el tablero y las fichas se recalculan con los datos nuevos', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const { consultas, cuantos } = contando(almacen);
  const antes = consultas.resumen();
  const ficha = consultas.ficha('clientes', '22222222-2');
  assert.equal(antes.conteos.ventas, 20);

  await importar(almacen, respaldoDe('un_documento'));
  const despues = consultas.resumen();
  assert.equal(cuantos('resumen'), 2);
  assert.equal(despues.conteos.ventas, 1);
  assert.notDeepEqual(despues.cifras, antes.cifras);
  const fichaNueva = consultas.ficha('clientes', '22222222-2');
  assert.equal(cuantos('ficha'), 2);
  assert.equal(fichaNueva.cifras.documentos, 1);
  assert.notEqual(fichaNueva.cifras.documentos, ficha.cifras.documentos);

  // El mismo respaldo otra vez: los mismos números, pero calculados de nuevo (es otro juego de datos).
  await importar(almacen, EJEMPLO);
  assert.deepEqual(consultas.resumen(), antes);
  assert.equal(cuantos('resumen'), 3);

  almacen.borrar();
  assert.equal(consultas.resumen(), null);
  assert.equal(consultas.ficha('clientes', '22222222-2'), null);
  assert.equal(cuantos('resumen'), 3);
});

test('con un almacén que no dice su versión, también se calcula una vez y se recalcula al cambiar los JSON', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const { version, ...sinVersion } = almacen;
  assert.equal(typeof version, 'function');
  const { consultas, cuantos } = contando(sinVersion);
  for (let i = 0; i < 20; i++) {
    consultas.resumen();
    consultas.ficha('productos', 'PRD-008', { pagina: String(i) });
  }
  assert.deepEqual([cuantos('resumen'), cuantos('ficha')], [1, 1]);
  await importar(almacen, respaldoDe('un_documento'));
  assert.equal(consultas.resumen().conteos.ventas, 1);
  consultas.ficha('clientes', '22222222-2');
  assert.deepEqual([cuantos('resumen'), cuantos('ficha')], [2, 2]);
});

test('la caché de fichas respeta su tope y descarta la usada hace más tiempo', async () => {
  const almacen = await almacenCon(EJEMPLO);
  const { consultas, calculos } = contando(almacen, { topeDeFichas: 2 });
  // Todas las fichas del ejemplo (clientes, proveedores y productos comparten la caché): más que el tope.
  const fichas = ['clientes', 'proveedores', 'productos'].flatMap((cual) => consultas.todas(cual, {}).map((f) => `${cual}/${cual === 'productos' ? f.codigo : f.rut}`));
  assert.ok(fichas.length > 20);
  const abrir = (consultas, ficha) => consultas.ficha(...ficha.split('/'));
  const calculadas = () => calculos.filter(([que]) => que === 'ficha').map(([, clave]) => clave);
  const [a, b, c] = fichas;

  abrir(consultas, a);
  abrir(consultas, b);
  abrir(consultas, a); // a pasa a ser la usada más recién
  abrir(consultas, c); // se pasa del tope: sale b, la usada hace más tiempo
  assert.equal(consultas.indice().fichas.tamano, 2);
  abrir(consultas, a); // sigue guardada
  abrir(consultas, b); // se recalcula y saca a c
  abrir(consultas, c);
  assert.deepEqual(calculadas(), [a, b, c, b, c]);

  // Todas las fichas, dos vueltas: lo guardado nunca pasa del tope.
  for (const ficha of [...fichas, ...fichas]) {
    abrir(consultas, ficha);
    assert.ok(consultas.indice().fichas.tamano <= 2);
  }

  // Con tope 0 no se guarda ninguna: cada pedido calcula.
  const sinGuardar = contando(almacen, { topeDeFichas: 0 });
  for (let i = 0; i < 3; i++) abrir(sinGuardar.consultas, a);
  assert.equal(sinGuardar.cuantos('ficha'), 3);
  assert.equal(sinGuardar.consultas.indice().fichas.tamano, 0);

  // Por omisión, el tope de queries.mjs: las del ejemplo caben todas y se calculan una vez.
  assert.ok(fichas.length < TOPE_DE_FICHAS);
  const porOmision = contando(almacen);
  for (const ficha of [...fichas, ...fichas]) abrir(porOmision.consultas, ficha);
  assert.equal(porOmision.consultas.indice().fichas.tamano, fichas.length);
  assert.equal(porOmision.cuantos('ficha'), fichas.length);
});

test('el tope y alCalcular se validan al crear las consultas', async () => {
  const almacen = await almacenCon(null);
  for (const topeDeFichas of [-1, 1.5, '10', Number.NaN, Infinity, null]) {
    assert.throws(() => crearConsultas(almacen, { topeDeFichas }), TypeError, String(topeDeFichas));
  }
  assert.throws(() => crearConsultas(almacen, { alCalcular: 'sí' }), TypeError);
});

test('lo guardado está congelado: una pantalla que lo modificara falla y no cambia el pedido siguiente', async () => {
  const { consultas } = contando(await almacenCon(EJEMPLO));
  const resumen = consultas.resumen();
  assert.throws(() => { resumen.porMes[0].ventas = 1; }, TypeError);
  assert.throws(() => { resumen.cifras.ventas = 1; }, TypeError);
  assert.throws(() => resumen.mejoresClientes.push({}), TypeError);
  assert.equal(consultas.resumen().cifras.ventas, 2_185_049);
  // Lo de cada pedido es suyo: el objeto de arriba se puede cambiar sin tocar lo guardado.
  resumen.estado = null;
  assert.equal(consultas.resumen().estado.fase, 'listo');

  const ficha = consultas.ficha('productos', 'PRD-008');
  assert.throws(() => ficha.precios.pop(), TypeError);
  assert.throws(() => { ficha.cifras.cantidad = 0; }, TypeError);
  assert.equal(consultas.ficha('productos', 'PRD-008').cifras.cantidad, 140);
  // Los objetos del índice que lo calculado solo referencia no se congelan (son de las listas).
  assert.equal(Object.isFrozen(ficha.producto), false);
  assert.equal(Object.isFrozen(consultas.ficha('clientes', '22222222-2').contraparte), false);
  assert.equal(Object.isFrozen(ficha.movimientos.filas[0].contraparte), false);
  assert.equal(Object.isFrozen(resumen.faltantes), false);
});

// Lo mismo que daría calcular sin guardar nada: unas consultas nuevas en cada pedido (índice y cálculos de
// cero). Se compara una secuencia con repeticiones, años, días y páginas, en todos los casos de la fábrica.
test('en todos los casos de la fábrica, lo guardado es idéntico a lo calculado sin guardar', async () => {
  for (const caso of [...Object.keys(CASOS), 'ejemplo']) {
    const almacen = await almacenCon(caso === 'ejemplo' ? EJEMPLO : respaldoDe(caso));
    let dia = HOY;
    const guardando = crearConsultas(almacen, { hoy: () => dia, topeDeFichas: 3 });
    // El índice se arma una vez para la referencia; sus fichas no se guardan (tope 0) y su tablero se pide
    // a unas consultas nuevas cada vez.
    const sinGuardar = crearConsultas(almacen, { hoy: () => dia, topeDeFichas: 0 });
    const resumenSinGuardar = (params) => crearConsultas(almacen, { hoy: () => dia }).resumen(params);
    const grande = caso === 'grande';

    for (const d of [HOY, '2026-06-05', '2020-01-01', HOY]) {
      dia = d;
      const anios = resumenSinGuardar()?.periodo.anios ?? [];
      for (const anio of [undefined, 'x', '1999', ...anios, ...anios.map(String)]) {
        for (let vez = 0; vez < 2; vez++) assert.deepEqual(guardando.resumen({ anio }), resumenSinGuardar({ anio }), `${caso} ${d} año ${anio}`);
        // Y la segunda vez salió de lo guardado (si no, esta prueba compararía dos cálculos iguales).
        assert.equal(guardando.resumen({ anio })?.cifras, guardando.resumen({ anio })?.cifras);
      }
      for (const cual of ['clientes', 'proveedores', 'productos']) {
        const claves = sinGuardar.todas(cual, {}).map((f) => (cual === 'productos' ? f.codigo : f.rut));
        // En el caso grande, una muestra: las primeras y las últimas.
        const muestra = grande ? [...claves.slice(0, 4), ...claves.slice(-4)] : claves;
        for (const clave of [...muestra, 'no-existe']) {
          for (const pagina of [undefined, '2', '999', 'x', undefined]) {
            assert.deepEqual(guardando.ficha(cual, clave, { pagina }), sinGuardar.ficha(cual, clave, { pagina }), `${caso} ${d} ${cual} ${clave} página ${pagina}`);
          }
          assert.equal(guardando.ficha(cual, clave)?.cifras, guardando.ficha(cual, clave)?.cifras, `${caso} ${cual} ${clave}: de lo guardado`);
        }
      }
    }
  }
});
