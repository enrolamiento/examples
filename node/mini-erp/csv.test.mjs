// csv.mjs: lo que Excel en español necesita (BOM, punto y coma, CRLF), las comillas, la guarda contra
// fórmulas, la escritura por partes y la ida y vuelta con un lector CSV mínimo escrito acá.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { aCsv, BOM, celda, escribirCsv, partesCsv } from './csv.mjs';
import { azar, HOSTILES } from './testing/backups.mjs';

// Un lector CSV mínimo (RFC 4180 con ';' y CRLF): lo justo para leer de vuelta lo que escribe csv.mjs.
function leerCsv(texto) {
  assert.ok(texto.startsWith(BOM), 'empieza con el BOM');
  const filas = [];
  let fila = [];
  let celdaActual = '';
  let entreComillas = false;
  for (let i = BOM.length; i < texto.length; i += 1) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') {
        celdaActual += '"';
        i += 1;
      } else if (c === '"') entreComillas = false;
      else celdaActual += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ';') {
      fila.push(celdaActual);
      celdaActual = '';
    } else if (c === '\r' && texto[i + 1] === '\n') {
      fila.push(celdaActual);
      filas.push(fila);
      fila = [];
      celdaActual = '';
      i += 1;
    } else celdaActual += c;
  }
  assert.equal(entreComillas, false, 'ninguna comilla quedó abierta');
  assert.equal(fila.length + celdaActual.length, 0, 'el archivo termina en CRLF');
  return filas;
}

// Lo que Excel muestra de una celda neutralizada: el apóstrofo no se ve.
const comoLoMuestraExcel = (valor) => (valor.startsWith("'") ? valor.slice(1) : valor);

const COLUMNAS = [
  { titulo: 'Folio', valor: 'folio' },
  { titulo: 'Razón social', valor: 'razon_social' },
  { titulo: 'Total', valor: (fila) => fila.totales?.total },
];

test('BOM, punto y coma y CRLF; los títulos en la primera fila', () => {
  const texto = aCsv([{ folio: 1205, razon_social: 'Constructora Los Robles SpA', totales: { total: 418154 } }], COLUMNAS);
  assert.equal(texto, `${BOM}Folio;Razón social;Total\r\n1205;Constructora Los Robles SpA;418154\r\n`);
  assert.equal(aCsv([], COLUMNAS), `${BOM}Folio;Razón social;Total\r\n`, 'sin filas, solo los títulos');
});

test('comillas, punto y coma y saltos de línea van entre comillas', () => {
  assert.equal(celda('Ferretería "El Faro"'), '"Ferretería ""El Faro"""');
  assert.equal(celda('Uno; dos'), '"Uno; dos"');
  assert.equal(celda('línea 1\nlínea 2'), '"línea 1\nlínea 2"');
  assert.equal(celda('con\r\nCRLF'), '"con\r\nCRLF"');
  assert.equal(celda('coma, normal'), 'coma, normal', 'la coma no separa en Excel en español');
  assert.equal(celda('Ñandú ‮ al revés'), 'Ñandú ‮ al revés');
});

test('una celda de texto que empieza con = + - @ tabulación o retorno sale neutralizada', () => {
  for (const peligro of ['=1+1', '+56912345678', '-2+3', '@SUM(A1)', '\t=1', '\r=1', HOSTILES.formula]) {
    const escrita = celda(peligro);
    const leida = leerCsv(`${BOM}${escrita}\r\n`)[0][0];
    assert.equal(leida[0], "'", `${JSON.stringify(peligro)} → ${escrita}`);
    assert.equal(comoLoMuestraExcel(leida), peligro, 'el texto se conserva entero');
  }
  // En el medio no es una fórmula.
  assert.equal(celda('a=b'), 'a=b');
  assert.equal(celda(' =1'), ' =1');
});

test('los números no se neutralizan y van con coma decimal; lo vacío, vacío', () => {
  assert.equal(celda(-500), '-500');
  assert.equal(celda(0), '0');
  assert.equal(celda(12.5), '12,5');
  assert.equal(celda(-0.75), '-0,75');
  assert.equal(celda(10n), '10');
  for (const vacio of [null, undefined, Number.NaN, Infinity, -Infinity]) assert.equal(celda(vacio), '');
  assert.equal(celda(true), 'sí');
  assert.equal(celda(false), 'no');
  // Un número escrito como texto es texto: «-500» de un dato sí se neutraliza.
  assert.equal(celda('-500'), "'-500");
});

test('ida y vuelta: lo escrito se vuelve a leer igual, con datos hostiles y al azar', () => {
  const r = azar(20261214);
  const piezas = [...Object.values(HOSTILES), '"', ';', '\n', '\r\n', '', ' ', 'Ñandú', '‮', "'", '=', '-', '@', '\t', 'a"b;c\nd'];
  const filas = Array.from({ length: 300 }, (_, i) => ({
    folio: i,
    razon_social: Array.from({ length: r.entre(0, 4) }, () => r.elegir(piezas)).join(''),
    totales: { total: r.entre(-100000, 100000) },
  }));
  const leidas = leerCsv(aCsv(filas, COLUMNAS));
  assert.deepEqual(leidas[0], ['Folio', 'Razón social', 'Total']);
  assert.equal(leidas.length, filas.length + 1);
  filas.forEach((fila, i) => {
    const [folio, razon, total] = leidas[i + 1];
    assert.equal(folio, String(fila.folio));
    // Igual, salvo lo que parecía fórmula: eso, con el apóstrofo delante.
    const pareciaFormula = ['=', '+', '-', '@', '\t', '\r'].includes(fila.razon_social[0]);
    assert.equal(razon, pareciaFormula ? `'${fila.razon_social}` : fila.razon_social, `fila ${i}: ${JSON.stringify(fila.razon_social)}`);
    assert.equal(Number(total), fila.totales.total);
  });
});

test('por partes: el BOM con los títulos primero, después de a N filas, y juntas dan lo mismo', () => {
  const filas = Array.from({ length: 1234 }, (_, i) => ({ folio: i, razon_social: `Cliente ${i}`, totales: { total: i } }));
  const partes = [...partesCsv(filas, COLUMNAS)];
  assert.equal(partes[0], `${BOM}Folio;Razón social;Total\r\n`);
  assert.deepEqual(partes.slice(1).map((p) => p.split('\r\n').length - 1), [500, 500, 234]);
  assert.equal(partes.join(''), aCsv(filas, COLUMNAS));
  assert.deepEqual([...partesCsv(filas.slice(0, 10), COLUMNAS, { filasPorParte: 3 })].slice(1).map((p) => p.split('\r\n').length - 1), [3, 3, 3, 1]);
});

test('por partes, desde un generador: no necesita la lista entera ni la lee de más', () => {
  let leidas = 0;
  function* muchas() {
    for (let i = 0; i < 20_000; i += 1) {
      leidas += 1;
      yield { folio: i, razon_social: 'x', totales: { total: 1 } };
    }
  }
  const partes = partesCsv(muchas(), COLUMNAS);
  partes.next();
  partes.next();
  assert.equal(leidas, 500, 'para la primera parte de filas, leyó 500');
  let total = 2;
  for (const _ of partes) total += 1;
  assert.equal(total, 1 + 40);
  assert.equal(leidas, 20_000);
});

// Un destino que se escribe como la respuesta HTTP: pide pausa cada tanto, y puede cerrarse.
class Destino extends EventEmitter {
  constructor({ pausaCada = 2, cerrarEn = Infinity } = {}) {
    super();
    this.partes = [];
    this.terminado = false;
    this.destroyed = false;
    this.pausaCada = pausaCada;
    this.cerrarEn = cerrarEn;
  }
  write(parte) {
    assert.equal(this.destroyed, false, 'no se escribe en un destino cerrado');
    this.partes.push(parte);
    if (this.partes.length === this.cerrarEn) {
      setImmediate(() => {
        this.destroyed = true;
        this.emit('close');
      });
      return false;
    }
    const pide = this.partes.length % this.pausaCada === 0;
    if (pide) setImmediate(() => this.emit('drain'));
    return !pide;
  }
  end() {
    this.terminado = true;
  }
}

test('escribirCsv respeta las pausas del destino y termina', async () => {
  const filas = Array.from({ length: 2600 }, (_, i) => ({ folio: i, razon_social: 'x', totales: { total: i } }));
  const destino = new Destino();
  await escribirCsv(destino, filas, COLUMNAS);
  assert.equal(destino.terminado, true);
  assert.equal(destino.partes.join(''), aCsv(filas, COLUMNAS));
  assert.equal(destino.listenerCount('drain') + destino.listenerCount('close'), 0, 'no deja oyentes colgados');
});

test('escribirCsv deja de escribir si el destino se cierra a mitad', async () => {
  const filas = Array.from({ length: 5000 }, (_, i) => ({ folio: i, razon_social: 'x', totales: { total: i } }));
  const destino = new Destino({ pausaCada: 100, cerrarEn: 3 });
  await escribirCsv(destino, filas, COLUMNAS);
  assert.equal(destino.partes.length, 3);
  assert.equal(destino.terminado, false);
});

test('csv.mjs es puro: no importa nada ni arma expresiones regulares', async () => {
  const fuente = await readFile(new URL('./csv.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(fuente, /^\s*import\b/m);
  assert.doesNotMatch(fuente, /RegExp\(/);
});
