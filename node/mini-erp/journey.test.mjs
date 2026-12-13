// public/journey.js sin navegador: el script corre en un contexto de node:vm con un DOM mínimo y un
// widget falso, que guarda los oyentes para dispararlos a mano. Así se prueba el evento `progress`,
// que el cargador publicado todavía puede no disparar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const JS = await readFile(new URL('./public/journey.js', import.meta.url), 'utf8');

// Un elemento de mentira: lo que journey.js toca de cada uno.
function elemento() {
  const atributos = new Map();
  return {
    hidden: false,
    textContent: '',
    dataset: {},
    classList: { toggle() {} },
    escuchas: {},
    addEventListener(tipo, oyente) { this.escuchas[tipo] = oyente; },
    replaceChildren() {},
    append() {},
    setAttribute: (nombre, valor) => atributos.set(nombre, String(valor)),
    removeAttribute: (nombre) => atributos.delete(nombre),
    atributos,
    // <progress>: value y max se reflejan como atributos, como en el navegador.
    set value(v) { atributos.set('value', String(v)); },
    get value() { return Number(atributos.get('value') ?? 0); },
    set max(v) { atributos.set('max', String(v)); },
    get max() { return Number(atributos.get('max') ?? 1); },
  };
}

// Corre journey.js y devuelve los elementos, el contexto y cómo disparar un evento del widget.
async function recorrido() {
  const elementos = new Map();
  const oyentes = {};
  const contexto = {
    document: {
      body: { dataset: { marcaNombre: 'Andes ERP', marcaColor: '#1D4ED8' } },
      querySelector(selector) {
        if (!elementos.has(selector)) elementos.set(selector, elemento());
        return elementos.get(selector);
      },
      createElement: () => elemento(),
    },
    location: { port: '3000', assign() {} },
    console: { info() {} },
    setInterval: () => 1,
    clearInterval() {},
    // /sesion entrega un client_secret; /estado falla, y el panel de espera no se arma.
    fetch: async (ruta) =>
      String(ruta).startsWith('/sesion')
        ? { ok: true, status: 201, json: async () => ({ client_secret: 'sesion_de_prueba' }) }
        : { ok: false, status: 503, json: async () => ({}) },
    Enrolamiento: () => ({
      portabilidad: () => ({
        on: (evento, oyente) => { oyentes[evento] = oyente; },
        mount() {},
        unmount() {},
        update() {},
      }),
    }),
  };
  vm.createContext(contexto);
  vm.runInContext(JS, contexto);
  // empezar() espera la sesión antes de registrar los oyentes.
  await new Promise((listo) => setImmediate(listo));
  assert.ok(oyentes.progress, 'registra el oyente de progress');
  const $ = (selector) => elementos.get(selector);
  // El esperando que arma la página viene oculto.
  $('#esperando').hidden = true;
  return { $, contexto, emitir: (evento, datos) => oyentes[evento](datos) };
}

const AHORA = Date.parse('2026-12-12T15:00:00-03:00');
const hhmm = (iso) => {
  const hora = new Date(iso);
  return `${String(hora.getHours()).padStart(2, '0')}:${String(hora.getMinutes()).padStart(2, '0')}`;
};
const avance = (cambios) => ({ etapa: 'copiando', listados: 1280, completos: 812, proximo_intento: null, ...cambios });

test('leerAvance: cada etapa en palabras, sin porcentaje', async () => {
  const { contexto } = await recorrido();
  const leer = (a) => contexto.leerAvance(a, AHORA);

  assert.deepEqual(
    { ...leer(avance({ etapa: 'buscando', listados: null, completos: null })) },
    { texto: 'Buscando los documentos en el SII…', barra: null },
  );
  const copiando = leer(avance());
  assert.equal(copiando.texto, 'Copiando documentos desde el SII: 812 de 1.280');
  assert.deepEqual({ ...copiando.barra }, { valor: 812, maximo: 1280 });
  assert.equal(leer(avance({ etapa: 'revisando', completos: 1280 })).texto, 'Revisando los documentos: 1.280 de 1.280');
  assert.equal(
    leer(avance({ etapa: 'reintentando' })).texto,
    '812 de 1.280. Algunos documentos no bajaron; se reintenta solo.',
  );
  for (const etapa of ['buscando', 'copiando', 'revisando', 'reintentando']) {
    assert.doesNotMatch(leer(avance({ etapa })).texto, /%|minuto|hora(s)? restante/, etapa);
  }
});

test('leerAvance: sin números, el texto no los inventa y la barra queda indeterminada', async () => {
  const { contexto } = await recorrido();
  const sinNumeros = (etapa) => contexto.leerAvance(avance({ etapa, listados: null, completos: null }), AHORA);
  assert.equal(sinNumeros('copiando').texto, 'Copiando documentos desde el SII');
  assert.equal(sinNumeros('revisando').texto, 'Revisando los documentos');
  assert.equal(sinNumeros('reintentando').texto, 'Algunos documentos no bajaron; se reintenta solo.');
  for (const etapa of ['buscando', 'copiando', 'revisando', 'reintentando']) assert.equal(sinNumeros(etapa).barra, null, etapa);
  // En buscando, aunque vengan números, no se muestran.
  assert.equal(contexto.leerAvance(avance({ etapa: 'buscando' }), AHORA).texto, 'Buscando los documentos en el SII…');
});

test('leerAvance: el próximo intento se muestra solo si es futuro', async () => {
  const { contexto } = await recorrido();
  const futuro = '2026-12-12T15:40:00-03:00';
  assert.equal(
    contexto.leerAvance(avance({ etapa: 'reintentando', proximo_intento: futuro }), AHORA).texto,
    `812 de 1.280. Algunos documentos no bajaron; se reintenta solo. Próximo intento a las ${hhmm(futuro)}.`,
  );
  const pasado = contexto.leerAvance(avance({ etapa: 'reintentando', proximo_intento: '2026-12-12T14:40:00-03:00' }), AHORA);
  assert.equal(pasado.texto, '812 de 1.280. Algunos documentos no bajaron; se reintenta solo.');
  // Puede venir en otra etapa: es válido, y no cambia el texto.
  assert.equal(
    contexto.leerAvance(avance({ proximo_intento: futuro }), AHORA).texto,
    'Copiando documentos desde el SII: 812 de 1.280',
  );
});

test('leerAvance: lo que no tiene la forma esperada devuelve null', async () => {
  const { contexto } = await recorrido();
  const invalidos = [
    undefined,
    null,
    'copiando',
    [],
    {},
    avance({ etapa: 'terminado' }),
    avance({ etapa: undefined }),
    avance({ listados: null }),
    avance({ completos: null }),
    avance({ completos: '812' }),
    avance({ listados: -1 }),
    avance({ completos: 1.5 }),
    avance({ completos: 2000 }),
    avance({ listados: Number.NaN }),
    avance({ proximo_intento: 'mañana' }),
    avance({ proximo_intento: 1765562400000 }),
    avance({ proximo_intento: undefined }),
  ];
  for (const valor of invalidos) assert.equal(contexto.leerAvance(valor, AHORA), null, JSON.stringify(valor));
});

test('el bloque de avance está oculto hasta el primer progress y pinta el texto y la barra', async () => {
  const { $, emitir } = await recorrido();
  assert.equal($('#avance').hidden, true);

  emitir('progress', { tipo: 'progress', avance: avance({ etapa: 'buscando', listados: null, completos: null }) });
  assert.equal($('#avance').hidden, false);
  assert.equal($('#avance-texto').textContent, 'Buscando los documentos en el SII…');
  assert.equal($('#avance-barra').atributos.has('value'), false, 'indeterminada');

  emitir('progress', { tipo: 'progress', avance: avance() });
  assert.equal($('#avance-texto').textContent, 'Copiando documentos desde el SII: 812 de 1.280');
  assert.equal($('#avance-barra').atributos.get('value'), '812');
  assert.equal($('#avance-barra').atributos.get('max'), '1280');

  // Un mensaje con otra forma no pinta nada: queda lo anterior.
  emitir('progress', { tipo: 'progress', avance: { etapa: 'copiando', listados: 'muchos' } });
  emitir('progress', undefined);
  assert.equal($('#avance-texto').textContent, 'Copiando documentos desde el SII: 812 de 1.280');
});

test('un progress inválido como primer mensaje no muestra el bloque', async () => {
  const { $, emitir } = await recorrido();
  emitir('progress', { tipo: 'progress', avance: { etapa: 'otra' } });
  assert.equal($('#avance').hidden, true);
  assert.equal($('#avance-texto').textContent, '');
});

test('completed oculta el avance, y un progress atrasado no lo vuelve a mostrar', async () => {
  const { $, emitir } = await recorrido();
  emitir('progress', { tipo: 'progress', avance: avance() });
  assert.equal($('#avance').hidden, false);
  emitir('completed', { tipo: 'completed' });
  assert.equal($('#avance').hidden, true);
  assert.equal($('#esperando').hidden, false);
  emitir('progress', { tipo: 'progress', avance: avance({ completos: 900 }) });
  assert.equal($('#avance').hidden, true);
});

test('la sesión renovada no oculta el avance: el recorrido sigue', async () => {
  const { $, emitir } = await recorrido();
  emitir('progress', { tipo: 'progress', avance: avance() });
  await emitir('session_expired', { tipo: 'session_expired' });
  assert.equal($('#avance').hidden, false);
});

test('«Reintentar» empieza otro recorrido y oculta el avance del anterior', async () => {
  const { $, emitir } = await recorrido();
  emitir('progress', { tipo: 'progress', avance: avance() });
  $('#reintentar').escuchas.click();
  assert.equal($('#avance').hidden, true);
});

test('el avance se pinta como texto, y el oyente se registra antes de montar', () => {
  assert.ok(JS.indexOf("portabilidad.on('progress'") < JS.indexOf("portabilidad.mount('#portabilidad')"));
  assert.doesNotMatch(JS, /innerHTML|insertAdjacentHTML|\.style\b/);
});
