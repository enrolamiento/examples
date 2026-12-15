// El inicio, en sus estados: vacío (la invitación a traer la empresa), esperando el aviso, importando,
// con error, y con datos (el tablero de la empresa). Todo sale de queries.resumen() y del estado del aviso:
// esta vista no lee nada por su cuenta.
//
// Las cifras dicen siempre de qué período son y con qué regla se sumaron. Y no afirman lo que el respaldo
// no sabe: no hay «pagado» ni «por cobrar», los documentos que faltan se nombran, el catálogo ordenado se
// muestra solo si el catálogo llegó normalizado, y lo que no entra en la suma (otra moneda, guías, tipos
// desconocidos) se cuenta aparte.

import { barraProporcional, graficoDeBarras } from './charts.mjs';
import { cuantos, escapar, monto, numero, pagina } from './layout.mjs';
import { hrefDeFicha } from './records.mjs';

// Lo que trajo el respaldo, en este orden: cada uno un enlace a su lista.
const CIFRAS = [
  { clave: 'productos', ruta: '/productos', rotulo: 'Productos y servicios' },
  { clave: 'clientes', ruta: '/clientes', rotulo: 'Clientes' },
  { clave: 'proveedores', ruta: '/proveedores', rotulo: 'Proveedores' },
  { clave: 'ventas', ruta: '/ventas', rotulo: 'Ventas' },
  { clave: 'compras', ruta: '/compras', rotulo: 'Compras' },
];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const FORMA_DEL_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
// «mayo de 2026» y «may», del texto AAAA-MM. Otra cosa se muestra tal cual.
const mesLargo = (mes) => (FORMA_DEL_MES.test(mes ?? '') ? `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}` : String(mes ?? ''));
const mesCorto = (mes) => (FORMA_DEL_MES.test(mes ?? '') ? MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3) : String(mes ?? ''));

// Lo que se suma, dicho una vez para todas las cifras.
const REGLA = 'Montos con IVA, solo en pesos; las notas de crédito restan.';

// Inicio. resumen: el de queries.resumen(), o null sin datos. estado: el del aviso ({ fase, detalle }).
// llego: si se vuelve del recorrido (/?llego=1); con datos, muestra el cartel de llegada.
export function paginaInicio(config, { resumen = null, estado = null, llego = false } = {}) {
  if (resumen) return paginaConDatos(config, resumen, { estado, llego });
  const fase = estado?.fase;
  if (fase === 'importando') return paginaImportando(config);
  if (fase === 'error') return paginaConError(config, estado);
  return paginaVacia(config, { esperando: fase === 'esperando' });
}

// --- Sin datos -----------------------------------------------------------------------------------------

// Lo que dice el inicio vacío del modo, como el recorrido: en prueba no se toca nada de verdad.
const NOTA_DEL_MODO = {
  prueba: 'Modo prueba: la sesión no consulta al SII, no crea nada y no descuenta cupos.',
  real: 'Modo real: la empresa certifica ante el SII y la sesión descuenta cupos.',
};

function paginaVacia(config, { esperando = false } = {}) {
  const nombreHtml = escapar(config.marca.nombre);
  return pagina(config, {
    titulo: 'Inicio',
    actual: '/',
    cuerpo: `${esperando ? avisoEsperando(config) : ''}        <section class="vacio">
          <svg class="vacio-icono" viewBox="0 0 48 48" aria-hidden="true">
            <rect x="6" y="10" width="36" height="30" rx="4" fill="none" stroke="currentColor" stroke-width="2.5"></rect>
            <path d="M6 18h36M16 27h16M16 33h10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></path>
          </svg>
          <h1>Trae tu empresa desde el facturador gratuito</h1>
          <p class="entrada">La empresa certifica su facturación electrónica sin salir de ${nombreHtml}. Al terminar, el respaldo
            del facturador gratuito del SII llega solo, con lo que la empresa ya tenía ahí.</p>
          <ul class="vacio-lista">
            <li>Productos</li>
            <li>Clientes</li>
            <li>Proveedores</li>
            <li>Ventas con XML y PDF</li>
            <li>Compras con XML y PDF</li>
          </ul>
          <a class="boton boton-primario" href="/recorrido">Traer mi empresa</a>
          <p class="tenue inicio-nota">${escapar(NOTA_DEL_MODO[config.modo] ?? '')}</p>
        </section>
        <section class="inicio-como" aria-labelledby="como-funciona">
          <h2 id="como-funciona">Cómo funciona</h2>
          <ol class="rejilla-3 inicio-pasos">
            <li class="tarjeta">
              <h3>La empresa autoriza</h3>
              <p class="tenue">Sube su certificado digital y confirma sus datos en el widget de Enrolamiento.</p>
            </li>
            <li class="tarjeta">
              <h3>Se certifica ante el SII</h3>
              <p class="tenue">Enrolamiento hace la certificación; la empresa no tiene que hacer nada más.</p>
            </li>
            <li class="tarjeta">
              <h3>Llega su historia</h3>
              <p class="tenue">Un aviso firmado trae el respaldo, y ${nombreHtml} lo importa solo.</p>
            </li>
          </ol>
        </section>`,
  });
}

// Esperando el aviso, sin datos. La fase se anota al pedir la sesión del widget, antes de que la empresa
// haga nada: puede ser un recorrido abandonado. Por eso la invitación sigue siendo lo principal, y arriba
// va qué falta y dónde seguirlo.
function avisoEsperando(config) {
  const marcaHtml = escapar(config.marca.nombre);
  return `        <section class="aviso inicio-espera" aria-labelledby="espera-titulo" role="status">
          <span class="pulso" aria-hidden="true"></span>
          <div class="inicio-espera-texto">
            <h2 id="espera-titulo">Esperando el aviso</h2>
            <p>Hay un recorrido empezado. Falta que la empresa termine los pasos del widget y que llegue el aviso de
              Enrolamiento con el respaldo, que suele tardar uno o dos minutos; después ${marcaHtml} lo importa solo.</p>
          </div>
          <a class="boton boton-chico" href="/recorrido">Seguirlo en Traer empresa</a>
        </section>
`;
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

function paginaConError(config, estado) {
  const motivo = estado?.detalle ? estado.detalle : 'El aviso no dijo el motivo.';
  return pagina(config, {
    titulo: 'No se pudo traer la empresa',
    actual: '/',
    cuerpo: `        <section class="vacio inicio-error" aria-labelledby="inicio-estado">
          <h1 id="inicio-estado">No se pudo traer la empresa</h1>
          <div class="aviso aviso-error" role="alert">
            <p><strong>Motivo:</strong> ${escapar(motivo)}</p>
          </div>
          <p class="entrada">Qué hacer: vuelve a Traer empresa y reinténtalo; el motivo dice qué revisar. Si se repite,
            borra lo que quedó y empieza de nuevo.</p>
          <a class="boton boton-primario" href="/recorrido">Reintentar en Traer empresa</a>
        </section>
${zonaDeReinicio(config, null)}`,
  });
}

// --- Con datos -----------------------------------------------------------------------------------------

// Lo que pasa con el aviso mientras ya hay datos: un recorrido nuevo, una importación o un error. Los
// datos que se ven son los de antes hasta que el respaldo nuevo termine de entrar.
function avisoDelEstado(estado) {
  const fase = estado?.fase;
  if (fase === 'esperando') {
    return `        <div class="aviso inicio-aviso" role="status">
          <p>Hay un recorrido en curso. Cuando llegue el aviso, estos datos se reemplazan por los del respaldo nuevo.</p>
          <a class="boton boton-chico" href="/recorrido">Seguirlo</a>
        </div>
`;
  }
  if (fase === 'importando') {
    return `        <div class="aviso inicio-aviso" role="status">
          <p>Llegó un respaldo nuevo y se está importando. Hasta que termine, ves los datos anteriores.</p>
          <a class="boton boton-chico" href="/recorrido">Ver el avance</a>
        </div>
`;
  }
  if (fase === 'error') {
    return `        <div class="aviso aviso-error inicio-aviso" role="alert">
          <p><strong>La última importación falló:</strong> ${escapar(estado.detalle || 'el aviso no dijo el motivo.')} Ves los datos anteriores.</p>
          <a class="boton boton-chico" href="/recorrido">Reintentar</a>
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

// El período de las cifras, dicho en palabras.
function textoDelPeriodo(periodo) {
  if (periodo.anio !== null && periodo.anio !== undefined) return `Año ${periodo.anio}`;
  return `Últimos 12 meses con datos: ${mesLargo(periodo.desde)} a ${mesLargo(periodo.hasta)}`;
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

// Las cuatro cifras del período, cada una con su regla.
function cifrasDelPeriodo(resumen, periodoCorto) {
  const { cifras } = resumen;
  const tarjetas = [
    { titulo: 'Ventas', valor: monto(cifras.ventas), regla: 'Facturas, boletas y notas de débito, menos las notas de crédito.', ver: ['/ventas', 'Ver ventas'] },
    { titulo: 'Compras', valor: monto(cifras.compras), regla: 'Lo que te facturaron tus proveedores, menos las notas de crédito.', ver: ['/compras', 'Ver compras'] },
    {
      titulo: 'IVA débito menos crédito',
      valor: monto(cifras.ivaDebito - cifras.ivaCredito),
      regla: `Débito ${monto(cifras.ivaDebito)} · crédito ${monto(cifras.ivaCredito)}. No considera remanentes de otros períodos.`,
    },
    { titulo: 'Vendido a crédito', valor: monto(cifras.aCredito), regla: 'Ventas con forma de pago crédito. El respaldo no dice si se pagó.' },
  ];
  return `        <ul class="rejilla-4 inicio-cifras">
          ${tarjetas
            .map(
              (t) => `<li class="tarjeta inicio-cifra">
            <h2 class="tarjeta-titulo">${escapar(t.titulo)}</h2>
            <p class="cifra">${escapar(t.valor)}</p>
            <p class="cifra-etiqueta">${escapar(`${periodoCorto}. ${t.regla}`)}</p>${t.ver ? `\n            <a class="inicio-ver" href="${escapar(t.ver[0])}">${escapar(t.ver[1])}</a>` : ''}
          </li>`,
            )
            .join('\n          ')}
        </ul>
`;
}

// Lo que no entra en las cifras, dicho al lado de ellas: otras monedas y tipos que no suman.
function fueraDeLasCifras(resumen) {
  const lineas = [
    ...resumen.otrasMonedas.map(
      (m) =>
        `${cuantos(m.documentos, 'documento', 'documentos')} en ${m.moneda} (${monto(m.monto, m.moneda)}) no ${m.documentos === 1 ? 'entra' : 'entran'} en las cifras: solo se suman pesos.`,
    ),
    ...resumen.fueraDeSuma.map(
      (t) =>
        `${cuantos(t.documentos, 'documento', 'documentos')} de tipo ${t.nombre ?? `${t.tipo}, que no se conoce,`} no ${t.documentos === 1 ? 'suma' : 'suman'}: no se cuenta como venta ni como compra.`,
    ),
  ];
  if (lineas.length === 0) return '';
  return `        <section class="aviso inicio-fuera" aria-labelledby="fuera-titulo">
          <h2 id="fuera-titulo">Fuera de las cifras</h2>
          <ul>
            ${lineas.map((l) => `<li>${escapar(l)}</li>`).join('\n            ')}
          </ul>
        </section>
`;
}

// Los documentos que el respaldo dice que faltan (faltantes.json): las cifras no los incluyen, y se dice,
// con el detalle a un clic.
const SENTIDO = { emitidos: 'emitido', recibidos: 'recibido' };
function faltantes(resumen) {
  const lista = Array.isArray(resumen.faltantes) ? resumen.faltantes : [];
  if (lista.length === 0) return '';
  const itemsHtml = lista.map((f) => {
    const partes = [`Tipo ${f?.tipo_dte ?? '—'}, folio ${f?.folio ?? '—'}`];
    if (Object.hasOwn(SENTIDO, f?.sentido ?? '')) partes.push(SENTIDO[f.sentido]);
    return `<li>${escapar(partes.join(', '))}${f?.motivo ? `: ${escapar(f.motivo)}` : ''}</li>`;
  });
  const uno = lista.length === 1;
  return `        <section class="aviso inicio-faltantes" aria-labelledby="faltantes-titulo">
          <h2 id="faltantes-titulo">${uno ? 'Falta 1 documento' : `Faltan ${escapar(numero(lista.length))} documentos`} que el SII no entregó</h2>
          <p>Las cifras no ${uno ? 'lo incluyen' : 'los incluyen'}: el respaldo no ${uno ? 'lo trae' : 'los trae'}.</p>
          <details>
            <summary>Ver cuáles</summary>
            <ul>
              ${itemsHtml.join('\n              ')}
            </ul>
          </details>
        </section>
`;
}

// Ventas por mes: el gráfico y, para quien no lo ve, los números en una tabla plegada.
function ventasPorMes(resumen, enElPeriodo) {
  const barras = resumen.porMes.map((m) => ({ etiqueta: mesCorto(m.mes), titulo: mesLargo(m.mes), valor: m.ventas }));
  const filasHtml = resumen.porMes.map(
    (m) => `<tr><th scope="row">${escapar(mesLargo(m.mes))}</th><td class="num">${escapar(monto(m.ventas))}</td><td class="num">${escapar(monto(m.compras))}</td></tr>`,
  );
  return `        <section class="tarjeta inicio-bloque" aria-labelledby="por-mes-titulo">
          <div class="inicio-bloque-cabeza">
            <h2 id="por-mes-titulo">Ventas por mes</h2>
            <a href="/ventas">Ver ventas</a>
          </div>
          <p class="cifra-etiqueta">${escapar(enElPeriodo)} Los meses sin documentos van en cero.</p>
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
                  const contenidoHtml = `<span class="inicio-primero-fila"><span>${escapar(i.nombre)}</span><strong>${escapar(monto(i.monto))}</strong></span>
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

// El catálogo ordenado: solo si llegó normalizado. Sin normalizar no hay nada ordenado que mostrar, y
// decirlo sería falso.
function catalogo(resumen) {
  const c = resumen.catalogo;
  if (!c?.normalizado) return '';
  return `        <section class="tarjeta inicio-bloque inicio-catalogo" aria-labelledby="catalogo-titulo">
          <div class="inicio-bloque-cabeza">
            <h2 id="catalogo-titulo">Catálogo ordenado solo</h2>
            <a href="/productos">Ver productos</a>
          </div>
          <p>Los documentos nombraban los productos de ${escapar(numero(c.productos + c.alias))} formas distintas. Quedaron
            ${escapar(cuantos(c.productos, 'producto', 'productos'))}, y ${escapar(cuantos(c.reunidos, 'de ellos reúne', 'de ellos reúnen'))} más de un nombre.</p>
        </section>`;
}

// «Empezar de nuevo»: un POST a /reiniciar que funciona sin JavaScript. Con ui.js, pide confirmación en un
// <dialog> con el nombre de la empresa. La ruta sigue exigiendo el Origin del propio ERP.
function zonaDeReinicio(config, razon) {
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

function paginaConDatos(config, resumen, { estado, llego }) {
  const empresa = resumen.empresa ?? {};
  const razon = empresa.razon_social || 'Tu empresa';
  const { periodo } = resumen;
  const cuentasHtml = CIFRAS.map(
    (c) => `<li>
              <a class="cifra" href="${escapar(c.ruta)}">
                <span class="cifra-numero">${escapar(numero(resumen.conteos[c.clave]))}</span>
                <span class="cifra-rotulo">${escapar(c.rotulo)}</span>
              </a>
            </li>`,
  ).join('\n            ');
  // Cada uno lleva a su ficha, con la misma dirección que sirve app.mjs (hrefDeFicha). Una clave que no
  // tendría ficha (un código con / o ..) queda sin enlace.
  const clientes = resumen.mejoresClientes.map((c) => ({ nombre: c.razon_social ?? c.rut, monto: c.monto, href: hrefDeFicha('clientes', c.rut) }));
  const productos = resumen.masVendidos.map((p) => ({ nombre: p.nombre ?? p.codigo, monto: p.monto, href: hrefDeFicha('productos', p.codigo) }));
  const conAnio = periodo.anio !== null && periodo.anio !== undefined;
  // Cada bloque repite de qué período es: se lee suelto, sin mirar el encabezado.
  const periodoCorto = conAnio ? `Año ${periodo.anio}` : `De ${mesLargo(periodo.desde)} a ${mesLargo(periodo.hasta)}`;
  return pagina(config, {
    // Cada variante dice cuál es en el título: el cartel y cada año son páginas distintas para el navegador.
    titulo: `${llego ? 'Llegó tu empresa' : 'Inicio'}${conAnio ? `, ${periodo.anio}` : ''}`,
    actual: '/',
    conteos: resumen.conteos,
    cuerpo: `${avisoDelEstado(estado)}${llego ? cartelDeLlegada(config, resumen, razon) : ''}        <header class="encabezado">
          <p class="sobretitulo">RUT ${escapar(empresa.rut ?? '—')}</p>
          <h1>${escapar(razon)}</h1>
          <p class="entrada">Datos traídos del respaldo del facturador gratuito del SII.</p>
        </header>
${selectorDeAnio(periodo)}        <p class="inicio-periodo"><strong>${escapar(textoDelPeriodo(periodo))}</strong> · ${escapar(cuantos(resumen.cifras.documentos, 'documento', 'documentos'))} · ${escapar(REGLA)}</p>
${faltantes(resumen)}${cifrasDelPeriodo(resumen, periodoCorto)}${fueraDeLasCifras(resumen)}        <div class="rejilla-2">
${ventasPorMes(resumen, `${periodoCorto}.`)}
${primeros({ id: 'clientes-titulo', titulo: 'Mejores clientes', ver: ['/clientes', 'Ver clientes'], items: clientes, vacia: 'No hay ventas en pesos en el período.', regla: `${periodoCorto}, por monto vendido, neto de notas de crédito.` })}
        </div>
        <div class="rejilla-2">
${primeros({ id: 'productos-titulo', titulo: 'Lo que más vende', ver: ['/productos', 'Ver productos'], items: productos, vacia: 'No hay ventas con código de producto en el período.', regla: `${periodoCorto}, por monto de las líneas de venta con código de producto.` })}
${catalogo(resumen)}
        </div>
        <section class="inicio-respaldo" aria-labelledby="respaldo-titulo">
          <h2 id="respaldo-titulo">Lo que trajo el respaldo</h2>
          <ul class="cifras">
            ${cuentasHtml}
          </ul>
        </section>
${zonaDeReinicio(config, razon)}`,
  });
}
