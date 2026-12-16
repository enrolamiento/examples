// La activación de la facturación electrónica (el recorrido con el widget) y la página no encontrada.
//
// Estas pantallas las ve la empresa que contrató el ERP, no quien lo integra: le hablan de lo suyo, sin avisos
// firmados, sesiones ni cupos. El widget es de Enrolamiento: la página pone el recuadro donde se monta y,
// alrededor, solo lo que el widget no dice. No dibuja sus pasos ni repite su avance.

import { SIN_RUT } from '../config.mjs';
import { escapar, pagina } from './layout.mjs';

// Lo único que delata la demostración: qué alcance tiene lo que se confirme acá.
const ALCANCE = {
  prueba: 'Demostración: nada de lo que hagas aquí llega al SII.',
  real: 'Demostración con una empresa real: lo que confirmes aquí se hace ante el SII.',
};

// Un círculo con un signo de exclamación, para los avisos de error. Decorativo: el texto lo dice todo.
const ICONO_DE_ERROR =
  '<svg class="recorrido-icono" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v6M12 16.5v.5"></path></svg>';

// Facturación electrónica. Sin datos, la activación, igual que en el inicio. Con los datos ya adentro, en qué quedó
// y un botón para abrirla: montar el widget pide una sesión y puede ofrecer pasos ante el SII, así que no se abre
// sola. abrir: se pulsó ese botón (?abrir=1).
export function paginaRecorrido(config, { hayDatos = false, abrir = false, conteos = null } = {}) {
  if (!hayDatos) return paginaDeActivacion(config, '/recorrido');
  const nombreHtml = escapar(config.marca.nombre);
  if (abrir) {
    return pagina(config, {
      titulo: 'Revisar la activación',
      actual: '/recorrido',
      conteos,
      cuerpo: `        <header class="encabezado">
          <h1>Facturación electrónica</h1>
          <p class="entrada">Revisa en qué va tu activación. Tus datos siguen disponibles en ${nombreHtml} mientras tanto.</p>
          <p class="tenue inicio-nota">${ALCANCE[config.modo]}</p>
        </header>
${bloqueDelRecorrido(config)}`,
      scripts: scriptsDelRecorrido(config),
    });
  }
  return pagina(config, {
    titulo: 'Facturación electrónica',
    actual: '/recorrido',
    conteos,
    cuerpo: `        <header class="encabezado">
          <h1>Facturación electrónica</h1>
        </header>
        <section class="tarjeta activacion-lista" aria-labelledby="activacion-titulo">
          <span class="recorrido-punto" data-fase="listo" aria-hidden="true"></span>
          <div class="activacion-cuerpo">
            <h2 id="activacion-titulo">Tus datos ya están en ${nombreHtml}</h2>
            <p class="tenue">Trajimos tus clientes, productos y documentos desde el facturador gratuito del SII. Si te queda un paso
              pendiente de la activación, lo completas aquí.</p>
            <div class="panel-acciones">
              <a class="boton boton-primario" href="/">Ir al inicio</a>
              <a class="boton" href="/recorrido?abrir=1">Revisar la activación</a>
            </div>
          </div>
        </section>`,
  });
}

// La activación de una empresa sin datos: el widget y, al lado, qué va a pasar. La muestran el inicio y
// Facturación electrónica; `actual` es la entrada del menú que queda marcada.
export function paginaDeActivacion(config, actual) {
  const nombreHtml = escapar(config.marca.nombre);
  return pagina(config, {
    titulo: actual === '/' ? 'Inicio' : 'Facturación electrónica',
    actual,
    cuerpo: `        <header class="encabezado">
          <h1>Activa tu facturación electrónica</h1>
          <p class="entrada">Empieza a emitir desde ${nombreHtml}. Hacemos el trámite ante el SII por ti y traemos lo que ya tenías
            en su facturador gratuito.</p>
        </header>
        <div class="onboarding">
          <div class="onboarding-widget">
${bloqueDelRecorrido(config)}
          </div>
          <aside class="onboarding-guia" aria-labelledby="como-funciona">
            <h2 id="como-funciona">Cómo funciona</h2>
            <ol class="onboarding-pasos">
              <li>
                <h3>Completa tus datos</h3>
                <p class="tenue">Sube tu certificado digital y confirma los datos de tu empresa.</p>
              </li>
              <li>
                <h3>Te certificamos ante el SII</h3>
                <p class="tenue">Nosotros hacemos las pruebas que pide el SII. Si necesitamos algo, te lo decimos aquí.</p>
              </li>
              <li>
                <h3>Empieza con tu historia</h3>
                <p class="tenue">Tus datos llegan solos a ${nombreHtml}, sin digitar nada.</p>
              </li>
            </ol>
            <h2 id="lo-que-llega">Lo que traemos por ti</h2>
            <ul class="vacio-lista onboarding-llega" aria-labelledby="lo-que-llega">
              <li>Productos</li>
              <li>Clientes</li>
              <li>Proveedores</li>
              <li>Ventas con XML y PDF</li>
              <li>Compras con XML y PDF</li>
            </ul>
            <p class="tenue inicio-nota">${ALCANCE[config.modo]}</p>
          </aside>
        </div>`,
    scripts: scriptsDelRecorrido(config),
  });
}

// Los scripts del recorrido: el del widget y journey.js. Sin RUT no hay widget que montar.
export const scriptsDelRecorrido = (config) => (config.rut === null ? [] : [`${config.widget}/v1/enrolamiento.js`, '/public/journey.js']);

// El widget y, al terminar, el panel de la espera. El bloque #avance lo muestra journey.js con el evento
// `progress` del widget, mientras se copian los documentos. En modo real sin MINI_ERP_RUT (config.rut null), solo
// el motivo: sin empresa no hay widget que montar. Mientras cargan el script y la sesión, #cargando es un esqueleto
// con la forma del widget: lo que oye un lector de pantalla es su último párrafo.
//
// Lo que espera la página es un webhook, no el evento del navegador: eso lo explica el README, no esta pantalla.
// En modo prueba, journey.js agrega en #esperando-acciones cómo simularlo.
//
// Al final queda un contenedor vacío, [data-tarjeta-alojada]: el lugar de la tarjeta que la demo alojada
// pone bajo el widget durante la espera. Este ejemplo lo deja vacío.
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
          <h2 id="avance-titulo">Copiando tus documentos del SII</h2>
          <p id="avance-texto" role="status"></p>
          <progress id="avance-barra" aria-labelledby="avance-texto"></progress>
        </section>
        <section id="widget" class="tarjeta tarjeta-widget" aria-label="Activación de tu facturación electrónica">
          <div id="cargando" class="recorrido-esqueleto">
            <span class="recorrido-hueso recorrido-hueso-linea" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-titulo" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-cuerpo" aria-hidden="true"></span>
            <span class="recorrido-hueso recorrido-hueso-boton" aria-hidden="true"></span>
            <p class="solo-lectores" role="status">Abriendo la activación…</p>
          </div>
          <div id="portabilidad"></div>
        </section>
        <section id="esperando" class="tarjeta panel-esperando recorrido-espera" hidden>
          <span id="esperando-punto" class="recorrido-punto" data-fase="esperando" aria-hidden="true"></span>
          <div class="recorrido-espera-cuerpo">
            <h2>Estamos trayendo tus datos</h2>
            <p>Ya hiciste tu parte. Tus clientes, productos y documentos aparecen aquí cuando el SII los entrega: suele tardar uno
              o dos minutos. Si cierras esta página, llegan igual.</p>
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
