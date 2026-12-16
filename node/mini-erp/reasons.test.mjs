// El motivo de una falla en palabras (views/reasons.mjs) y la pantalla que lo muestra, en real y en prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { enLinea, etiquetas } from './testing/site.mjs';
import { paginaInicio } from './views/home.mjs';
import { paginaRecorrido } from './views/journey.mjs';
import { mensajeEnClaro, motivoEnClaro } from './views/reasons.mjs';
import { paginaConfiguracion } from './views/settings.mjs';

const REAL = { modo: 'real', rut: '11111111-1', widget: 'https://widget.test', marca: { nombre: 'Andes ERP', color: '#1D4ED8' } };
const falla = (codigo) => ({ fase: 'error', detalle: `El respaldo falló: ${codigo}.` });
const enlaces = (html) => etiquetas(/<main[\s\S]*<\/main>/.exec(html)[0], 'a').map((a) => a.href);

test('cada código conocido dice qué pasó y qué hacer, sin mostrar el código en la frase', () => {
  for (const codigo of ['SIN_ACCESO_MIPYME', 'CERT_EXPIRADO', 'CERT_REVOCADO', 'CERT_NO_CONFIGURADO', 'DEMASIADOS_DOCUMENTOS']) {
    const motivo = motivoEnClaro(falla(codigo).detalle);
    assert.equal(motivo.tecnico, codigo);
    assert.doesNotMatch(motivo.texto + motivo.hacer.join(' '), /_/, codigo);
    assert.match(motivo.hacer.at(-1), /no detiene tu certificación/, codigo);
  }
});

test('un código desconocido es una falla de la copia, y un detalle sin código se muestra tal cual', () => {
  for (const codigo of ['HTTP', 'UNO_NUEVO', 'CONSTRUCTOR']) {
    const motivo = motivoEnClaro(falla(codigo).detalle);
    assert.equal(motivo.texto, 'No pudimos completar la copia de tus datos desde el SII.');
    assert.equal(motivo.tecnico, codigo);
    // No se promete nada de la certificación: con algunas de estas fallas sí espera.
    assert.doesNotMatch(motivo.hacer.join(' '), /certificación/);
  }
  const raro = motivoEnClaro('Falta ENROLAMIENTO_USUARIO en el .env.');
  assert.deepEqual([raro.texto, raro.tecnico], ['Falta ENROLAMIENTO_USUARIO en el .env.', null]);
  for (const nada of [null, undefined, '']) assert.equal(motivoEnClaro(nada).texto, 'No sabemos el motivo.');
});

test('los detalles que anota notices.mjs se traducen, y el original queda para soporte', async () => {
  const fuente = await readFile(new URL('./notices.mjs', import.meta.url), 'utf8');
  for (const detalle of [
    'La certificación terminó sin respaldo: la cuenta no tiene el respaldo contratado o la empresa no es MiPyme.',
    'El respaldo venció: pasó su disponible_hasta y ya no se entrega.',
    'Falló la importación del respaldo. Mire la consola del servidor.',
    'Se cortó la importación del respaldo al reiniciar el Mini ERP: vuelva a enviar el aviso.',
  ]) {
    assert.ok(fuente.includes(detalle), `notices.mjs ya no dice «${detalle}»: cambie también reasons.mjs`);
    const motivo = motivoEnClaro(detalle);
    assert.equal(motivo.tecnico, detalle);
    assert.doesNotMatch(motivo.texto, /respaldo|importación|consola|aviso/i);
  }
});

test('el mensaje de la espera no habla de avisos ni de variables', () => {
  assert.equal(mensajeEnClaro({ fase: 'esperando', detalle: null }), null);
  assert.doesNotMatch(mensajeEnClaro({ fase: 'esperando', detalle: 'El respaldo sigue armándose: … define ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO.' }), /ENROLAMIENTO|respaldo/);
  assert.equal(mensajeEnClaro({ fase: 'listo', detalle: 'Respaldo importado: 20 ventas y 12 compras.' }), 'Llegaron 20 ventas y 12 compras.');
  assert.equal(mensajeEnClaro({ fase: 'error', detalle: null }), 'No sabemos el motivo.');
});

test('Facturación electrónica: sin datos, la activación; con datos, en qué quedó, y el widget solo si se pide', () => {
  const sinDatos = paginaRecorrido(REAL);
  assert.match(sinDatos, /<h1>Activa tu facturación electrónica<\/h1>/);
  assert.match(sinDatos, /id="portabilidad"/);
  const conDatos = paginaRecorrido(REAL, { hayDatos: true });
  assert.match(conDatos, /Tus datos ya están en Andes ERP/);
  assert.doesNotMatch(conDatos, /id="portabilidad"|journey\.js|enrolamiento\.js/);
  assert.deepEqual(enlaces(conDatos), ['/', '/recorrido?abrir=1']);
  assert.match(paginaRecorrido(REAL, { hayDatos: true, abrir: true }), /id="portabilidad"/);
});

test('las pantallas de la activación le hablan a la empresa, no a quien integra', () => {
  for (const html of [paginaRecorrido(REAL), paginaRecorrido(REAL, { hayDatos: true }), paginaRecorrido(REAL, { hayDatos: true, abrir: true }), paginaInicio(REAL), paginaInicio(REAL, { estado: { fase: 'importando' } }), paginaInicio(REAL, { estado: falla('SIN_ACCESO_MIPYME') })]) {
    const visible = /<body[\s\S]*<\/body>/.exec(html)[0].replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(visible, /traer empresa|la empresa|webhook|aviso|certificacion\.finalizada|cupos|sesión|consola|integra/i);
  }
});

test('en real, la falla no ofrece reintentar ni empezar de nuevo: eso lleva al widget y no repite la copia', () => {
  const html = paginaInicio({ ...REAL, cambiarDeEmpresa: '/empresas' }, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.equal(enLinea(html), null);
  assert.match(html, /no tiene acceso a tu empresa en el facturador gratuito del SII/);
  assert.match(html, /Detalle para soporte: <span class="mono">SIN_ACCESO_MIPYME<\/span>/);
  assert.deepEqual(enlaces(html), ['/empresas']);
  assert.doesNotMatch(html, /action="\/reiniciar"|id="portabilidad"/);
  // Con una sola empresa, en una máquina, no hay otra adonde ir.
  assert.deepEqual(enlaces(paginaInicio(REAL, { estado: falla('HTTP') })), []);
  // Configuración dice lo mismo, sin «Reintentar».
  const configuracion = paginaConfiguracion(REAL, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.match(configuracion, /No pudimos traer tus datos:<\/strong> Tu certificado digital no tiene acceso/);
  assert.doesNotMatch(configuracion, />Reintentar</);
});

test('en prueba, la falla se puede repetir', () => {
  const html = paginaInicio({ ...REAL, modo: 'prueba' }, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.deepEqual(enlaces(html), ['/recorrido']);
  assert.match(html, /action="\/reiniciar"/);
  assert.match(paginaConfiguracion({ ...REAL, modo: 'prueba' }, { estado: falla('HTTP') }), />Reintentar</);
});
