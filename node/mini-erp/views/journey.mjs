// Traer empresa (el recorrido con el widget) y la página no encontrada.

import { SIN_RUT } from '../config.mjs';
import { escapar, pagina } from './layout.mjs';

// Lo que dice el recorrido de la sesión, según el modo.
const SESION_DE = {
  prueba: 'Es una sesión de prueba: no consulta al SII, no crea nada y no descuenta cupos.',
  real: 'Es una sesión real: consulta al SII, crea la certificación de la empresa y descuenta cupos.',
};

// El recorrido: el widget y, al terminar, el panel que espera el aviso firmado. El bloque #avance lo
// muestra journey.js con el evento `progress` del widget, mientras se copian los documentos. En modo real sin
// MINI_ERP_RUT (config.rut null), solo el motivo: sin empresa no hay widget que montar.
export function paginaRecorrido(config) {
  const nombre = escapar(config.marca.nombre);
  const encabezado = `        <header class="encabezado">
          <h1>Traer empresa</h1>
          <p class="entrada">La empresa autoriza a ${nombre} y certifica su facturación electrónica. ${escapar(SESION_DE[config.modo])}</p>
        </header>`;
  if (config.rut === null) {
    return pagina(config, {
      titulo: 'Traer empresa',
      actual: '/recorrido',
      cuerpo: `${encabezado}
        <div class="aviso aviso-error" role="alert">
          <p>${escapar(SIN_RUT)}</p>
        </div>`,
    });
  }
  return pagina(config, {
    titulo: 'Traer empresa',
    actual: '/recorrido',
    cuerpo: `${encabezado}
        <div id="recorrido-error" class="aviso aviso-error" role="alert" hidden>
          <p id="recorrido-error-texto"></p>
          <button id="reintentar" class="boton" type="button">Reintentar</button>
        </div>
        <section id="avance" class="tarjeta panel-avance" aria-labelledby="avance-titulo" hidden>
          <h2 id="avance-titulo">Respaldando la información de la empresa</h2>
          <p id="avance-texto" role="status"></p>
          <progress id="avance-barra" aria-labelledby="avance-texto"></progress>
        </section>
        <section id="widget" class="tarjeta tarjeta-widget" aria-label="Certificación de la empresa">
          <p id="cargando" class="cargando">Preparando la sesión…</p>
          <div id="portabilidad"></div>
        </section>
        <section id="esperando" class="tarjeta panel-esperando" aria-live="polite" hidden>
          <span class="pulso" aria-hidden="true"></span>
          <div>
            <h2>Esperando el aviso</h2>
            <p>La empresa terminó el recorrido. ${nombre} importa sus datos cuando llega el aviso firmado
              <code>certificacion.finalizada</code> con el respaldo listo: lo que activa su sistema es el webhook, no esta pantalla.</p>
            <p>Suele llegar en uno o dos minutos.</p>
            <div id="esperando-acciones" class="panel-acciones"></div>
          </div>
        </section>`,
    scripts: [`${config.widget}/v1/enrolamiento.js`, '/public/journey.js'],
  });
}

export function paginaNoEncontrada(config) {
  return pagina(config, {
    titulo: 'No encontrada',
    actual: null,
    cuerpo: `        <section class="vacio">
          <h1>Esta página no existe</h1>
          <a class="boton" href="/">Volver al inicio</a>
        </section>`,
  });
}
