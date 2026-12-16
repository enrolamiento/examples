// Guardas que leen el fuente del Mini ERP. Cuidan lo que una prueba de comportamiento no ve: que la
// interfaz no se mezcle con la integración, que nada salga en línea y que el ejemplo no gane dependencias.
// G8, que todo texto de interfaz pase por escapar, tiene su propio archivo: escape.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const AQUI = new URL('./', import.meta.url);
const leer = (ruta) => readFile(new URL(ruta, AQUI), 'utf8');
const fuentesDe = async (carpeta) => (await readdir(new URL(carpeta, AQUI))).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs')).map((n) => `${carpeta}${n}`);

// Lo que importa un archivo: los especificadores de sus import y export … from.
const importa = (fuente) => [...fuente.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? m[2]);

// La integración: lo que usted copia a su sistema. La interfaz: las pantallas del ejemplo.
const INTEGRACION = ['notices.mjs', 'import.mjs', 'simulate.mjs'];
const VISTAS = await fuentesDe('views/');

test('G1: ninguna vista escribe un estilo, un script sin src ni un manejador en línea', async () => {
  for (const archivo of ['views.mjs', ...VISTAS]) {
    const fuente = await leer(archivo);
    assert.doesNotMatch(fuente, /<style\b/i, `${archivo}: <style>`);
    assert.doesNotMatch(fuente, /<[a-z][^>`]*\s(?:style|on[a-z]+)\s*=/i, `${archivo}: un atributo style u on…=`);
    assert.doesNotMatch(fuente, /<script(?![^>]*\bsrc=)/i, `${archivo}: un <script> sin src`);
  }
});

// Los bloques `@layer movimiento { … }` de una hoja, y la hoja sin ellos. Cuenta llaves sobre el CSS sin
// comentarios: un comentario puede nombrar una animación para explicarla.
function capasDeMovimiento(css) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bloques = [];
  let resto = '';
  let desde = 0;
  for (const encontrado of limpio.matchAll(/@layer\s+movimiento\s*\{/g)) {
    if (encontrado.index < desde) continue;
    let nivel = 1;
    let i = encontrado.index + encontrado[0].length;
    for (; i < limpio.length && nivel > 0; i++) nivel += limpio[i] === '{' ? 1 : limpio[i] === '}' ? -1 : 0;
    resto += limpio.slice(desde, encontrado.index);
    bloques.push(limpio.slice(encontrado.index, i));
    desde = i;
  }
  return { bloques, resto: resto + limpio.slice(desde) };
}

// Lo que mueve algo: una propiedad animation o transition (no view-transition-name), un @keyframes o
// el @view-transition del cambio de página.
const MOVIMIENTO = /(?<![-\w])(?:animation|transition)(?:-[a-z-]+)?\s*:|@keyframes\b|@view-transition\b/i;
const REDUCIDO = /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/;

test('G2: la hoja de estilos no trae nada de otro sitio', async () => {
  const css = await leer('public/app.css');
  assert.doesNotMatch(css, /@import/i, 'un @import');
  assert.doesNotMatch(css, /url\(/i, 'un url(): la política de seguridad solo deja lo del propio origen');
});

test('G2: las capas se declaran una vez, arriba, en el orden de la cascada', async () => {
  const css = (await leer('public/app.css')).replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.match(css, /^@layer base, layout, componentes, pantallas, movimiento;/);
  assert.equal([...css.matchAll(/@layer\s+[\w-]+\s*(?:,\s*[\w-]+\s*)+;/g)].length, 1, 'el orden de las capas se declara una sola vez');
  // Nada fuera de una capa: una regla suelta le ganaría a todas sin que se note.
  let nivel = 0;
  for (const trozo of css.split(/([{}])/)) {
    if (trozo === '{') nivel++;
    else if (trozo === '}') nivel--;
    else if (nivel === 0) assert.match(trozo.trim(), /^(?:@layer\s+[\w-]+(?:\s*,\s*[\w-]+)*\s*;?)?\s*(?:@layer\s+[\w-]+)?$/, `una regla fuera de una capa: ${trozo.trim().slice(0, 60)}`);
  }
});

test('G2: toda animación y transición vive en @layer movimiento, y cada bloque se apaga con prefers-reduced-motion', async () => {
  const { bloques, resto } = capasDeMovimiento(await leer('public/app.css'));
  assert.ok(bloques.length > 0, 'no hay @layer movimiento');
  assert.doesNotMatch(resto, MOVIMIENTO, `algo se mueve fuera de @layer movimiento: ${MOVIMIENTO.exec(resto)?.[0]}`);
  for (const bloque of bloques) {
    if (MOVIMIENTO.test(bloque)) assert.match(bloque, REDUCIDO, `un @layer movimiento sin su prefers-reduced-motion: ${bloque.slice(0, 80)}`);
  }
});

test('G2: en un teléfono la transición entre páginas no nombra piezas: WebKit la muestra en negro', async () => {
  const css = (await leer('public/app.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  // Cada view-transition-name que no sea none vive dentro de un @media (min-width: 761px) { … }.
  for (const m of css.matchAll(/view-transition-name:\s*([\w-]+)/g)) {
    if (m[1] === 'none') continue;
    const antes = css.slice(0, m.index);
    const media = antes.lastIndexOf('@media');
    const bloque = antes.slice(media);
    const abiertas = (bloque.match(/{/g) ?? []).length - (bloque.match(/}/g) ?? []).length;
    assert.ok(media !== -1 && /^@media \(min-width: 761px\)/.test(bloque) && abiertas >= 2, `view-transition-name: ${m[1]} fuera de @media (min-width: 761px)`);
  }
  assert.match(css, /@view-transition\s*{\s*navigation:\s*auto;/, 'la transición entre páginas sigue activa');
});

test('G2: la guarda del movimiento ve lo que está fuera de lugar', () => {
  const malo = capasDeMovimiento('@layer pantallas { .a { transition: opacity 1s; } } @layer movimiento { .b { animation: x 1s; } }');
  assert.match(malo.resto, MOVIMIENTO);
  assert.doesNotMatch(malo.bloques[0], REDUCIDO);
  const bueno = capasDeMovimiento('/* transition: no */ @layer layout { .m { view-transition-name: menu; } } @layer movimiento { .b { transition: transform 1s; } @media (prefers-reduced-motion: reduce) { * { transition: none; } } }');
  assert.doesNotMatch(bueno.resto, MOVIMIENTO);
  assert.match(bueno.bloques[0], REDUCIDO);
  assert.match(capasDeMovimiento('@keyframes x { from { opacity: 0 } }').resto, MOVIMIENTO);
});

test('G3: lo que se sirve de public/ es una lista cerrada, y son los archivos que hay', async () => {
  const app = await leer('app.mjs');
  const lista = [...(/const PUBLICOS = \{([\s\S]*?)\n\};/.exec(app)?.[1] ?? '').matchAll(/'\/public\/([^']+)':\s*\['\.\/public\/([^']+)'/g)];
  assert.ok(lista.length > 0, 'no se pudo leer PUBLICOS de app.mjs');
  for (const [, servido, archivo] of lista) assert.equal(servido, archivo, 'cada archivo se sirve con su propio nombre');
  assert.deepEqual(lista.map((m) => m[1]).sort(), (await readdir(new URL('public/', AQUI))).sort());
});

test('G4: la interfaz no importa la integración ni el SDK, y la integración no importa la interfaz', async () => {
  for (const archivo of VISTAS) {
    for (const modulo of importa(await leer(archivo))) {
      assert.ok(modulo.startsWith('./') || modulo === '../config.mjs', `${archivo} importa ${modulo}: una vista solo importa otras vistas y la configuración`);
    }
  }
  for (const archivo of INTEGRACION) {
    for (const modulo of importa(await leer(archivo))) assert.doesNotMatch(modulo, /views|testing/, `${archivo} importa ${modulo}`);
  }
});

test('G5: las vistas no leen el almacén ni el disco: reciben los datos de quien las llama', async () => {
  for (const archivo of VISTAS) {
    // Sin los comentarios: uno puede nombrar al almacén para explicar de dónde llega un dato.
    const codigo = (await leer(archivo)).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codigo, /node:fs|store\.mjs|almacen\./, archivo);
  }
});

test('G6: ninguna ruta arma una expresión regular con un valor que llega del pedido', async () => {
  // search.mjs recibe la consulta tal cual: es el primero que tiene que compararla como texto.
  for (const archivo of ['app.mjs', 'store.mjs', 'queries.mjs', 'analytics.mjs', 'search.mjs', 'csv.mjs', ...VISTAS]) assert.doesNotMatch(await leer(archivo), /new RegExp\(/, archivo);
});

test('la cobertura mide los cuatro módulos puros: analytics, queries, search y csv', async () => {
  const { scripts } = JSON.parse(await leer('../package.json'));
  for (const modulo of ['analytics', 'queries', 'search', 'csv']) assert.ok(scripts['test:cobertura'].split(' ').includes(`--test-coverage-include=mini-erp/${modulo}.mjs`), modulo);
  // Y CI lo corre: un umbral que nadie mide no protege nada.
  assert.match(await leer('../../.github/workflows/ci.yml'), /^\s+run: npm run test:cobertura$/m);
});

test('las cuentas son puras y las consultas son la única puerta: analytics no importa nada ni mira el reloj', async () => {
  // Sin los comentarios: pueden nombrar el reloj para decir que no se usa.
  const analytics = (await leer('analytics.mjs')).replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(importa(analytics), [], 'analytics.mjs importa algo');
  assert.doesNotMatch(analytics, /\bDate\b|process\.|node:/, 'analytics.mjs mira el reloj, el proceso o el disco');
  // search.mjs, para buscar sobre el mismo índice: también es puro.
  for (const modulo of importa(await leer('queries.mjs'))) assert.ok(['./analytics.mjs', './search.mjs', './store.mjs'].includes(modulo), `queries.mjs importa ${modulo}`);
});

test('G7: el ejemplo no ganó dependencias: el SDK y fflate, nada más', async () => {
  const paquete = JSON.parse(await leer('../package.json'));
  assert.deepEqual(Object.keys(paquete.dependencies).sort(), ['enrolamiento', 'fflate']);
  assert.equal(paquete.devDependencies, undefined);
});

test('G7: los recorridos en navegador (e2e/) tienen sus dependencias, fijadas, y npm test no los corre', async () => {
  const paquete = JSON.parse(await leer('e2e/package.json'));
  assert.equal(paquete.private, true);
  assert.equal(paquete.dependencies, undefined, 'nada de e2e/ llega a quien instala el ejemplo');
  assert.deepEqual(Object.keys(paquete.devDependencies).sort(), ['axe-core', 'playwright']);
  for (const [nombre, version] of Object.entries(paquete.devDependencies)) assert.match(version, /^\d+\.\d+\.\d+$/, `${nombre} va en una versión exacta`);
  const bloqueo = JSON.parse(await leer('e2e/package-lock.json'));
  assert.deepEqual(bloqueo.packages[''].devDependencies, paquete.devDependencies, 'el package-lock.json está al día');
  // node --test, sin argumentos, corre los archivos con estos nombres: los de e2e/ necesitan un navegador.
  for (const archivo of await readdir(new URL('e2e/', AQUI))) {
    assert.doesNotMatch(archivo, /(?:^|[.\-_])test(?:[.\-_]|$)/, `e2e/${archivo}: npm test lo correría`);
  }
});

test('G7: npm run recorridos arranca el corredor, no el módulo que solo define los recorridos', async () => {
  // recorridos.mjs solo exporta la lista: si el script lo apuntara a él, saldría con 0 sin abrir un navegador y
  // CI daría por buenos unos recorridos que nunca corrieron.
  const paquete = JSON.parse(await leer('e2e/package.json'));
  assert.equal(paquete.scripts.recorridos, 'node correr.mjs');
  assert.match(await leer('e2e/correr.mjs'), /from '\.\/recorridos\.mjs'/);
});

test('nada del ERP importa los recorridos en navegador', async () => {
  for (const archivo of [...(await fuentesDe('./')), ...VISTAS, ...(await fuentesDe('testing/'))]) {
    for (const modulo of importa(await leer(archivo))) assert.doesNotMatch(modulo, /e2e\//, `${archivo} importa ${modulo}`);
  }
});

test('lo de testing/ es de las pruebas: nada del ERP lo importa', async () => {
  for (const archivo of [...(await fuentesDe('./')), ...VISTAS]) {
    for (const modulo of importa(await leer(archivo))) assert.doesNotMatch(modulo, /testing\//, `${archivo} importa ${modulo}`);
  }
});

test('views.mjs solo reúne las pantallas: reexporta, sin código propio', async () => {
  const sinComentarios = (await leer('views.mjs')).replace(/^\/\/.*$/gm, '').trim();
  for (const renglon of sinComentarios.split('\n').filter(Boolean)) assert.match(renglon, /^export \{[^}]+\} from '\.\/views\/[a-z]+\.mjs';$/);
});

// Lo que se publica con el ejemplo: todo archivo de texto de mini-erp/ (y el README de node/), menos lo que no
// se versiona (node_modules, los datos importados, las capturas). Esta misma prueba queda fuera: nombra lo
// que busca.
async function publicados(carpeta = new URL('./', AQUI)) {
  const archivos = [];
  for (const entrada of await readdir(carpeta, { withFileTypes: true })) {
    if (['node_modules', 'datos', 'capturas'].includes(entrada.name)) continue;
    const url = new URL(entrada.name + (entrada.isDirectory() ? '/' : ''), carpeta);
    if (entrada.isDirectory()) archivos.push(...(await publicados(url)));
    else if (/\.(?:mjs|js|css|html|md|json)$/.test(entrada.name)) archivos.push(url);
  }
  return archivos;
}

test('el ejemplo no nombra lo que el lector no tiene: rutas de una máquina, ramas locales ni documentos de planificación', async () => {
  const archivos = [...(await publicados()), new URL('../README.md', AQUI)].filter((url) => url.href !== import.meta.url);
  assert.ok(archivos.length > 50, `solo ${archivos.length} archivos: ¿cambió la carpeta?`);
  // Lo que en cualquier parte delata la máquina de quien lo escribió.
  const NUNCA = /\/home\/|\/Users\/|[A-Z]:\\Users\\/;
  // Referencias a un plan, a sus fases o tareas, o a ramas de trabajo: quien lee el ejemplo no las tiene.
  const INTERNAS = /\berp-(?:phase-\d|refactor|w\d)|\bplan\s*(?:,\s*)?§|§\s*\d[\d.]*\s+del plan|\bdel plan\b|\bel plan\b|\bTask \d|\bFases? \d|\boleada\b|\(M\d{1,2}\)|\bM\d{1,2}:/;
  // Un /tmp/ en un comentario es una carpeta de quien lo escribió; como valor de una prueba, es un texto más.
  const COMENTARIO_CON_TMP = /^\s*(?:\/\/|\/?\*|<!--|#).*\/tmp\//;
  const hallados = [];
  for (const url of archivos) {
    const nombre = url.pathname.slice(new URL('../', AQUI).pathname.length);
    const lineas = (await readFile(url, 'utf8')).split('\n');
    lineas.forEach((linea, i) => {
      if (NUNCA.test(linea) || INTERNAS.test(linea) || COMENTARIO_CON_TMP.test(linea) || (nombre.endsWith('.md') && /\/tmp\//.test(linea))) hallados.push(`${nombre}:${i + 1} ${linea.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hallados, []);
});

test('las vistas arman la dirección de un documento con hrefDeDocumento, que codifica el id', async () => {
  for (const archivo of VISTAS) {
    const codigo = (await leer(archivo)).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(codigo, /\/\$\{[^}]*\bid\}/, `${archivo}: un id interpolado en una ruta sin hrefDeDocumento`);
  }
});
