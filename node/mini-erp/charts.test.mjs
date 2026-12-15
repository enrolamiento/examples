// Los gráficos de views/charts.mjs, sin servidor: con cualquier dato salen bien formados. Nunca un NaN, un
// infinito ni un alto negativo en un atributo; siempre con su texto alternativo; nada en línea; y el texto
// de los datos, escapado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barraProporcional, graficoDeBarras } from './views/charts.mjs';
import { enLinea, etiquetas } from './testing/site.mjs';
import { HOSTILES, CRUDOS } from './testing/backups.mjs';

const formato = (v) => `$${v}`;
const barrasDe = (valores) => valores.map((valor, i) => ({ etiqueta: `m${i}`, titulo: `mes ${i}`, valor }));

// Lo que todo gráfico cumple, con cualquier dato: cada número del SVG es finito, ningún ancho ni alto es
// negativo, todo queda dentro del lienzo, y el gráfico se describe.
function revisar(svg, cuantas) {
  assert.equal(enLinea(svg), null, 'algo en línea');
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/, 'un número que no es número');
  const [raiz] = etiquetas(svg, 'svg');
  assert.equal(raiz.role, 'img');
  assert.ok(raiz['aria-label']?.length > 0, 'sin texto alternativo');
  const rectas = etiquetas(svg, 'rect');
  assert.equal(rectas.length, cuantas);
  for (const r of rectas) {
    for (const atributo of ['x', 'y', 'width', 'height']) {
      const valor = Number(r[atributo]);
      assert.ok(Number.isFinite(valor), `${atributo}="${r[atributo]}"`);
      if (atributo === 'width' || atributo === 'height') assert.ok(valor >= 0, `${atributo} negativo: ${valor}`);
    }
    assert.ok(Number(r.y) >= 0 && Number(r.y) + Number(r.height) <= 200.05, `fuera del lienzo: y=${r.y} alto=${r.height}`);
    assert.ok(Number(r.x) >= 0 && Number(r.x) + Number(r.width) <= 480.05, `fuera del lienzo: x=${r.x} ancho=${r.width}`);
  }
  // Una barra, un <title>: el globo al pasar el puntero.
  assert.equal((svg.match(/<title>/g) ?? []).length, cuantas);
  return rectas;
}

test('sin datos, el gráfico queda con su línea del cero y dice que no hay datos', () => {
  for (const vacio of [[], null, undefined, 'no es una lista']) {
    const svg = graficoDeBarras(vacio, { descripcion: 'Ventas por mes', formato });
    revisar(svg, 0);
    assert.equal(etiquetas(svg, 'svg')[0]['aria-label'], 'Ventas por mes: sin datos.');
  }
});

test('un solo valor ocupa el alto entero', () => {
  const [barra] = revisar(graficoDeBarras(barrasDe([537559]), { descripcion: 'Ventas', formato }), 1);
  assert.equal(Number(barra.height), 160);
  assert.equal(Number(barra.y), 12);
});

test('todos iguales: barras del mismo alto, el alto entero', () => {
  const rectas = revisar(graficoDeBarras(barrasDe([7, 7, 7, 7]), { formato }), 4);
  assert.deepEqual(new Set(rectas.map((r) => r.height)), new Set(['160']));
});

test('todos en cero: barras de alto 0 sobre la línea del cero, sin dividir por cero', () => {
  const rectas = revisar(graficoDeBarras(barrasDe([0, 0, 0]), { formato }), 3);
  for (const r of rectas) assert.equal(Number(r.height), 0);
});

test('valores enormes no desbordan: la escala no suma ni resta dos números enormes', () => {
  revisar(graficoDeBarras(barrasDe([Number.MAX_VALUE, -Number.MAX_VALUE, 1, 0]), { formato }), 4);
  const rectas = revisar(graficoDeBarras(barrasDe([1e18, 5e17, 1]), { formato }), 3);
  assert.equal(Number(rectas[0].height), 160);
  assert.equal(Number(rectas[1].height), 80);
});

test('lo que no es un número finito se dibuja en cero, y la descripción lo dice con el formato de quien llama', () => {
  const comoTexto = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'sin dato');
  const svg = graficoDeBarras(barrasDe([Number.NaN, Number.POSITIVE_INFINITY, '12', null, 10]), { formato: comoTexto });
  const rectas = revisar(svg, 5);
  assert.deepEqual(rectas.map((r) => Number(r.height)), [0, 0, 0, 0, 160]);
  assert.match(etiquetas(svg, 'svg')[0]['aria-label'], /mes 0 sin dato, .* mes 4 10\.$/);
});

test('un mes negativo (más notas de crédito que ventas) baja de la línea del cero, con alto positivo', () => {
  const svg = graficoDeBarras(barrasDe([300, -100]), { formato });
  const [positiva, negativa] = revisar(svg, 2);
  const cero = Number(etiquetas(svg, 'line')[0].y1);
  assert.equal(Number(positiva.y) + Number(positiva.height), cero);
  assert.equal(Number(negativa.y), cero);
  assert.ok(Number(negativa.height) > 0);
  assert.match(svg, /grafico-barra grafico-barra-negativa/);
});

test('muchas barras siguen dentro del lienzo y con un ancho visible', () => {
  const rectas = revisar(graficoDeBarras(barrasDe(Array.from({ length: 500 }, (_, i) => i)), { formato }), 500);
  for (const r of rectas) assert.ok(Number(r.width) >= 0.9);
});

test('la descripción y cada <title> dicen todos los valores, y los textos salen escapados', () => {
  const svg = graficoDeBarras(
    [
      { etiqueta: HOSTILES.etiqueta, titulo: HOSTILES.atributo, valor: 1 },
      { etiqueta: 'jun', titulo: 'junio de 2026', valor: 2 },
    ],
    { descripcion: HOSTILES.comilla, formato },
  );
  revisar(svg, 2);
  for (const crudo of CRUDOS) assert.ok(!svg.includes(crudo), crudo);
  assert.equal(etiquetas(svg, 'svg')[0]['aria-label'], `${HOSTILES.comilla}: ${HOSTILES.atributo} $1, junio de 2026 $2.`);
  assert.ok(svg.includes('<title>junio de 2026: $2</title>'));
});

test('la barra proporcional: decorativa, entre vacía y llena, con cualquier dato', () => {
  const ancho = (valor, maximo) => {
    const svg = barraProporcional(valor, maximo);
    assert.equal(enLinea(svg), null);
    assert.doesNotMatch(svg, /NaN|Infinity/);
    assert.equal(etiquetas(svg, 'svg')[0]['aria-hidden'], 'true');
    return Number(etiquetas(svg, 'rect')[1].width);
  };
  assert.equal(ancho(50, 100), 50);
  assert.equal(ancho(100, 100), 100);
  assert.equal(ancho(0, 100), 0);
  assert.equal(ancho(-5, 100), 0);
  assert.equal(ancho(5, 0), 0);
  assert.equal(ancho(200, 100), 100);
  assert.equal(ancho(Number.NaN, 100), 0);
  assert.equal(ancho(Number.MAX_VALUE, Number.MAX_VALUE), 100);
  assert.equal(ancho('50', 100), 0);
});
