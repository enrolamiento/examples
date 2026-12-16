// El motivo de una falla en palabras (views/reasons.mjs) y la pantalla que lo muestra, en real y en prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enLinea, etiquetas } from './testing/site.mjs';
import { paginaInicio } from './views/home.mjs';
import { motivoEnClaro } from './views/reasons.mjs';
import { paginaConfiguracion } from './views/settings.mjs';

const REAL = { modo: 'real', rut: '11111111-1', widget: 'https://widget.test', marca: { nombre: 'Andes ERP', color: '#1D4ED8' } };
const falla = (codigo) => ({ fase: 'error', detalle: `El respaldo falló: ${codigo}.` });
const enlaces = (html) => etiquetas(/<main[\s\S]*<\/main>/.exec(html)[0], 'a').map((a) => a.href);

test('cada código conocido dice qué pasó y qué hacer, sin mostrar el código en la frase', () => {
  for (const codigo of ['SIN_ACCESO_MIPYME', 'CERT_EXPIRADO', 'CERT_REVOCADO', 'CERT_NO_CONFIGURADO', 'DEMASIADOS_DOCUMENTOS']) {
    const motivo = motivoEnClaro(falla(codigo).detalle);
    assert.equal(motivo.codigo, codigo);
    assert.doesNotMatch(motivo.texto + motivo.hacer.join(' '), /_/, codigo);
    assert.match(motivo.hacer.at(-1), /no detiene la certificación/, codigo);
  }
});

test('un código desconocido es una falla de la copia, y un detalle sin código se muestra tal cual', () => {
  for (const codigo of ['HTTP', 'UNO_NUEVO', 'CONSTRUCTOR']) {
    const motivo = motivoEnClaro(falla(codigo).detalle);
    assert.equal(motivo.texto, 'La copia de los datos desde el SII no se pudo completar.');
    assert.equal(motivo.codigo, codigo);
    // No se promete nada de la certificación: con algunas de estas fallas sí espera.
    assert.doesNotMatch(motivo.hacer.join(' '), /certificación/);
  }
  assert.deepEqual([motivoEnClaro('El respaldo venció.').texto, motivoEnClaro('El respaldo venció.').codigo], ['El respaldo venció.', null]);
  for (const nada of [null, undefined, '']) assert.equal(motivoEnClaro(nada).texto, 'El aviso no dijo el motivo.');
});

test('en real, la falla no ofrece reintentar ni empezar de nuevo: eso lleva al widget y no repite la copia', () => {
  const html = paginaInicio({ ...REAL, cambiarDeEmpresa: '/empresas' }, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.equal(enLinea(html), null);
  assert.match(html, /no tiene acceso a esta empresa en el facturador gratuito del SII/);
  assert.match(html, /Código para soporte: <span class="mono">SIN_ACCESO_MIPYME<\/span>/);
  assert.deepEqual(enlaces(html), ['/empresas']);
  assert.doesNotMatch(html, /action="\/reiniciar"|id="portabilidad"/);
  // Con una sola empresa, en una máquina, no hay otra adonde ir.
  assert.deepEqual(enlaces(paginaInicio(REAL, { estado: falla('HTTP') })), []);
  // Configuración dice lo mismo, sin «Reintentar».
  const configuracion = paginaConfiguracion(REAL, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.match(configuracion, /La última importación falló:<\/strong> El certificado digital no tiene acceso/);
  assert.doesNotMatch(configuracion, />Reintentar</);
});

test('en prueba, la falla se puede repetir', () => {
  const html = paginaInicio({ ...REAL, modo: 'prueba' }, { estado: falla('SIN_ACCESO_MIPYME') });
  assert.deepEqual(enlaces(html), ['/recorrido']);
  assert.match(html, /action="\/reiniciar"/);
  assert.match(paginaConfiguracion({ ...REAL, modo: 'prueba' }, { estado: falla('HTTP') }), />Reintentar</);
});
