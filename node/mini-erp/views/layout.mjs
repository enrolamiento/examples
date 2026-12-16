// Lo común a todas las pantallas: el marco con el menú, el escape y el formato de montos y fechas.
//
// Todo valor que se interpola pasa por `escapar`: el nombre de la marca sale del .env y los datos salen
// del respaldo de la empresa, que arma un tercero. Sin escapar se interpolan solo literales, números, y
// trozos de HTML armados por una función de views/: una llamada a ella, o una variable o un parámetro cuyo
// nombre termina en Html (filasHtml, cuerpoHtml). La guarda G8 (escape.test.mjs) lo exige de cada ${…}.
//
// Las páginas no traen scripts ni estilos en línea: la política de seguridad (CSP) de app.mjs no los
// deja correr. La marca llega al CSS por /marca.css y al script del recorrido por atributos data-.

export function escapar(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Las variables CSS de la marca. El color ya viene validado como #RRGGBB por config.mjs.
export function hojaDeMarca(marca) {
  return `:root {\n  --marca: ${marca.color};\n  --marca-texto: ${marca.textoSobreColor};\n}\n`;
}

// El menú, en grupos. `conteo` es la clave de `conteos` que se muestra al lado, si viene.
// Los íconos del menú: trazos de 24×24, decorativos (el nombre de la sección está al lado). Dibujados para
// este ejemplo, con el grosor y las puntas redondeadas del sistema de shadcn.
const ICONOS = {
  inicio: '<path d="M3 11 12 4l9 7"></path><path d="M5 10v10h14V10"></path><path d="M10 20v-6h4v6"></path>',
  productos: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"></path><path d="M3 7.5 12 12l9-4.5M12 12v9"></path>',
  clientes: '<circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"></path><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"></path>',
  proveedores: '<path d="M3 21V10l6 3v-3l6 3V5l6-2v18z"></path><path d="M3 21h18M17 9v.01M17 13v.01M17 17v.01"></path>',
  ventas: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"></path><path d="M9 8h6M9 12h6M9 16h3"></path>',
  compras: '<circle cx="9" cy="20" r="1.3"></circle><circle cx="18" cy="20" r="1.3"></circle><path d="M2.5 4H5l2.3 11h11.2l2-8H6.2"></path>',
  guias: '<path d="M2.5 6h11v10h-11z"></path><path d="M13.5 9.5h4l3 3.5v3h-7"></path><circle cx="6.5" cy="17.5" r="1.8"></circle><circle cx="17" cy="17.5" r="1.8"></circle>',
  activar: '<path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"></path><path d="M14 2v5h5"></path><path d="m8.5 14.5 2.5 2.5 4.5-4.5"></path>',
  cambiar: '<path d="M4 8h15"></path><path d="m15 4 4 4-4 4"></path><path d="M20 16H5"></path><path d="m9 12-4 4 4 4"></path>',
  configuracion: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"></path><circle cx="15" cy="7" r="2"></circle><circle cx="9" cy="17" r="2"></circle>',
};

const iconoDelMenu = (nombre) =>
  ICONOS[nombre] ? `<svg class="menu-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONOS[nombre]}</svg>` : '';

const SECCIONES = [
  { ruta: '/', nombre: 'Inicio', icono: 'inicio' },
  // La activación, con el widget de Enrolamiento. Sin datos, el inicio ya la muestra; con datos, acá se ve en qué
  // quedó. Va arriba y a la vista: es lo que hace quien recién contrata el ERP.
  { ruta: '/recorrido', nombre: 'Facturación electrónica', icono: 'activar' },
  {
    grupo: 'Maestros',
    secciones: [
      { ruta: '/productos', nombre: 'Productos', conteo: 'productos', icono: 'productos' },
      { ruta: '/clientes', nombre: 'Clientes', conteo: 'clientes', icono: 'clientes' },
      { ruta: '/proveedores', nombre: 'Proveedores', conteo: 'proveedores', icono: 'proveedores' },
    ],
  },
  {
    grupo: 'Libros',
    secciones: [
      { ruta: '/ventas', nombre: 'Ventas', conteo: 'ventas', icono: 'ventas' },
      { ruta: '/compras', nombre: 'Compras', conteo: 'compras', icono: 'compras' },
      { ruta: '/guias', nombre: 'Guías de despacho', conteo: 'guias', icono: 'guias' },
    ],
  },
  // Configuración, al final y aparte: no es la operación.
  { ruta: '/configuracion', nombre: 'Configuración', aparte: true, icono: 'configuracion' },
];

// Montos y fechas como se leen en Chile. Devuelven texto: se escapan al interpolar, como todo.
export function monto(valor, moneda = 'CLP') {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return '—';
  const signo = valor < 0 ? '-' : '';
  if (moneda && moneda !== 'CLP') return `${moneda} ${signo}${numero(Math.abs(valor))}`;
  return `${signo}$${numero(Math.abs(valor))}`;
}

// Punto para los miles y coma para los decimales, hasta cuatro y sin ceros de más. A mano, no con
// Intl: así no depende de los datos de idioma con que se compiló Node.
export function numero(valor) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return '—';
  const absoluto = Math.abs(valor);
  // Desde 1e21, toFixed escribe en notación exponencial («1e+21»). A esa escala un número de JavaScript ya
  // es entero, y BigInt da todas sus cifras.
  const [entero, decimales = ''] = absoluto >= 1e21 ? [BigInt(absoluto).toString()] : absoluto.toFixed(4).split('.');
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraccion = decimales.replace(/0+$/, '');
  return `${valor < 0 ? '-' : ''}${conMiles}${fraccion ? `,${fraccion}` : ''}`;
}

// AAAA-MM-DD, como viene en el respaldo, a dd-mm-aaaa. Otra cosa se muestra tal cual.
export function fecha(valor) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof valor === 'string' ? valor : '');
  if (partes) return `${partes[3]}-${partes[2]}-${partes[1]}`;
  return valor ? String(valor) : '—';
}

// Un enlace del menú. Con `conteos`, al lado va cuántos hay; para un lector de pantalla se lee
// «Ventas, 20».
function enlaceDelMenu(seccion, actual, conteos) {
  const cuentaHtml = seccion.conteo && typeof conteos?.[seccion.conteo] === 'number'
    ? `<span class="menu-cuenta"><span class="solo-lectores">, </span>${escapar(numero(conteos[seccion.conteo]))}</span>`
    : '';
  const esLaActual = seccion.ruta === actual || (seccion.tambien ?? []).includes(actual);
  return `<li${seccion.aparte ? ' class="menu-aparte"' : ''}><a href="${escapar(seccion.ruta)}"${esLaActual ? ' aria-current="page"' : ''}>${iconoDelMenu(seccion.icono)}<span class="menu-texto">${escapar(seccion.nombre)}</span>${cuentaHtml}</a></li>`;
}

// Quien aloja este ERP para varias empresas pasa en `config.cambiarDeEmpresa` la ruta donde se elige otra: va al pie
// del menú, junto a Configuración. En una máquina hay una sola empresa, no viene y el menú no la muestra.
function seccionesDe(config) {
  if (!config.cambiarDeEmpresa) return SECCIONES;
  return SECCIONES.flatMap((s) =>
    s.aparte ? [{ ruta: config.cambiarDeEmpresa, nombre: 'Cambiar de empresa', aparte: true, icono: 'cambiar' }, { ...s, aparte: false }] : [s],
  );
}

function menuDe(config, actual, conteos) {
  return seccionesDe(config).map((s, i) => {
    if (!s.grupo) return enlaceDelMenu(s, actual, conteos);
    const id = `menu-grupo-${i}`;
    return `<li class="menu-seccion">
              <span class="menu-grupo" id="${escapar(id)}">${escapar(s.grupo)}</span>
              <ul class="menu" aria-labelledby="${escapar(id)}">
                ${s.secciones.map((sub) => enlaceDelMenu(sub, actual, conteos)).join('\n                ')}
              </ul>
            </li>`;
  }).join('\n            ');
}

// Las migas: [{ texto, href? }]. La última, sin enlace, es la página en que se está.
function migasDe(migas) {
  if (!Array.isArray(migas) || migas.length === 0) return '';
  const itemsHtml = migas.map((m) =>
    m.href ? `<li><a href="${escapar(m.href)}">${escapar(m.texto)}</a></li>` : `<li aria-current="page">${escapar(m.texto)}</li>`,
  );
  return `        <nav class="migas" aria-label="Ruta">
          <ol>
            ${itemsHtml.join('\n            ')}
          </ol>
        </nav>
`;
}

// El marco de toda página: el menú, el buscador del encabezado y el contenido.
//   conteos: { ventas, compras, clientes, proveedores, productos } o null; el menú los muestra si vienen.
//   migas: [{ texto, href? }] o null. scripts: rutas de /public/… u otro script permitido por la CSP.
//
// Sin JavaScript todo funciona: el buscador es un formulario GET a /buscar, y el menú del teléfono se
// pliega con <details>. ui.js (con defer) solo los mejora.
export function pagina(config, { titulo, actual, cuerpo: cuerpoHtml, scripts = [], conteos = null, migas = null }) {
  const { marca } = config;
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapar(titulo)} · ${escapar(marca.nombre)}</title>
    <link rel="stylesheet" href="/public/app.css">
    <link rel="stylesheet" href="/marca.css">
    <script src="/public/ui.js" defer></script>
  </head>
  <body data-marca-nombre="${escapar(marca.nombre)}" data-marca-color="${escapar(marca.color)}">
    <a class="saltar" href="#contenido">Saltar al contenido</a>
    <div class="marco">
      <aside class="lateral">
        <div class="lateral-cabeza">
          <a class="marca" href="/">
            <span class="marca-sello" aria-hidden="true">${escapar(Array.from(marca.nombre)[0].toUpperCase())}</span>
            <span class="marca-nombre">${escapar(marca.nombre)}</span>
            <span class="insignia marca-demo">Demo</span>
          </a>
          <details class="menu-plegable">
            <summary>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>
              <span>Menú</span>
            </summary>
          </details>
        </div>
        <nav class="navegacion" aria-label="Secciones">
          <ul class="menu">
            ${menuDe(config, actual, conteos)}
          </ul>
        </nav>
      </aside>
      <div class="columna">
        <header class="barra">
          <form class="buscador" role="search" action="/buscar" method="get" data-buscador>
            <label class="solo-lectores" for="q">Buscar</label>
            <svg class="buscador-icono" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"></circle><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>
            <input id="q" name="q" type="search" placeholder="Busca un cliente, un proveedor, un RUT, un folio o un producto" autocomplete="off" enterkeyhint="search">
            <kbd aria-hidden="true">⌘K</kbd>
          </form>
        </header>
        <main id="contenido" class="contenido" tabindex="-1">
${migasDe(migas)}${cuerpoHtml}
        </main>
      </div>
    </div>
${scripts.map((src) => `    <script src="${escapar(src)}"></script>`).join('\n')}
  </body>
</html>
`;
}

// La tabla de una lista. `columnas`: [{ titulo, numerica }]; `filasHtml`: el HTML de cada <tr>. La caja
// se desplaza sola (a lo ancho en un teléfono, a lo alto con el encabezado fijo): la página no se corre.
export function tabla(columnas, filasHtml, vacia) {
  if (filasHtml.length === 0) return `        <p class="tarjeta tabla-vacia">${escapar(vacia)}</p>`;
  const encabezadosHtml = columnas
    .map((c) => `<th scope="col"${c.numerica ? ' class="num"' : ''}>${escapar(c.titulo)}</th>`)
    .join('');
  return `        <div class="tarjeta tabla-caja">
          <table class="tabla">
            <thead><tr>${encabezadosHtml}</tr></thead>
            <tbody>
              ${filasHtml.join('\n              ')}
            </tbody>
          </table>
        </div>`;
}

export function encabezadoDeLista(titulo, entrada) {
  return `        <header class="encabezado">
          <h1>${escapar(titulo)}</h1>
          <p class="entrada">${escapar(entrada)}</p>
        </header>`;
}

// Una cantidad con su palabra: «1 producto», «12 productos».
// La dirección de un documento: la ruta de su libro y su id, codificado. Hoy un id solo trae dígitos, un
// guion, una K y guiones bajos ({RUT}_{TIPO}_{FOLIO}), pero el enlace no depende de que siga siendo así.
export const hrefDeDocumento = (ruta, id) => `${ruta}/${encodeURIComponent(String(id))}`;

export const cuantos = (n, singular, plural) => `${numero(n)} ${n === 1 ? singular : plural}`;
