// El inicio, en sus estados: sin datos (el onboarding, con el widget montado; también con un recorrido
// empezado), importando, con error, y con datos (el tablero de la empresa). Todo sale de queries.resumen() y del estado del aviso:
// esta vista no lee nada por su cuenta.
//
// El tablero habla de la empresa, como un ERP: sus ventas, compras, IVA, clientes, proveedores y
// productos, del período elegido (dicho una vez, arriba, con la regla de la suma). De dónde vinieron los
// datos (el respaldo, lo que no entra en la suma, el catálogo unido) no es del tablero. Y no afirma lo
// que los documentos no dicen: no hay «pagado» ni «por cobrar».

import { nombreLegible, nombreSinCodigo } from './maestros.mjs';
import { barraProporcional, graficoDeBarras } from './charts.mjs';
import { cuantos, escapar, monto, numero, pagina } from './layout.mjs';
import { bloqueDelRecorrido, scriptsDelRecorrido } from './journey.mjs';
import { hrefDeFicha } from './records.mjs';
import { motivoEnClaro } from './reasons.mjs';
import { NOTA_DEL_MODO, zonaDeReinicio } from './settings.mjs';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const FORMA_DEL_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
// «mayo de 2026» y «may», del texto AAAA-MM. Otra cosa se muestra tal cual.
const mesLargo = (mes) => (FORMA_DEL_MES.test(mes ?? '') ? `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}` : String(mes ?? ''));
const mesCorto = (mes) => (FORMA_DEL_MES.test(mes ?? '') ? MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3) : String(mes ?? ''));

// Lo que se suma, dicho una vez para todas las cifras.
const REGLA = 'Con IVA, en pesos; las notas de crédito restan.';

// Inicio. resumen: el de queries.resumen(), o null sin datos. estado: el del aviso ({ fase, detalle }).
// llego: si se vuelve del recorrido (/?llego=1); con datos, muestra el cartel de llegada.
export function paginaInicio(config, { resumen = null, estado = null, llego = false } = {}) {
  if (resumen) return paginaConDatos(config, resumen, { estado, llego });
  const fase = estado?.fase;
  if (fase === 'importando') return paginaImportando(config);
  if (fase === 'error') return paginaConError(config, estado);
  // Vacío o con un recorrido empezado (pedir la sesión ya lo anota): el onboarding, con el widget, que dice en qué va.
  return paginaVacia(config);
}

// --- Sin datos -----------------------------------------------------------------------------------------

// Sin datos, el inicio es el onboarding: quien contrata el ERP trae su empresa acá mismo, con el widget montado
// al lado de cómo funciona. /recorrido es el mismo widget, para volver a traer los datos más adelante. Mientras
// hay un recorrido empezado, el inicio es el mismo: el widget dice en qué va, y recargar no lo pierde.
function paginaVacia(config) {
  const nombreHtml = escapar(config.marca.nombre);
  const guiaHtml = `        <aside class="onboarding-guia" aria-labelledby="como-funciona">
          <h2 id="como-funciona">Cómo funciona</h2>
          <ol class="onboarding-pasos">
            <li>
              <h3>La empresa autoriza</h3>
              <p class="tenue">Sube su certificado digital y confirma sus datos en el widget de Enrolamiento.</p>
            </li>
            <li>
              <h3>Se certifica ante el SII</h3>
              <p class="tenue">Enrolamiento hace la certificación; la empresa no tiene que hacer nada más.</p>
            </li>
            <li>
              <h3>Llega su historia</h3>
              <p class="tenue">Un aviso firmado trae el respaldo, y ${nombreHtml} lo importa solo.</p>
            </li>
          </ol>
          <h2 id="lo-que-llega">Lo que llega</h2>
          <ul class="vacio-lista onboarding-llega" aria-labelledby="lo-que-llega">
            <li>Productos</li>
            <li>Clientes</li>
            <li>Proveedores</li>
            <li>Ventas con XML y PDF</li>
            <li>Compras con XML y PDF</li>
          </ul>
          <p class="tenue inicio-nota">${escapar(NOTA_DEL_MODO[config.modo] ?? '')}</p>
        </aside>`;
  return pagina(config, {
    titulo: 'Inicio',
    actual: '/',
    cuerpo: `        <header class="encabezado">
          <p class="sobretitulo">Primer paso</p>
          <h1>Trae tu empresa desde el facturador gratuito</h1>
          <p class="entrada">La empresa certifica su facturación electrónica sin salir de ${nombreHtml}. Al terminar, el respaldo
            del facturador gratuito del SII llega solo, con lo que la empresa ya tenía ahí.</p>
        </header>
        <div class="onboarding">
          <div class="onboarding-widget">
${bloqueDelRecorrido(config)}
          </div>
${guiaHtml}
        </div>`,
    scripts: scriptsDelRecorrido(config),
  });
}


// Importando, sin datos: llegó el aviso y el respaldo se está copiando.
function paginaImportando(config) {
  return pagina(config, {
    titulo: 'Importando el respaldo',
    actual: '/',
    cuerpo: `        <section class="vacio inicio-importando" aria-labelledby="inicio-estado">
          <span class="pulso" aria-hidden="true"></span>
          <h1 id="inicio-estado">Importando el respaldo</h1>
          <p class="entrada">Llegó el aviso y ${escapar(config.marca.nombre)} está copiando el respaldo de la empresa: falta terminar de
            copiar los documentos, con su XML y su PDF. Esta página no se actualiza sola; el avance se ve en Traer empresa.</p>
          <a class="boton boton-primario" href="/recorrido">Ver el avance en Traer empresa</a>
        </section>`,
  });
}

// No llegaron los datos. En modo prueba el recorrido se puede repetir entero. En real no: volver al widget no pide
// la copia otra vez, así que se dice qué hacer y no se ofrece reintentar ni empezar de nuevo.
function paginaConError(config, estado) {
  const { texto, hacer, codigo } = motivoEnClaro(estado?.detalle);
  const esReal = config.modo === 'real';
  const pasosHtml = (esReal ? hacer : ['Vuelve a Traer empresa para repetir el recorrido de prueba, o borra lo que quedó y empieza de nuevo.', ...hacer]).map((paso) => `            <li>${escapar(paso)}</li>`).join('\n');
  const accionHtml = !esReal
    ? '          <a class="boton boton-primario" href="/recorrido">Reintentar en Traer empresa</a>\n'
    : config.cambiarDeEmpresa
      ? `          <a class="boton boton-primario" href="${escapar(config.cambiarDeEmpresa)}">Cambiar de empresa</a>\n`
      : '';
  return pagina(config, {
    titulo: 'No se pudo traer la empresa',
    actual: '/',
    cuerpo: `        <section class="vacio inicio-error" aria-labelledby="inicio-estado">
          <h1 id="inicio-estado">No se pudo traer la empresa</h1>
          <div class="aviso aviso-error" role="alert">
            <p><strong>${escapar(texto)}</strong></p>
          </div>
          <h2>Qué hacer</h2>
          <ul class="inicio-error-pasos">
${pasosHtml}
          </ul>
${accionHtml}${codigo === null ? '' : `          <p class="tenue inicio-nota">Código para soporte: <span class="mono">${escapar(codigo)}</span></p>\n`}        </section>
${esReal ? '' : zonaDeReinicio(config, null)}`,
  });
}

// --- Con datos -----------------------------------------------------------------------------------------

// Lo que pasa con el aviso mientras ya hay datos y cambia lo que se ve: una importación o un error. Los
// datos que se ven son los de antes hasta que los nuevos terminen de entrar. Un recorrido empezado no
// cambia nada todavía: se ve en Configuración.
function avisoDelEstado(estado) {
  const fase = estado?.fase;
  if (fase === 'importando') {
    return `        <div class="aviso inicio-aviso" role="status">
          <p>Se están importando datos nuevos. Hasta que termine, ves los anteriores.</p>
          <a class="boton boton-chico" href="/configuracion">Ver en Configuración</a>
        </div>
`;
  }
  if (fase === 'error') {
    return `        <div class="aviso aviso-error inicio-aviso" role="alert">
          <p><strong>La última importación falló:</strong> ${escapar(motivoEnClaro(estado.detalle).texto)} Ves los datos anteriores.</p>
          <a class="boton boton-chico" href="/configuracion">Ver en Configuración</a>
        </div>
`;
  }
  return '';
}

// Un número que cuenta: el valor real, para el lector de pantalla, y su gemelo aria-hidden que ui.js
// anima hasta data-contar. Sin JavaScript, el gemelo ya trae el valor final escrito.
const queCuenta = (valor) =>
  `<span class="solo-lectores">${escapar(numero(valor))}</span><span aria-hidden="true" data-contar="${escapar(String(valor))}">${escapar(numero(valor))}</span>`;

// El cartel «Llegó tu empresa»: solo al volver del recorrido y con datos. Se cierra con un enlace al
// inicio sin ?llego=1: funciona sin JavaScript. data-llegada le dice a ui.js que la dirección trae el cartel,
// para quitarle el ?llego=1 y que recargar o volver atrás no lo repita.
function cartelDeLlegada(config, resumen, razon) {
  const { conteos, periodo } = resumen;
  // Cerrar deja el inicio como estaba, sin el cartel: con el año elegido, si se eligió uno.
  const anio = periodo?.anio;
  const cerrar = Number.isInteger(anio) ? `/?anio=${anio}` : '/';
  const documentos = conteos.ventas + conteos.compras;
  const items = [
    [documentos, 'documento', 'documentos'],
    [conteos.clientes, 'cliente', 'clientes'],
    [conteos.proveedores, 'proveedor', 'proveedores'],
    [conteos.productos, 'producto', 'productos'],
  ];
  return `        <section class="llegada" aria-labelledby="llegada-titulo" data-llegada>
          <div class="llegada-texto">
            <h2 id="llegada-titulo">Llegó tu empresa</h2>
            <p>${escapar(razon)} ya está en ${escapar(config.marca.nombre)}: llegó con el respaldo del facturador gratuito del SII, sin digitar nada.</p>
          </div>
          <ul class="llegada-cifras">
            ${items.map(([n, uno, varios]) => `<li><strong>${queCuenta(n)}</strong> ${escapar(n === 1 ? uno : varios)}</li>`).join('\n            ')}
          </ul>
          <a class="llegada-cerrar" href="${escapar(cerrar)}" aria-label="Cerrar el aviso de llegada">Cerrar</a>
        </section>
`;
}

// Un período corto: «ene–dic 2026», o «jun 2025 – may 2026» si cruza un año.
function periodoCorto({ desde, hasta }) {
  const [a, b] = [String(desde ?? ''), String(hasta ?? '')];
  if (a.slice(0, 4) === b.slice(0, 4)) return `${mesCorto(a)}–${mesCorto(b)} ${a.slice(0, 4)}`;
  return `${mesCorto(a)} ${a.slice(0, 4)} – ${mesCorto(b)} ${b.slice(0, 4)}`;
}

// El período de las cifras, dicho en palabras.
function textoDelPeriodo(periodo) {
  if (periodo.anio !== null && periodo.anio !== undefined) return `Año ${periodo.anio}`;
  return `Últimos 12 meses: ${periodoCorto(periodo)}`;
}

// Una variación como «+12 % vs. ene–dic 2025», con su clase para el color. null si no se puede comparar.
function cambio(fraccion, anterior) {
  if (fraccion === null || fraccion === undefined || anterior === null) return null;
  const redondeado = Math.round(fraccion * 100);
  const signo = redondeado > 0 ? '+' : redondeado < 0 ? '−' : '';
  return { texto: `${signo}${Math.abs(redondeado)} % vs. ${periodoCorto(anterior)}`, clase: redondeado > 0 ? 'sube' : redondeado < 0 ? 'baja' : 'igual' };
}

// El selector de año, con enlaces GET: funciona sin JavaScript, se comparte y la tecla Atrás hace lo esperado.
// Solo con más de un año de historia.
function selectorDeAnio(periodo) {
  if (!Array.isArray(periodo.anios) || periodo.anios.length < 2) return '';
  const opcion = (href, texto, actual) => `<li><a href="${escapar(href)}"${actual ? ' aria-current="page"' : ''}>${escapar(texto)}</a></li>`;
  const opcionesHtml = [
    opcion('/', 'Últimos 12 meses', periodo.anio === null),
    ...[...periodo.anios].reverse().map((a) => opcion(`/?anio=${a}`, String(a), periodo.anio === a)),
  ];
  return `        <nav class="inicio-anios" aria-label="Período de las cifras">
          <ul>
            ${opcionesHtml.join('\n            ')}
          </ul>
        </nav>
`;
}

// Las cuatro cifras del período, cada una con su regla. El período se dice una vez, arriba.
function cifrasDelPeriodo(resumen) {
  const { cifras } = resumen;
  const comparacion = resumen.comparacion ?? null;
  const anterior = comparacion?.periodo ?? null;
  // Lo vendido a crédito como parte de las ventas: un monto casi igual al de las ventas no dice nada solo.
  const parteACredito = cifras.ventas > 0 && cifras.aCredito >= 0 ? Math.round((cifras.aCredito / cifras.ventas) * 100) : null;
  const tarjetas = [
    { titulo: 'Ventas', valor: monto(cifras.ventas), cambio: cambio(comparacion?.ventas, anterior), regla: 'Facturas, boletas y notas de débito, menos las notas de crédito.', ver: ['/ventas', 'Ver ventas'] },
    { titulo: 'Compras', valor: monto(cifras.compras), cambio: cambio(comparacion?.compras, anterior), regla: 'Lo que te facturaron tus proveedores, menos las notas de crédito.', ver: ['/compras', 'Ver compras'] },
    {
      titulo: 'IVA débito menos crédito',
      valor: monto(cifras.ivaDebito - cifras.ivaCredito),
      regla: `Débito ${monto(cifras.ivaDebito)} · crédito ${monto(cifras.ivaCredito)}. No considera remanentes de otros períodos.`,
    },
    {
      titulo: 'Vendido a crédito',
      valor: monto(cifras.aCredito),
      cambio: parteACredito === null ? null : { texto: `${parteACredito} % de las ventas`, clase: 'igual' },
      regla: 'Facturas con forma de pago crédito, menos sus notas de crédito.',
    },
  ];
  return `        <ul class="rejilla-4 inicio-cifras">
          ${tarjetas
            .map(
              (t) => `<li class="tarjeta inicio-cifra">
            <h2 class="tarjeta-titulo">${escapar(t.titulo)}</h2>
            <p class="cifra">${escapar(t.valor)}</p>${t.cambio ? `
            <p class="cifra-cambio cifra-cambio-${escapar(t.cambio.clase)}">${escapar(t.cambio.texto)}</p>` : ''}
            <p class="cifra-etiqueta">${escapar(t.regla)}</p>${t.ver ? `\n            <a class="inicio-ver" href="${escapar(t.ver[0])}">${escapar(t.ver[1])}</a>` : ''}
          </li>`,
            )
            .join('\n          ')}
        </ul>
`;
}

// Ventas por mes: el gráfico y, para quien no lo ve, los números en una tabla plegada.
function ventasPorMes(resumen) {
  const barras = resumen.porMes.map((m) => ({ etiqueta: mesCorto(m.mes), titulo: mesLargo(m.mes), valor: m.ventas }));
  const filasHtml = resumen.porMes.map(
    (m) => `<tr><th scope="row">${escapar(mesLargo(m.mes))}</th><td class="num">${escapar(monto(m.ventas))}</td><td class="num">${escapar(monto(m.compras))}</td></tr>`,
  );
  return `        <section class="tarjeta inicio-bloque" aria-labelledby="por-mes-titulo">
          <div class="inicio-bloque-cabeza">
            <h2 id="por-mes-titulo">Ventas por mes</h2>
            <a href="/ventas">Ver ventas</a>
          </div>
          <p class="cifra-etiqueta">Neto de notas de crédito. Un mes sin ventas va en cero.</p>
          ${graficoDeBarras(barras, { descripcion: 'Ventas por mes', formato: (v) => monto(v) })}
          <details class="inicio-datos">
            <summary>Ver los números</summary>
            <div class="tabla-caja">
              <table class="tabla">
                <thead><tr><th scope="col">Mes</th><th scope="col" class="num">Ventas</th><th scope="col" class="num">Compras</th></tr></thead>
                <tbody>
                  ${filasHtml.join('\n                  ')}
                </tbody>
              </table>
            </div>
          </details>
        </section>`;
}

// Una lista de los primeros (clientes o productos), cada uno con su barra respecto del primero.
function primeros({ id, titulo, ver, items, vacia, regla }) {
  const maximo = items.reduce((m, i) => Math.max(m, i.monto), 0);
  const cuerpoHtml =
    items.length === 0
      ? `<p class="tenue">${escapar(vacia)}</p>`
      : `<ol class="inicio-primeros">
            ${items
              .map(
                (i) => {
                  const contenidoHtml = `<span class="inicio-primero-fila"><span>${escapar(i.nombre)}${i.detalle ? ` <span class="tenue mono">${escapar(i.detalle)}</span>` : ''}</span><strong>${escapar(monto(i.monto))}</strong></span>
                ${barraProporcional(i.monto, maximo)}`;
                  return `<li>
              ${i.href === null ? `<div>${contenidoHtml}</div>` : `<a href="${escapar(i.href)}">
                ${contenidoHtml}
              </a>`}
            </li>`;
                },
              )
              .join('\n            ')}
          </ol>`;
  return `        <section class="tarjeta inicio-bloque" aria-labelledby="${escapar(id)}">
          <div class="inicio-bloque-cabeza">
            <h2 id="${escapar(id)}">${escapar(titulo)}</h2>
            <a href="${escapar(ver[0])}">${escapar(ver[1])}</a>
          </div>
          <p class="cifra-etiqueta">${escapar(regla)}</p>
          ${cuerpoHtml}
        </section>`;
}

function paginaConDatos(config, resumen, { estado, llego }) {
  const empresa = resumen.empresa ?? {};
  const razon = nombreLegible(empresa.razon_social) || 'Tu empresa';
  const { periodo } = resumen;
  // Cada uno lleva a su ficha, con la misma dirección que sirve app.mjs (hrefDeFicha). Una clave que no
  // tendría ficha (un código con / o ..) queda sin enlace.
  const clientes = resumen.mejoresClientes.map((c) => ({ nombre: nombreLegible(c.razon_social) ?? c.rut, monto: c.monto, href: hrefDeFicha('clientes', c.rut) }));
  const proveedores = (resumen.mejoresProveedores ?? []).map((c) => ({ nombre: nombreLegible(c.razon_social) ?? c.rut, monto: c.monto, href: hrefDeFicha('proveedores', c.rut) }));
  const productos = resumen.masVendidos.map((p) => ({ nombre: nombreSinCodigo(p.nombre ?? p.codigo, p.codigo), detalle: p.codigo, monto: p.monto, href: hrefDeFicha('productos', p.codigo) }));
  const conAnio = periodo.anio !== null && periodo.anio !== undefined;
  // Lo que se sabe de la empresa, como lo diría su ERP: el giro y la comuna.
  const quien = [empresa.giro, empresa.comuna].filter((x) => typeof x === 'string' && x.trim() !== '').join(' · ');
  return pagina(config, {
    // Cada variante dice cuál es en el título: el cartel y cada año son páginas distintas para el navegador.
    titulo: `${llego ? 'Llegó tu empresa' : 'Inicio'}${conAnio ? `, ${periodo.anio}` : ''}`,
    actual: '/',
    conteos: resumen.conteos,
    cuerpo: `${avisoDelEstado(estado)}${llego ? cartelDeLlegada(config, resumen, razon) : ''}        <header class="encabezado">
          <p class="sobretitulo">RUT ${escapar(empresa.rut ?? '—')}</p>
          <h1>${escapar(razon)}</h1>
          ${quien ? `<p class="entrada">${escapar(quien)}</p>` : ''}
        </header>
${selectorDeAnio(periodo)}        <p class="inicio-periodo"><strong>${escapar(textoDelPeriodo(periodo))}</strong> · ${escapar(cuantos(resumen.cifras.documentos, 'documento', 'documentos'))} · ${escapar(REGLA)}</p>
${cifrasDelPeriodo(resumen)}        <div class="inicio-rejilla">
${ventasPorMes(resumen)}
${primeros({ id: 'clientes-titulo', titulo: 'Mejores clientes', ver: ['/clientes', 'Ver clientes'], items: clientes, vacia: 'No hay ventas en pesos en el período.', regla: 'Por monto vendido, neto de notas de crédito.' })}
${primeros({ id: 'productos-titulo', titulo: 'Lo que más vende', ver: ['/productos', 'Ver productos'], items: productos, vacia: 'No hay ventas con código de producto en el período.', regla: 'Por monto de las líneas de venta con código de producto.' })}
${primeros({ id: 'proveedores-titulo', titulo: 'Mejores proveedores', ver: ['/proveedores', 'Ver proveedores'], items: proveedores, vacia: 'No hay compras en pesos en el período.', regla: 'Por monto comprado, neto de notas de crédito.' })}
        </div>
`,
  });
}
