// public/journey.js sin navegador: el script corre en un contexto de node:vm con un DOM mínimo y un
// widget falso, que guarda los oyentes para dispararlos a mano. Así se prueba el evento `progress`,
// que el cargador publicado todavía puede no disparar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { cuantas, enLinea, etiquetas, levantarSitio, textoDe } from './testing/site.mjs';

const JS = await readFile(new URL('./public/journey.js', import.meta.url), 'utf8');

// Un elemento de mentira: lo que journey.js toca de cada uno. Guarda sus hijos, sus clases y sus
// atributos, para afirmar sobre lo que el script arma sin un DOM de verdad.
function elemento(etiqueta = 'div') {
  const atributos = new Map();
  const clases = new Set();
  return {
    etiqueta,
    hidden: false,
    disabled: false,
    textContent: '',
    dataset: {},
    hijos: [],
    escuchas: {},
    // Lo que se desplaza: la altura del contenido crece con cada elemento de adentro; la caja mide 100.
    scrollTop: 0,
    clientHeight: 100,
    get scrollHeight() { return Math.max(this.clientHeight, (todos(this).length - 1) * 20); },
    set className(valor) { clases.clear(); for (const c of String(valor).split(/\s+/).filter(Boolean)) clases.add(c); },
    get className() { return [...clases].join(' '); },
    classList: {
      toggle(clase, forzar) { (forzar ?? !clases.has(clase)) ? clases.add(clase) : clases.delete(clase); },
      contains: (clase) => clases.has(clase),
    },
    addEventListener(tipo, oyente) { this.escuchas[tipo] = oyente; },
    replaceChildren(...hijos) { this.hijos = hijos; },
    append(...hijos) { this.hijos.push(...hijos); },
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

// Todos los elementos de un árbol armado con createElement, en orden.
const todos = (raiz) => [raiz, ...raiz.hijos.flatMap(todos)];
const buscar = (raiz, prueba) => todos(raiz).find(prueba);
const conClase = (raiz, clase) => buscar(raiz, (e) => e.classList.contains(clase));

const esperar = () => new Promise((listo) => setImmediate(listo));

// Corre journey.js y devuelve los elementos, el contexto y cómo disparar un evento del widget.
// servidor: lo que responden /sesion, /estado y /simular; se puede cambiar entre consultas.
// sinMovimiento: lo que contesta matchMedia('(prefers-reduced-motion: reduce)').
async function recorrido({ servidor: cambios = {}, sinMovimiento = false, conWidget = true } = {}) {
  const servidor = {
    sesion: { ok: true, status: 201, cuerpo: { client_secret: 'sesion_de_prueba' } },
    // Por omisión /estado falla, y el panel de espera no se arma.
    estado: null,
    simular: 202,
    pedidos: [],
    ...cambios,
  };
  const elementos = new Map();
  const oyentes = {};
  // Los relojes no corren solos: la prueba los suelta con `relojes.correr()`.
  const pendientes = [];
  const relojes = {
    pendientes,
    ultimo: 0,
    intervalos: [],
    detenidos: [],
    correr() { while (pendientes.length > 0) pendientes.shift().fn(); },
  };
  const navegacion = [];
  const contexto = {
    document: {
      body: { dataset: { marcaNombre: 'Andes ERP', marcaColor: '#1D4ED8' } },
      querySelector(selector) {
        if (!elementos.has(selector)) elementos.set(selector, elemento());
        return elementos.get(selector);
      },
      createElement: (etiqueta) => elemento(etiqueta),
    },
    location: { port: '3000', assign: (ruta) => navegacion.push(ruta) },
    console: { info() {} },
    ...(sinMovimiento === null ? {} : { matchMedia: (consulta) => ({ matches: sinMovimiento && consulta === '(prefers-reduced-motion: reduce)' }) }),
    setTimeout: (fn, ms) => {
      const id = ++relojes.ultimo;
      pendientes.push({ id, fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      const i = pendientes.findIndex((p) => p.id === id);
      if (i >= 0) pendientes.splice(i, 1);
    },
    setInterval: (fn, ms) => (relojes.intervalos.push({ fn, ms }), 1),
    clearInterval: (id) => relojes.detenidos.push(id),
    fetch: async (ruta, opciones = {}) => {
      servidor.pedidos.push(`${opciones.method ?? 'GET'} ${ruta}`);
      if (String(ruta).startsWith('/sesion')) {
        if (servidor.sesion instanceof Error) throw servidor.sesion;
        return { ok: servidor.sesion.ok, status: servidor.sesion.status, json: async () => servidor.sesion.cuerpo };
      }
      if (ruta === '/simular') {
        if (servidor.simular instanceof Error) throw servidor.simular;
        return { ok: servidor.simular < 300, status: servidor.simular, json: async () => ({}) };
      }
      if (servidor.estado === null) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => structuredClone(servidor.estado) };
    },
    ...(conWidget
      ? {
          Enrolamiento: () => ({
            portabilidad: () => ({
              on: (evento, oyente) => { oyentes[evento] = oyente; },
              mount() {},
              unmount() {},
              update() {},
            }),
          }),
        }
      : {}),
  };
  vm.createContext(contexto);
  vm.runInContext(JS, contexto);
  // empezar() espera la sesión antes de registrar los oyentes.
  await esperar();
  if (conWidget && servidor.sesion.ok) assert.ok(oyentes.progress, 'registra el oyente de progress');
  const $ = (selector) => elementos.get(selector);
  // El esperando que arma la página viene oculto.
  if ($('#esperando')) $('#esperando').hidden = true;
  return { $, contexto, servidor, relojes, navegacion, emitir: (evento, datos) => oyentes[evento](datos) };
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

// El recorrido en navegador solo_teclado (e2e/) lo encontró: al ocultarse el widget, el foco quedaba en la nada.
test('completed con el foco en el widget lo pasa al título de la espera; sin el foco ahí, no lo mueve', async () => {
  for (const enElWidget of [true, false]) {
    const { $, contexto, emitir } = await recorrido();
    const iframe = { etiqueta: 'iframe' };
    contexto.document.activeElement = enElWidget ? iframe : contexto.document.body;
    $('#widget').contains = (otro) => otro === iframe;
    let enfocado = 0;
    const titulo = contexto.document.querySelector('#esperando h2');
    titulo.focus = () => (enfocado += 1);
    emitir('completed', { tipo: 'completed' });
    assert.equal(enfocado, enElWidget ? 1 : 0, enElWidget ? 'con el foco en el widget, pasa al título' : 'con el foco en otra parte, no se toca');
    if (enElWidget) assert.equal(titulo.tabIndex, -1, 'el título recibe el foco sin entrar al orden del Tab');
  }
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

// --- La presentación del recorrido -----------------------------------------------------------------

test('el esqueleto se ve hasta que el widget avisa ready', async () => {
  const { $, emitir } = await recorrido();
  assert.equal($('#cargando').hidden, false);
  assert.equal($('#widget').hidden, false);
  emitir('ready', { tipo: 'ready' });
  assert.equal($('#cargando').hidden, true);
});

test('una sesión que falla: se oculta el recuadro, se dice el motivo y «Reintentar» vuelve a pedirla', async () => {
  const { $, servidor } = await recorrido({
    servidor: { sesion: { ok: false, status: 503, cuerpo: { mensaje: 'La API no responde.' } } },
  });
  assert.equal($('#recorrido-error').hidden, false);
  assert.equal($('#recorrido-error-texto').textContent, 'No se pudo crear la sesión. La API no responde.');
  assert.equal($('#widget').hidden, true);
  assert.equal($('#cargando').hidden, true);

  servidor.sesion = { ok: true, status: 201, cuerpo: { client_secret: 'otra' } };
  $('#reintentar').escuchas.click();
  // Al reintentar, vuelve el esqueleto y se va el error, antes de que llegue la sesión.
  assert.equal($('#recorrido-error').hidden, true);
  assert.equal($('#widget').hidden, false);
  assert.equal($('#cargando').hidden, false);
  await esperar();
  assert.deepEqual(servidor.pedidos.filter((p) => p.includes('/sesion')), ['POST /sesion', 'POST /sesion']);
});

test('sin el script del widget, el error lo dice en vez de quedar en el esqueleto', async () => {
  const { $ } = await recorrido({ conWidget: false });
  assert.equal($('#cargando').hidden, true);
  assert.equal($('#widget').hidden, true);
  assert.match($('#recorrido-error-texto').textContent, /^No cargó el script del widget \(enrolamiento\.js\)/);
});

// Un estado de /estado en modo prueba, con la simulación.
const enPrueba = (simulacion = {}, cambios = {}) => ({
  fase: 'esperando',
  detalle: null,
  simulacion: { corriendo: false, lineas: [], termino: false, codigo: null, ...simulacion },
  ...cambios,
});

// Llega a «Esperando el aviso» con ese estado y devuelve el panel armado.
async function esperando(opciones = {}) {
  const r = await recorrido(opciones);
  r.emitir('completed', { tipo: 'completed' });
  await esperar();
  const raiz = r.$('#esperando-acciones').hijos[0];
  const boton = raiz && buscar(raiz, (e) => e.etiqueta === 'button');
  const salida = raiz && buscar(raiz, (e) => e.etiqueta === 'pre');
  const lineas = () => conClase(raiz, 'recorrido-cli').hijos[1].hijos[0].hijos.map((l) => l.textContent);
  return { ...r, raiz, boton, salida, lineas };
}

test('en modo prueba, «Esperando el aviso» arma el botón y el comando a mano, y la salida oculta', async () => {
  const { $, raiz, boton } = await esperando({ servidor: { estado: enPrueba() } });
  assert.equal($('#esperando').hidden, false);
  assert.equal($('#esperando h2').textContent, 'Esperando el aviso');
  assert.equal($('#esperando-punto').dataset.fase, 'esperando');
  assert.equal(boton.textContent, 'Simular el aviso');
  assert.equal(boton.type, 'button');
  assert.equal(conClase(raiz, 'recorrido-a-mano').textContent, 'npm run mini-erp:aviso');
  assert.equal(conClase(raiz, 'recorrido-cli').hidden, true);
  const salida = buscar(raiz, (e) => e.etiqueta === 'pre');
  assert.equal(salida.tabIndex, 0, 'la salida se desplaza con el teclado');
  assert.equal(salida.atributos.get('aria-label'), 'Salida del CLI');
});

test('en modo real no hay nada que pulsar: el panel queda vacío', async () => {
  const { $ } = await esperando({ servidor: { estado: { fase: 'esperando', detalle: null } } });
  assert.equal($('#esperando-acciones').hijos.length, 0);
  assert.equal($('#esperando h2').textContent, 'Esperando el aviso');
});

test('las líneas del CLI entran de a una, y las que ya estaban no se repiten', async () => {
  const LINEAS = ['$ enrolamiento webhooks enviar', 'Aviso enviado: respondió 200.', 'Esperando que su receptor descargue el respaldo.'];
  const r = await esperando({ servidor: { estado: enPrueba({ corriendo: true, lineas: LINEAS }) } });
  assert.equal(conClase(r.raiz, 'recorrido-cli').hidden, false);
  assert.deepEqual(r.lineas(), [LINEAS[0]], 'la primera entra enseguida');
  assert.ok(r.relojes.pendientes.every((p) => p.ms === 90));
  r.relojes.correr();
  assert.deepEqual(r.lineas(), LINEAS);
  for (const linea of conClase(r.raiz, 'recorrido-cli').hijos[1].hijos[0].hijos) assert.equal(linea.className, 'recorrido-linea');

  // La consulta siguiente trae dos más: se agregan solo esas.
  r.servidor.estado = enPrueba({ corriendo: true, lineas: [...LINEAS, 'Su receptor descargó el respaldo.', 'Listo.'] });
  r.relojes.intervalos[0].fn();
  await esperar();
  r.relojes.correr();
  assert.deepEqual(r.lineas(), [...LINEAS, 'Su receptor descargó el respaldo.', 'Listo.']);
});

test('con movimiento reducido, o sin matchMedia, las líneas entran como se pueda', async () => {
  const LINEAS = ['uno', 'dos', 'tres'];
  const quieto = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: LINEAS }) } });
  assert.deepEqual(quieto.lineas(), LINEAS, 'todas juntas');
  assert.equal(quieto.relojes.pendientes.length, 0);

  const viejo = await esperando({ sinMovimiento: null, servidor: { estado: enPrueba({ lineas: LINEAS }) } });
  viejo.relojes.correr();
  assert.deepEqual(viejo.lineas(), LINEAS);
});

test('si lo mostrado no es el comienzo de lo que llega, la salida se rehace de una', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: ['a', 'b', 'c'] }) } });
  // El servidor recortó las primeras: no se agrega encima, se reemplaza.
  r.servidor.estado = enPrueba({ lineas: ['b', 'c', 'd'] });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.deepEqual(r.lineas(), ['b', 'c', 'd']);
});

test('muchas líneas juntas no hacen esperar: pasado el tope entran de una', async () => {
  const LINEAS = Array.from({ length: 40 }, (_, i) => `línea ${i}`);
  const r = await esperando({ servidor: { estado: enPrueba({ lineas: [] }) } });
  r.servidor.estado = enPrueba({ lineas: LINEAS });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.deepEqual(r.lineas(), LINEAS);
  assert.equal(r.relojes.pendientes.length, 0);
});

test('la salida sigue el final, salvo que quien lee haya subido', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: Array.from({ length: 10 }, String) }) } });
  assert.equal(r.salida.scrollTop, r.salida.scrollHeight, 'al final');

  r.salida.scrollTop = 0;
  r.servidor.estado = enPrueba({ lineas: Array.from({ length: 12 }, String) });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.equal(r.salida.scrollTop, 0, 'no se le mueve la salida a quien subió');
});

test('lo que escribe el CLI se pinta como texto, tal cual', async () => {
  const HOSTIL = '<img src=x onerror="hostil()"> & </code>';
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: [HOSTIL] }) } });
  assert.deepEqual(r.lineas(), [HOSTIL]);
});

test('el comando terminó bien: la marca verde en la cabecera y en el mensaje', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: ['Listo.'], termino: true, codigo: 0 }) } });
  const estadoCli = conClase(r.raiz, 'recorrido-cli-estado');
  assert.equal(estadoCli.textContent, 'terminó · código 0');
  assert.equal(estadoCli.dataset.estado, 'bien');
  const mensaje = conClase(r.raiz, 'simular-mensaje');
  assert.equal(mensaje.textContent, 'El comando terminó bien: el receptor aceptó el aviso y descargó el respaldo.');
  assert.equal(mensaje.dataset.estado, 'bien');
  assert.equal(mensaje.atributos.get('role'), 'status');
  assert.equal(r.boton.textContent, 'Simular el aviso');
});

test('el comando falló o no terminó: el motivo y «Reintentar» en el mismo botón', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: ['Error.'], termino: true, codigo: 2 }) } });
  assert.equal(conClase(r.raiz, 'recorrido-cli-estado').textContent, 'terminó · código 2');
  assert.equal(conClase(r.raiz, 'recorrido-cli-estado').dataset.estado, 'mal');
  assert.equal(conClase(r.raiz, 'simular-mensaje').textContent, 'El comando terminó con el código 2. Revise la salida y vuelva a intentarlo.');
  assert.equal(r.boton.textContent, 'Reintentar');
  assert.equal(r.boton.disabled, false);

  r.servidor.estado = enPrueba({ lineas: ['Error.'], termino: true, codigo: null });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.equal(conClase(r.raiz, 'recorrido-cli-estado').textContent, 'no terminó');
  assert.equal(conClase(r.raiz, 'simular-mensaje').textContent, 'El comando no terminó. Revise la salida y vuelva a intentarlo.');
});

test('mientras corre, el botón se apaga y la cabecera lo dice', async () => {
  const r = await esperando({ servidor: { estado: enPrueba({ corriendo: true }) } });
  assert.equal(r.boton.disabled, true);
  assert.equal(conClase(r.raiz, 'recorrido-cli').hidden, false, 'la caja aparece aunque aún no haya líneas');
  assert.equal(conClase(r.raiz, 'recorrido-cli-estado').textContent, 'corriendo…');
  assert.equal(conClase(r.raiz, 'simular-mensaje').textContent, 'Corriendo el comando…');
});

test('«Simular el aviso» pide /simular, vacía la salida anterior y consulta el estado', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba({ lineas: ['vieja'], termino: true, codigo: 1 }) } });
  r.servidor.estado = enPrueba({ corriendo: true, lineas: [] });
  await r.boton.escuchas.click();
  await esperar();
  assert.ok(r.servidor.pedidos.includes('POST /simular'));
  assert.deepEqual(r.lineas(), []);
  assert.equal(r.boton.disabled, true);
});

test('si /simular falla, el motivo y «Reintentar», con el botón encendido', async () => {
  for (const [simular, motivo] of [
    [500, 'El servidor respondió 500 al simular el aviso.'],
    [new TypeError('sin red'), 'No se pudo hablar con el servidor del ERP. ¿Sigue corriendo?'],
  ]) {
    const r = await esperando({ servidor: { estado: enPrueba(), simular } });
    await r.boton.escuchas.click();
    const mensaje = conClase(r.raiz, 'simular-mensaje');
    assert.equal(mensaje.textContent, motivo);
    assert.equal(mensaje.dataset.estado, 'mal');
    assert.equal(r.boton.textContent, 'Reintentar');
    assert.equal(r.boton.disabled, false);
  }
});

test('409 al simular: ya corría uno, y la consulta muestra su salida igual', async () => {
  const r = await esperando({ sinMovimiento: true, servidor: { estado: enPrueba(), simular: 409 } });
  r.servidor.estado = enPrueba({ corriendo: true, lineas: ['corriendo de antes'] });
  await r.boton.escuchas.click();
  await esperar();
  assert.deepEqual(r.lineas(), ['corriendo de antes']);
  assert.equal(conClase(r.raiz, 'simular-mensaje').dataset.estado, 'corriendo');
});

test('cada fase cambia el título, el punto y el detalle anunciable', async () => {
  const r = await esperando({ servidor: { estado: enPrueba({}, { fase: 'importando', detalle: 'Importando 3 de 9 partes.' }) } });
  assert.equal(r.$('#esperando h2').textContent, 'Importando el respaldo…');
  assert.equal(r.$('#esperando-punto').dataset.fase, 'importando');
  assert.equal(r.$('#esperando-detalle').textContent, 'Importando 3 de 9 partes.');
  assert.equal(r.$('#esperando-detalle').classList.contains('recorrido-detalle-error'), false);

  r.servidor.estado = enPrueba({}, { fase: 'error', detalle: 'El respaldo venció.' });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.equal(r.$('#esperando h2').textContent, 'No se importó el respaldo');
  assert.equal(r.$('#esperando-punto').dataset.fase, 'error');
  assert.equal(r.$('#esperando-detalle').textContent, 'El respaldo venció.');
  assert.equal(r.$('#esperando-detalle').classList.contains('recorrido-detalle-error'), true);

  // Una fase que la página no conoce se pinta como esperando, sin romper.
  r.servidor.estado = enPrueba({}, { fase: 'otra', detalle: null });
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.equal(r.$('#esperando h2').textContent, 'Esperando el aviso');
  assert.equal(r.$('#esperando-punto').dataset.fase, 'esperando');
  assert.equal(r.$('#esperando-detalle').textContent, '');
});

test('si /estado no responde, el detalle lo dice y la consulta sigue', async () => {
  const r = await esperando();
  assert.equal(r.$('#esperando-detalle').textContent, 'No se pudo consultar el estado del ERP. ¿Sigue corriendo el servidor?');
  assert.equal(r.$('#esperando-detalle').classList.contains('recorrido-detalle-error'), true);
  assert.equal(r.relojes.intervalos[0].ms, 2000);
  assert.deepEqual(r.relojes.detenidos, []);
});

test('al llegar: la marca verde, el enlace y, un momento después, el inicio con el cartel de llegada', async () => {
  const r = await esperando({ servidor: { estado: enPrueba() } });
  r.servidor.estado = { fase: 'listo', detalle: 'Respaldo importado: 20 ventas y 12 compras.', simulacion: enPrueba().simulacion };
  r.relojes.intervalos[0].fn();
  await esperar();
  assert.deepEqual(r.relojes.detenidos, [1], 'deja de consultar');
  assert.equal(r.$('#esperando h2').textContent, 'Llegó el respaldo: la empresa ya está en Andes ERP');
  assert.equal(r.$('#esperando-punto').dataset.fase, 'listo');
  assert.equal(r.$('#esperando-detalle').textContent, 'Respaldo importado: 20 ventas y 12 compras.');
  const ver = r.$('#esperando-acciones').hijos.at(-1);
  assert.equal(ver.etiqueta, 'a');
  // El enlace y la ida sola van al mismo lugar: el inicio con ?llego=1, que muestra el cartel.
  assert.equal(ver.href, '/?llego=1');
  assert.equal(ver.textContent, 'Ver la empresa en Andes ERP');
  assert.deepEqual(r.navegacion, [], 'todavía no se va: primero se ve la marca');
  const ida = r.relojes.pendientes.find((p) => p.ms === 1200);
  assert.ok(ida);
  ida.fn();
  assert.deepEqual(r.navegacion, ['/?llego=1']);
});

test('si ya estaba listo en la primera consulta, va al inicio con el cartel sin armar el panel', async () => {
  const r = await esperando({ servidor: { estado: { fase: 'listo', detalle: null } } });
  assert.equal(r.$('#esperando-acciones').hijos.length, 1, 'solo el enlace');
  assert.equal(r.$('#esperando-acciones').hijos[0].href, '/?llego=1');
  r.relojes.correr();
  assert.deepEqual(r.navegacion, ['/?llego=1']);
});

test('journey.js no dibuja los pasos del widget ni un porcentaje', () => {
  // El widget es de Enrolamiento: sus pasos y su avance los dice él, adentro de su recuadro.
  assert.doesNotMatch(JS, /step_change|requires_action/);
  assert.doesNotMatch(JS, /%['`]/);
});

// --- La página, del servidor ------------------------------------------------------------------------

test('la página del recorrido: esqueleto, «Qué falta» y el lugar de la tarjeta alojada', async () => {
  for (const modo of ['prueba', 'real']) {
    const sitio = await levantarSitio({ modo });
    try {
      const html = await (await fetch(`${sitio.url}/recorrido`)).text();
      assert.equal(enLinea(html), null);
      assert.equal(cuantas(html, 'h1'), 1);

      const cargando = /<div id="cargando"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
      const huesos = etiquetas(cargando, 'span');
      assert.equal(huesos.length, 4);
      for (const hueso of huesos) assert.equal(hueso['aria-hidden'], 'true');
      // El texto queda para los lectores de pantalla, en una región que se anuncia.
      assert.match(cargando, /<p class="solo-lectores" role="status">Preparando la sesión…<\/p>/);

      const espera = /<section id="esperando"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
      assert.deepEqual(etiquetas(espera, 'dt').length, 2);
      assert.ok(textoDe(espera, 'dl').includes('Qué falta'));
      assert.ok(
        textoDe(espera, 'dl').includes(modo === 'prueba' ? 'En modo prueba el aviso lo manda la línea de comandos del SDK' : 'En la consola donde corre el Mini ERP'),
        modo,
      );
      assert.match(espera, /<p id="esperando-detalle" class="recorrido-detalle" role="status"><\/p>/);

      // La tarjeta del modo alojado: un contenedor vacío, después del widget y de la espera.
      assert.match(html, /<div class="recorrido-alojada" data-tarjeta-alojada><\/div>/);
      assert.ok(html.indexOf('data-tarjeta-alojada') > html.indexOf('id="esperando"'));

      // El ERP no dibuja los pasos del widget ni repite su avance en porcentaje.
      assert.equal(cuantas(html, 'ol'), 0);
      assert.doesNotMatch(textoDe(html, 'main'), /\d\s?%/);
    } finally {
      await sitio.cerrar();
    }
  }
});

test('en modo real sin RUT, el motivo con su título y sin widget', async () => {
  const sitio = await levantarSitio({ modo: 'real', rut: null });
  try {
    const html = await (await fetch(`${sitio.url}/recorrido`)).text();
    assert.equal(enLinea(html), null);
    assert.match(html, /<div class="aviso aviso-error recorrido-aviso" role="alert">/);
    assert.ok(html.includes('<strong>Falta el RUT de la empresa</strong>'));
    assert.ok(!html.includes('id="portabilidad"'));
    assert.ok(!html.includes('data-tarjeta-alojada'));
    // El único script es ui.js, que el marco pone en toda página: ni el widget ni journey.js.
    assert.equal(etiquetas(html, 'script').filter((s) => s.src !== '/public/ui.js').length, 0);
    assert.deepEqual(etiquetas(html, 'script'), [{ src: '/public/ui.js', defer: '' }]);
  } finally {
    await sitio.cerrar();
  }
});

test('la página no encontrada: un buscador por GET a /buscar, con su etiqueta, y dos salidas', async () => {
  const sitio = await levantarSitio();
  try {
    const respuesta = await fetch(`${sitio.url}/no-existe`);
    const html = await respuesta.text();
    assert.equal(respuesta.status, 404);
    assert.equal(enLinea(html), null);
    assert.equal(textoDe(html, 'h1'), 'Esta página no existe');

    const formulario = etiquetas(html, 'form').find((f) => f.class === 'no-encontrada-buscar');
    assert.deepEqual({ action: formulario.action, method: formulario.method, role: formulario.role }, { action: '/buscar', method: 'get', role: 'search' });
    const campo = etiquetas(html, 'input').find((i) => i.name === 'q' && i.id !== 'q');
    assert.equal(campo.type, 'search');
    // Su etiqueta apunta a él, y su id no choca con el buscador del encabezado.
    assert.ok(etiquetas(html, 'label').some((l) => l.for === campo.id));
    assert.equal(etiquetas(html, 'input').filter((i) => i.id === campo.id).length, 1);

    const enlaces = etiquetas(html, 'a').map((a) => a.href);
    assert.ok(enlaces.includes('/'));
    assert.ok(enlaces.includes('/ventas'));
  } finally {
    await sitio.cerrar();
  }
});
