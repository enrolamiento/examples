// G8: todo texto de interfaz pasa por escapar. El rastreo (crawl.test.mjs) lo prueba con los datos hostiles que
// se le ocurrieron a alguien; esta guarda lee el fuente y lo exige de cada ${…} de cada plantilla de HTML de
// views/, aunque ningún respaldo de prueba llegue a esa rama. La regla, y cómo nombrar un trozo de HTML que
// armó una vista (…Html), están en testing/plantillas.mjs.
//
// Y lo mismo en el navegador: public/*.js arma el DOM con createElement y textContent, nunca con innerHTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { CRUDOS, HOSTILES, azar } from './testing/backups.mjs';
import { ESCAPADORES, revisarScript, revisarVistas, tokenizar } from './testing/plantillas.mjs';
import { escapar, fecha, monto, numero } from './views/layout.mjs';

const AQUI = new URL('./', import.meta.url);
const leer = (ruta) => readFile(new URL(ruta, AQUI), 'utf8');

// Todas las vistas, como las lee la guarda: { 'views/x.mjs': fuente }.
const VISTAS = Object.fromEntries(
  await Promise.all(
    (await readdir(new URL('views/', AQUI)))
      .filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs'))
      .sort()
      .map(async (n) => [`views/${n}`, await leer(`views/${n}`)]),
  ),
);
const SCRIPTS = (await readdir(new URL('public/', AQUI))).filter((n) => n.endsWith('.js')).map((n) => `public/${n}`);

const comoTexto = (problemas) => problemas.map((p) => `  ${p.archivo}:${p.linea} ${p.motivo}`).join('\n');

test('G8: cada ${…} de cada plantilla de HTML de views/ escapa, es un literal o es HTML de una vista', () => {
  const { problemas, interpolaciones } = revisarVistas(VISTAS);
  assert.deepEqual(problemas, [], `Interpolaciones sin escapar:\n${comoTexto(problemas)}`);
  // Que la guarda vea algo: si dejara de reconocer las plantillas, pasaría sin revisar nada.
  assert.ok(interpolaciones > 400, `la guarda revisó solo ${interpolaciones} interpolaciones`);
  assert.ok(Object.keys(VISTAS).length >= 8, 'faltan vistas');
});

test('G8: cada pantalla que exporta views/ devuelve solo HTML seguro', () => {
  const { seguras } = revisarVistas(VISTAS);
  for (const [archivo, fuente] of Object.entries(VISTAS)) {
    for (const [, nombre] of fuente.matchAll(/^export function (pagina\w*)\(/gm)) assert.ok(seguras.has(`${archivo}#${nombre}`), `${archivo}: ${nombre}() devuelve algo que la guarda no sabe seguro`);
  }
});

test('G8: lo que recibe HTML ya armado no sale de views/: app.mjs no puede pasarle un dato', async () => {
  // views.mjs es la puerta de app.mjs a las vistas; una función con un parámetro …Html que pasara por ella
  // recibiría lo que app.mjs le diera, sin que la guarda viera la llamada.
  const { parametrosHtml } = revisarVistas(VISTAS);
  assert.ok(parametrosHtml.has('views/layout.mjs#pagina'), 'pagina() desarma cuerpo en cuerpoHtml: la guarda revisa cada llamada');
  const exportadas = [...(await leer('views.mjs')).matchAll(/^export \{([^}]+)\} from '\.\/(views\/[a-z]+\.mjs)';$/gm)].flatMap(([, nombres, archivo]) => nombres.split(',').map((n) => `${archivo}#${n.trim()}`));
  assert.ok(exportadas.length > 10, 'no se pudo leer views.mjs');
  for (const clave of exportadas) assert.ok(!parametrosHtml.has(clave), `${clave} recibe HTML y lo exporta views.mjs`);
});

// --- Los escapadores escapan ----------------------------------------------------------------------------

// Textos difíciles: los hostiles de las pruebas y textos al azar con todo lo que tiene significado en HTML.
const { siguiente: azarDe } = azar(808);
const DIFICILES = [
  ...Object.values(HOSTILES),
  ...CRUDOS,
  '',
  '&amp;',
  '&#39;',
  '\u0000< >',
  ...Array.from({ length: 300 }, () => Array.from({ length: 1 + Math.floor(azarDe() * 12) }, () => '<>"\'&=/`; ab\n'[Math.floor(azarDe() * 14)]).join('')),
];

test('escapar() deja un texto que no abre ni cierra nada en HTML, y se puede volver al original', () => {
  const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
  for (const texto of [...DIFICILES, null, undefined, 0, 12.5, { toString: () => '<b>' }]) {
    const escapado = escapar(texto);
    assert.doesNotMatch(escapado, /[<>"']/, `escapar(${JSON.stringify(texto)})`);
    // Todo & empieza una de las cinco entidades: nada queda a medio escapar.
    assert.doesNotMatch(escapado, /&(?!(?:amp|lt|gt|quot|#39);)/, `escapar(${JSON.stringify(texto)})`);
    assert.equal(escapado.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTIDADES[e]), String(texto ?? ''));
  }
});

test('numero() devuelve solo cifras, puntos, una coma y un signo, venga lo que venga', () => {
  // Hasta 1e21: desde ahí numero() lanza (toFixed pasa a notación exponencial), lo que no deja pasar nada sin
  // escapar pero sí rompe la página; está anotado aparte, no es asunto de esta guarda.
  const valores = [...DIFICILES, null, undefined, NaN, Infinity, -Infinity, 0, -0, 1e20, -1e20, 5e-324, 1234567.891234, -42, 0.1 + 0.2, {}, [], [1], true, 10n];
  for (let i = 0; i < 300; i++) valores.push((azarDe() - 0.5) * 10 ** Math.floor(azarDe() * 21));
  for (const valor of valores) assert.match(numero(valor), /^(?:-?\d{1,3}(?:\.\d{3})*(?:,\d{1,4})?|—)$/, `numero(${String(valor)})`);
});

test('fecha() y monto() no escapan: por eso la guarda no confía en ellas y van dentro de escapar()', () => {
  // Si alguien las agregara a ESCAPADORES, esta prueba dice por qué no.
  assert.equal(fecha('<b>'), '<b>');
  assert.match(monto(1, '<b>'), /<b>/);
  assert.deepEqual([...ESCAPADORES].sort(), ['escapar', 'numero']);
});

// --- Quitar un escapar se nota -------------------------------------------------------------------------

// La vista `archivo` con `antes` cambiado por `despues` (que tiene que aparecer una sola vez).
function cambiada(archivo, antes, despues) {
  const fuente = VISTAS[archivo];
  assert.equal(fuente.split(antes).length, 2, `${archivo}: «${antes}» tiene que aparecer una vez (¿cambió la vista?)`);
  return { ...VISTAS, [archivo]: fuente.replace(antes, despues) };
}
const lineaDe = (fuente, texto) => fuente.slice(0, fuente.indexOf(texto)).split('\n').length;

for (const [archivo, antes, despues] of [
  ['views/layout.mjs', '<li aria-current="page">${escapar(m.texto)}</li>', '<li aria-current="page">${m.texto}</li>'],
  ['views/home.mjs', '<h1>${escapar(razon)}</h1>', '<h1>${razon}</h1>'],
  ['views/records.mjs', '${escapar(`/${libro}/${d.id}`)}">${escapar(nombreCorto(d))}</a>', '${escapar(`/${libro}/${d.id}`)}">${nombreCorto(d)}</a>'],
  ['views/search.mjs', 'value="${escapar(q)}"', 'value="${q}"'],
  ['views/document.mjs', '<dd>${escapar(valor)}</dd></div>`).join(\'\\n              \')}\n            </dl>\n          </div>`;', '<dd>${valor}</dd></div>`).join(\'\\n              \')}\n            </dl>\n          </div>`;'],
]) {
  test(`G8 falla si se quita el escapar de ${archivo}, línea ${lineaDe(VISTAS[archivo], antes)}`, () => {
    const linea = lineaDe(VISTAS[archivo], antes);
    const { problemas } = revisarVistas(cambiada(archivo, antes, despues));
    assert.ok(problemas.some((p) => p.archivo === archivo && p.linea === linea), `no se vio:\n${comoTexto(problemas)}`);
  });
}

test('G8 falla si se quita cualquier escapar() de un dato, en cualquier vista', () => {
  // Cada ${escapar(X)} de una plantilla de HTML, cambiado por ${X}. Sobrevive solo si X ya era seguro solo
  // (un literal o un numero()): ahí escapar() no hace nada.
  let mutantes = 0;
  const sobrevivientes = [];
  for (const [archivo, fuente] of Object.entries(VISTAS)) {
    for (const { inicio, fin, interior } of escaparesDe(fuente)) {
      mutantes++;
      const mutada = fuente.slice(0, inicio) + interior + fuente.slice(fin);
      const linea = fuente.slice(0, inicio).split('\n').length;
      const { problemas } = revisarVistas({ ...VISTAS, [archivo]: mutada });
      if (!problemas.some((p) => p.archivo === archivo && p.linea === linea)) sobrevivientes.push(`${archivo}:${linea} ${interior}`);
    }
  }
  assert.ok(mutantes > 150, `solo ${mutantes} escapar() en las vistas`);
  const datos = sobrevivientes.filter((s) => !/^\S+ (?:'[^']*'|numero\(.*\))$/.test(s) && !YA_SEGUROS.has(s.replace(/^\S+ /, '')));
  assert.deepEqual(datos, [], 'quitar estos escapar() no se nota');
});

// Los escapar(X) cuya X ya es segura sola, revisados uno a uno: literales elegidos con un ?:, constantes del
// módulo hechas de literales, y textos con solo números. Ahí escapar() no cambia nada y quitarlo no se nota.
// Uno nuevo que entre acá tiene que ser de la misma clase: lo que dependa de un dato no va en esta lista.
const YA_SEGUROS = new Set([
  "libro === 'ventas' ? 'Cliente' : 'Proveedor'",
  "libro === 'ventas' ? 'cliente' : 'proveedor'",
  "NOTA_DEL_MODO[config.modo] ?? ''",
  'REGLA',
  'SESION_DE[config.modo]',
  'DONDE_SEGUIRLO[config.modo]',
  '`${numero(escondidasHtml.length)} más`',
  '`Se ven ${numero(g.resultados.length)} de ${numero(total)}. Escribe algo más preciso, o mira `',
  "LISTA_DE[g.grupo] ?? '/'",
]);

// Los escapar(X) que son una interpolación entera de una plantilla de HTML: dónde empiezan y terminan en el
// fuente, y X.
function escaparesDe(fuente) {
  const encontrados = [];
  const recorrer = (tokens) => {
    for (const t of tokens) {
      if (t.tipo !== 'plantilla') continue;
      const deHtml = t.textos.some((x) => /[<>]/.test(x));
      for (const e of t.expresiones) {
        const [primero, abre] = e.tokens;
        const ultimo = e.tokens.at(-1);
        if (deHtml && primero?.valor === 'escapar' && abre?.valor === '(' && ultimo?.valor === ')' && cierraAlFinal(e.tokens)) {
          encontrados.push({ inicio: primero.inicio, fin: ultimo.inicio + 1, interior: fuente.slice(abre.inicio + 1, ultimo.inicio) });
        }
        recorrer(e.tokens);
      }
    }
  };
  recorrer(tokenizar(fuente).tokens);
  return encontrados;
}

// Si el ( del segundo token cierra con el último: escapar(a) + escapar(b) no es un solo escapar.
function cierraAlFinal(tokens) {
  let nivel = 0;
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].tipo !== 'signo') continue;
    if (tokens[i].valor === '(') nivel++;
    if (tokens[i].valor === ')' && --nivel === 0) return i === tokens.length - 1;
  }
  return false;
}

// --- public/: el navegador ------------------------------------------------------------------------------

test('G8: los scripts de public/ arman el DOM con createElement y textContent, nunca con innerHTML y parecidos', async () => {
  assert.ok(SCRIPTS.length >= 2, 'no hay scripts en public/');
  for (const archivo of SCRIPTS) {
    const problemas = revisarScript(await leer(archivo));
    assert.deepEqual(problemas, [], `${archivo}:\n${problemas.map((p) => `  ${p.linea} ${p.motivo}`).join('\n')}`);
  }
});

test('G8 falla si un script de public/ escribe HTML con innerHTML, insertAdjacentHTML u outerHTML', async () => {
  const ui = await leer('public/ui.js');
  const antes = 'if (texto !== undefined) elemento.textContent = texto;';
  assert.equal(ui.split(antes).length, 2, 'cambió crear() de ui.js');
  for (const despues of ['if (texto !== undefined) elemento.innerHTML = texto;', "if (texto !== undefined) elemento.insertAdjacentHTML('beforeend', texto);", 'if (texto !== undefined) elemento.outerHTML = texto;']) {
    const problemas = revisarScript(ui.replace(antes, despues));
    assert.equal(problemas.length, 1, despues);
    assert.equal(problemas[0].linea, lineaDe(ui, antes));
  }
  const journey = await leer('public/journey.js');
  assert.ok(revisarScript(journey.replace('textoDeError.textContent = texto;', 'document.write(texto);')).some((p) => /document\.write/.test(p.motivo)));
});
