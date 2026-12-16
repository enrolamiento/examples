// Configuración: lo que no es la operación de la empresa. Quién es la empresa, de dónde vinieron sus datos
// (la importación desde el facturador gratuito del SII: qué trajo, qué no entra en las cifras, qué no
// entregó el SII y cómo quedó el catálogo), traerla de nuevo y, por ser una demostración, el modo y
// «Borrar los datos». El tablero y las listas hablan de la empresa; esto queda acá, a un clic, para quien
// quiera saberlo.

import { cuantos, escapar, monto, numero, pagina } from './layout.mjs';
import { motivoEnClaro } from './reasons.mjs';

// Lo que dice cada modo: en prueba no se toca nada de verdad.
export const NOTA_DEL_MODO = {
  prueba: 'Modo prueba: la sesión no consulta al SII, no crea nada y no descuenta cupos.',
  real: 'Modo real: la empresa certifica ante el SII y la sesión descuenta cupos.',
};

// Cuántos hay de cada cosa, cada uno un enlace a su lista.
const CONTEOS = [
  { clave: 'productos', ruta: '/productos', rotulo: 'Productos y servicios' },
  { clave: 'clientes', ruta: '/clientes', rotulo: 'Clientes' },
  { clave: 'proveedores', ruta: '/proveedores', rotulo: 'Proveedores' },
  { clave: 'ventas', ruta: '/ventas', rotulo: 'Ventas' },
  { clave: 'compras', ruta: '/compras', rotulo: 'Compras' },
  { clave: 'guias', ruta: '/guias', rotulo: 'Guías de despacho' },
];

// «Empezar de nuevo»: un POST a /reiniciar que funciona sin JavaScript. Con ui.js, pide confirmación en un
// <dialog> con el nombre de la empresa. La ruta sigue exigiendo el Origin del propio ERP.
export function zonaDeReinicio(config, razon) {
  const marca = config.marca.nombre;
  const pregunta = razon
    ? `¿Borrar los datos de ${razon}? ${marca} queda como recién instalado.`
    : `¿Borrar lo que quedó del recorrido? ${marca} queda como recién instalado.`;
  return `        <section class="tarjeta zona-reinicio">
          <div>
            <h2>Empezar de nuevo</h2>
            <p>Borra los datos importados y deja ${escapar(marca)} como recién instalado, para repetir la demo.</p>
          </div>
          <form method="post" action="/reiniciar" data-confirmar="${escapar(pregunta)}">
            <button class="boton boton-peligro" type="submit">Borrar los datos</button>
          </form>
        </section>`;
}

// Los documentos que el SII no entregó (faltantes.json): las cifras no los incluyen, y se dice, con el
// detalle a un clic.
const SENTIDO = { emitidos: 'emitido', recibidos: 'recibido' };
function faltantes(lista) {
  if (!Array.isArray(lista) || lista.length === 0) return '';
  const itemsHtml = lista.map((f) => {
    const partes = [`Tipo ${f?.tipo_dte ?? '—'}, folio ${f?.folio ?? '—'}`];
    if (Object.hasOwn(SENTIDO, f?.sentido ?? '')) partes.push(SENTIDO[f.sentido]);
    return `<li>${escapar(partes.join(', '))}${f?.motivo ? `: ${escapar(f.motivo)}` : ''}</li>`;
  });
  const uno = lista.length === 1;
  return `          <section class="aviso inicio-faltantes" aria-labelledby="faltantes-titulo">
            <h3 id="faltantes-titulo">${uno ? 'Falta 1 documento' : `Faltan ${escapar(numero(lista.length))} documentos`} que el SII no entregó</h3>
            <p>Las cifras del inicio no ${uno ? 'lo incluyen' : 'los incluyen'}.</p>
            <details>
              <summary>Ver cuáles</summary>
              <ul>
                ${itemsHtml.join('\n                ')}
              </ul>
            </details>
          </section>
`;
}

// Lo que no entra en las cifras del inicio, en toda la historia: otras monedas y tipos que no suman. Las
// guías de despacho no: tienen su propio libro, que ya dice que no suman.
function fueraDeLasCifras(importacion) {
  const lineas = [
    ...importacion.otrasMonedas.map(
      (m) =>
        `${cuantos(m.documentos, 'documento', 'documentos')} en ${m.moneda} (${monto(m.monto, m.moneda)}): solo se suman pesos.`,
    ),
    ...importacion.fueraDeSuma.filter((t) => t.tipo !== 52).map(
      (t) => `${cuantos(t.documentos, 'documento', 'documentos')} de tipo ${t.nombre ?? `${t.tipo}, que no se conoce`}: no ${t.documentos === 1 ? 'es' : 'son'} venta ni compra.`,
    ),
  ];
  if (lineas.length === 0) return '';
  return `          <div class="config-bloque">
            <h3 id="fuera-titulo">No entran en las cifras del inicio</h3>
            <ul>
              ${lineas.map((l) => `<li>${escapar(l)}</li>`).join('\n              ')}
            </ul>
          </div>
`;
}

// El catálogo, si llegó normalizado: cuántos nombres quedaron en cuántos productos.
function catalogo(c) {
  if (!c?.normalizado) return '';
  return `          <div class="config-bloque">
            <h3>Catálogo</h3>
            <p>Los documentos nombraban los productos de ${escapar(numero(c.productos + c.alias))} formas distintas. Quedaron
              ${escapar(cuantos(c.productos, 'producto', 'productos'))}, y ${escapar(cuantos(c.reunidos, 'de ellos reúne', 'de ellos reúnen'))} más de un nombre:
              la ficha de cada uno los muestra en «También aparece como».</p>
          </div>
`;
}

// En qué va el aviso, si no está en reposo: un recorrido empezado, una importación o un error.
function estadoDelAviso(config, estado, hayDatos) {
  const fase = estado?.fase;
  if (fase === 'esperando') {
    return `          <div class="aviso" role="status">
            <p>${hayDatos ? 'Hay una actualización pendiente desde el SII. Cuando termine, estos datos se reemplazan por los nuevos.' : 'La empresa todavía no termina de traer sus datos desde el SII.'}</p>
            <a class="boton boton-chico" href="/recorrido">Seguirla</a>
          </div>
`;
  }
  if (fase === 'importando') {
    return `          <div class="aviso" role="status">
            <p>Llegó el aviso y se están importando los datos.${hayDatos ? ' Hasta que termine, se ven los anteriores.' : ''}</p>
            <a class="boton boton-chico" href="/recorrido">Ver el avance</a>
          </div>
`;
  }
  if (fase === 'error') {
    return `          <div class="aviso aviso-error" role="alert">
            <p><strong>La última importación falló:</strong> ${escapar(motivoEnClaro(estado.detalle).texto)}${hayDatos ? ' Se ven los datos anteriores.' : ''}</p>
${config.modo === 'real' ? '' : '            <a class="boton boton-chico" href="/recorrido">Reintentar</a>\n'}          </div>
`;
  }
  return '';
}

// La página. importacion: la de queries.importacion(), o null sin datos. estado: el del aviso.
export function paginaConfiguracion(config, { importacion = null, estado = null, conteos = null } = {}) {
  const hayDatos = importacion !== null;
  const empresa = importacion?.empresa ?? {};
  const razon = empresa.razon_social || null;
  const filasDeEmpresa = [
    ['Razón social', empresa.razon_social],
    ['RUT', empresa.rut],
    ['Giro', empresa.giro],
    ['Comuna', empresa.comuna],
  ].filter(([, v]) => typeof v === 'string' && v.trim() !== '');
  const empresaHtml = hayDatos
    ? `        <section class="tarjeta seccion" aria-labelledby="config-empresa">
          <h2 class="tarjeta-titulo" id="config-empresa">Empresa</h2>
          <dl class="datos">
            ${filasDeEmpresa.map(([k, v]) => `<div><dt>${escapar(k)}</dt><dd>${escapar(v)}</dd></div>`).join('\n            ')}
          </dl>
        </section>
`
    : '';
  const conteosHtml = hayDatos
    ? `          <ul class="cifras">
            ${CONTEOS.map(
              (c) => `<li>
              <a class="cifra" href="${escapar(c.ruta)}">
                <span class="cifra-numero">${escapar(numero(importacion.conteos[c.clave]))}</span>
                <span class="cifra-rotulo">${escapar(c.rotulo)}</span>
              </a>
            </li>`,
            ).join('\n            ')}
          </ul>
`
    : '';
  const fase = estado?.fase ?? 'vacio';
  const reinicio = hayDatos || fase !== 'vacio';
  return pagina(config, {
    titulo: 'Configuración',
    actual: '/configuracion',
    conteos,
    cuerpo: `        <header class="encabezado">
          <h1>Configuración</h1>
        </header>
${empresaHtml}        <section class="tarjeta seccion config-datos" aria-labelledby="config-datos">
          <div class="config-cabeza">
            <h2 class="tarjeta-titulo" id="config-datos">Datos desde el SII</h2>
            <a class="boton${hayDatos ? '' : ' boton-primario'}" href="/recorrido">${hayDatos ? 'Traer de nuevo desde el SII' : 'Traer mi empresa'}</a>
          </div>
          <p>${hayDatos
            ? `Los datos de ${escapar(razon ?? 'la empresa')} vienen del facturador gratuito del SII, traídos con Enrolamiento al certificar la empresa.`
            : `Todavía no hay datos. Con Enrolamiento, la empresa certifica su facturación electrónica sin salir de ${escapar(config.marca.nombre)}, y lo que tenía en el facturador gratuito del SII llega solo.`}</p>
${estadoDelAviso(config, estado, hayDatos)}${conteosHtml}${hayDatos ? `${fueraDeLasCifras(importacion)}${faltantes(importacion.faltantes)}${catalogo(importacion.catalogo)}` : ''}        </section>
        <section class="tarjeta seccion" aria-labelledby="config-demo">
          <h2 class="tarjeta-titulo" id="config-demo">Demostración</h2>
          <p>${escapar(config.marca.nombre)} es un ERP de ejemplo: muestra cómo un sistema integra la portabilidad de Enrolamiento.</p>
          <p class="tenue">${escapar(NOTA_DEL_MODO[config.modo] ?? '')}</p>
        </section>
${reinicio ? zonaDeReinicio(config, razon) : ''}`,
  });
}
