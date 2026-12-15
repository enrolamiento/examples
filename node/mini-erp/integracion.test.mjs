// La integración, intacta: /estado, /simular, /sesion, los webhooks y /reiniciar responden hoy exactamente
// lo que respondían antes del rediseño de las pantallas (la «fase 0» de integracion-fase-0.json). Status,
// las cabeceras del contrato (CABECERAS de testing/integracion.mjs), el cuerpo y lo que el ERP le pide a la API, pedido por
// pedido. Lo único que se normaliza es lo que cambia en cada corrida: los puertos y, en el mensaje de una
// firma vencida, los segundos que la separan del reloj. De una página HTML (un 404) se compara su status y
// sus cabeceras, no su contenido: ese es de las pantallas, que cambian a propósito.
//
// Si esta prueba falla, no regenere integracion-fase-0.json para que pase. Lo guardado es lo que ya usan
// los sistemas que copiaron el ejemplo: el widget lee /sesion y /estado, la API firma los avisos y espera
// esos status, y un cambio ahí es un cambio de contrato con ellos. Lea la diferencia: o es una regresión, y se
// arregla el código, o es un cambio que se decidió a propósito (con su nota en el README y su prueba propia),
// y recién entonces se regenera, revisando en el diff del JSON que cambió eso y nada más. Cómo regenerarlo
// está al principio de testing/integracion.mjs: siempre desde la versión de antes del rediseño o desde la
// que se apruebe como nueva referencia, nunca desde el código que se está probando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GUARDADAS, normalizar, registrarIntegracion } from './testing/integracion.mjs';

const guardadas = JSON.parse(await readFile(GUARDADAS, 'utf8'));
const hoy = await registrarIntegracion(new URL('./', import.meta.url));

test('se hicieron los mismos pedidos, en el mismo orden, que antes del rediseño', () => {
  assert.deepEqual(
    hoy.map((r) => r.caso),
    guardadas.map((r) => r.caso),
  );
});

for (const [i, guardada] of guardadas.entries()) {
  test(`igual que antes del rediseño: ${guardada.caso}`, () => {
    assert.deepEqual(hoy[i], guardada);
  });
}

// Lo que se guardó cubre cada ruta y cada caso que importa a quien integra, y no se puede vaciar sin que se note.
test('lo guardado cubre cada ruta de la integración y cada caso que importa', () => {
  const casos = new Set(guardadas.map((r) => r.caso));
  for (const caso of [
    'estado: vacío',
    'estado: esperando',
    'estado: importando',
    'estado: error, sin la dirección del detalle',
    'estado: listo',
    'simular: empieza',
    'simular: modo real, no existe',
    'sesión: éxito',
    'sesión: sin credenciales',
    'sesión: credenciales rechazadas',
    'sesión: widget no habilitado',
    'sesión: desde otro sitio',
    'aviso: firma válida, evento de prueba',
    'aviso: firma de otro secreto',
    'aviso: sin firma',
    'aviso: cuerpo enorme',
    'reiniciar: por GET',
    'reiniciar: desde el propio ERP',
  ]) {
    assert.ok(casos.has(caso), `falta «${caso}»`);
  }
  const porCaso = Object.fromEntries(guardadas.map((r) => [r.caso, r]));
  assert.equal(porCaso['simular: modo real, no existe'].status, 404);
  assert.equal(porCaso['aviso: cuerpo enorme'].status, 413);
  assert.equal(porCaso['reiniciar: por GET'].cabeceras.allow, 'POST');
  assert.equal(porCaso['reiniciar: desde el propio ERP'].cabeceras.location, '/');
});

// La normalización toca solo lo que varía: si tapara de más, la comparación no vería un cambio real.
test('la normalización cambia solo los puertos y los segundos de una firma vencida', () => {
  const crudo = {
    url: 'http://127.0.0.1:41234/estado',
    otra: 'http://10.0.0.1:80',
    mensaje: 'difiere 30079559 s del reloj de este servidor; la tolerancia es de 300 s.',
    fecha: '2026-11-28T15:04:05-03:00',
  };
  assert.deepEqual(normalizar(crudo), {
    url: 'http://127.0.0.1:<puerto>/estado',
    otra: 'http://10.0.0.1:80',
    mensaje: 'difiere <segundos> s del reloj de este servidor; la tolerancia es de 300 s.',
    fecha: '2026-11-28T15:04:05-03:00',
  });
});

test('lo guardado no lleva secretos ni una cabecera Authorization', async () => {
  const texto = await readFile(GUARDADAS, 'utf8');
  assert.doesNotMatch(texto, /secreto-de-prueba|apikey-de-prueba|Basic [A-Za-z0-9+/=]{8,}/);
});
