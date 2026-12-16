// Traer empresa (el recorrido con el widget) y la página no encontrada.
//
// El widget es de Enrolamiento, no del ERP: la página pone el recuadro donde se monta y, alrededor, solo lo
// que el widget no dice. No dibuja sus pasos ni repite su avance; agrega lo que pasa del lado del ERP: la
// sesión que no se pudo pedir, la copia de los documentos en números y el aviso que se espera.

import { SIN_RUT } from '../config.mjs';
import { escapar, pagina } from './layout.mjs';

// Lo que dice el recorrido de la sesión, según el modo.
const SESION_DE = {
  prueba: 'Es una sesión de prueba: no consulta al SII, no crea nada y no descuenta cupos.',
  real: 'Es una sesión real: consulta al SII, crea la certificación de la empresa y descuenta cupos.',
};

// Dónde se ve si el aviso llegó, o por qué no, según el modo. En prueba lo manda el CLI del SDK y su salida
// sale en esta página; en real lo manda Enrolamiento, y lo que pasa al recibirlo se ve en la consola.
const DONDE_SEGUIRLO = {
  prueba: 'Aquí abajo. En modo prueba el aviso lo manda la línea de comandos del SDK, y lo que escribe se ve en esta página.',
  real: 'En la consola donde corre el Mini ERP. En modo real el aviso llega de Enrolamiento, por el túnel que apunta a este puerto.',
};

// Un círculo con un signo de exclamación, para los avisos de error. Decorativo: el texto lo dice todo.
const ICONO_DE_ERROR =
  '<svg class="recorrido-icono" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v6M12 16.5v.5"></path></svg>';

// El recorrido: el widget y, al terminar, el panel que espera el aviso firmado. El bloque #avance lo
// muestra journey.js con el evento `progress` del widget, mientras se copian los documentos. En modo real sin
// MINI_ERP_RUT (config.rut null), solo el motivo: sin empresa no hay widget que montar.
//
// Mientras cargan el script del widget y la sesión, #cargando es un esqueleto con la forma del widget: los
// bloques son decorativos y lo que oye un lector de pantalla es «Preparando la sesión…».
//
// Al final queda un contenedor vacío, [data-tarjeta-alojada]: el lugar de la tarjeta que la demo alojada
// pone bajo el widget durante la espera. Este ejemplo lo deja vacío.
export function paginaRecorrido(config) {
  const nombreHtml = escapar(config.marca.nombre);
  const encabezadoHtml = `        <header class="encabezado">
          <h1>Traer empresa</h1>
          <p class="entrada">La empresa autoriza a ${nombreHtml} y certifica su facturación electrónica. ${escapar(SESION_DE[config.modo])}</p>
        </header>`;
  return pagina(config, {
    titulo: 'Traer empresa',
    actual: '/recorrido',
    cuerpo: `${encabezadoHtml}
${bloqueDelRecorrido(config)}`,
    scripts: scriptsDelRecorrido(config),
  });
}

// Los scripts del recorrido: el del widget y journey.js. Sin RUT no hay widget que montar.
export const scriptsDelRecorrido = (config) => (config.rut === null ? [] : [`${config.widget}/v1/enrolamiento.js`, '/public/journey.js']);

// El recorrido sin su encabezado: el inicio de una empresa sin datos lo monta igual, con su propio título.
export function bloqueDelRecorrido(config) {
  const nombreHtml = escapar(config.marca.nombre);
  if (config.rut === null) {
    return `        <div class="aviso aviso-error recorrido-aviso" role="alert">
          ${ICONO_DE_ERROR}
          <div class="recorrido-aviso-texto">
            <strong>Falta el RUT de la empresa</strong>
            <p>${escapar(SIN_RUT)}</p>
          </div>
        </div>`;
  }
  return `        <div id="recorrido-error" class="aviso aviso-error recorrido-aviso" role="alert" hidden>
          ${ICONO_DE_ERROR}
          <p id="recorrido-error-texto" class="recorrido-aviso-texto"></p>
          <button id="reintentar" class="boton recorrido-reintentar" type="button">Reintentar</button>
        </div>
        <section id="avance" class="tarjeta panel-avance recorrido-avance" aria-labelledby="avance-titulo" hidden>
          <h2 id="avance-titulo">Respaldando la información de la empresa</h2>
          <p id="avance-texto" role="status"></p>
          <progress id="avance-barra" aria-labelledby="avance-texto"></progress>
        </section>
        <section id="widget" class="tarjeta tarjeta-widget" aria-label="Certificación de la empresa">
          <div id="cargando" class="recorrido-esqueleto">
            <span class="recorrido-hueso recorrido-hueso-linea" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-titulo" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-cuerpo" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-boton" aria-hidden="true"></span>
            <p class="solo-lectores" role="status">Preparando la sesión…</p>
          </div>
          <div id="portabilidad"></div>
        </section>
        <section id="esperando" class="tarjeta panel-esperando recorrido-espera" hidden>
          <span id="esperando-punto" class="recorrido-punto" data-fase="esperando" aria-hidden="true"></span>
          <div class="recorrido-espera-cuerpo">
            <h2>Esperando el aviso</h2>
            <p>La empresa terminó el recorrido. ${nombreHtml} importa sus datos cuando llega el aviso firmado
              <code>certificacion.finalizada</code> con el respaldo listo: lo que activa su sistema es el webhook, no esta pantalla.</p>
            <dl class="recorrido-falta">
              <div>
                <dt>Qué falta</dt>
                <dd>El aviso <code>certificacion.finalizada</code>, firmado, con el respaldo de la empresa listo para descargar.</dd>
              </div>
              <div>
                <dt>Dónde seguirlo</dt>
                <dd>${escapar(DONDE_SEGUIRLO[config.modo])}</dd>
              </div>
            </dl>
            <p>Suele llegar en uno o dos minutos.</p>
            <p id="esperando-detalle" class="recorrido-detalle" role="status"></p>
            <div id="esperando-acciones" class="panel-acciones"></div>
          </div>
        </section>
        <div class="recorrido-alojada" data-tarjeta-alojada></div>`;
}

// Lo que no existe: el motivo probable y un buscador, que manda a /buscar por GET y funciona sin JavaScript.
// El campo no es id="q" como el del encabezado: dos ids iguales en una página confunden las etiquetas.
export function paginaNoEncontrada(config) {
  return pagina(config, {
    titulo: 'No encontrada',
    actual: null,
    cuerpo: `        <section class="tarjeta no-encontrada">
          <p class="no-encontrada-codigo" aria-hidden="true">404</p>
          <h1>Esta página no existe</h1>
          <p class="entrada">Puede que el enlace esté mal escrito. Prueba buscándolo.</p>
          <form class="no-encontrada-buscar" role="search" aria-label="Buscar lo que no encontraste" action="/buscar" method="get">
            <label class="solo-lectores" for="buscar-no-encontrada">Buscar</label>
            <svg class="no-encontrada-lupa" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
            <input id="buscar-no-encontrada" name="q" type="search" placeholder="Busca un cliente, un proveedor, un RUT, un folio o un producto" autocomplete="off">
            <button class="boton boton-chico" type="submit">Buscar</button>
          </form>
          <div class="no-encontrada-acciones">
            <a class="boton boton-primario" href="/">Volver al inicio</a>
            <a class="boton" href="/ventas">Ver ventas</a>
          </div>
        </section>`,
  });
}
