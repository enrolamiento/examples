// Lo común a todas las pantallas: el marco con el menú, el escape y el formato de montos y fechas.
//
// Todo valor que se interpola pasa por `escapar`: el nombre de la marca sale del .env y los datos salen
// del respaldo de la empresa, que arma un tercero. Sin escapar se interpolan solo trozos de HTML armados
// por otra función de views/.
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

const SECCIONES = [
  { ruta: '/', nombre: 'Inicio' },
  { grupo: 'Datos de la empresa' },
  { ruta: '/productos', nombre: 'Productos' },
  { ruta: '/clientes', nombre: 'Clientes' },
  { ruta: '/proveedores', nombre: 'Proveedores' },
  { ruta: '/ventas', nombre: 'Ventas' },
  { ruta: '/compras', nombre: 'Compras' },
  { grupo: 'Portabilidad' },
  { ruta: '/recorrido', nombre: 'Traer empresa' },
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
  const [entero, decimales] = Math.abs(valor).toFixed(4).split('.');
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
export function pagina(config, { titulo, actual, cuerpo, scripts = [] }) {
  const { marca } = config;
  const menu = SECCIONES.map((s) =>
    s.grupo
      ? `<li class="menu-grupo">${escapar(s.grupo)}</li>`
      : `<li><a href="${escapar(s.ruta)}"${s.ruta === actual ? ' aria-current="page"' : ''}>${escapar(s.nombre)}</a></li>`,
  ).join('\n          ');
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapar(titulo)} · ${escapar(marca.nombre)}</title>
    <link rel="stylesheet" href="/public/app.css">
    <link rel="stylesheet" href="/marca.css">
  </head>
  <body data-marca-nombre="${escapar(marca.nombre)}" data-marca-color="${escapar(marca.color)}">
    <div class="marco">
      <aside class="lateral">
        <a class="marca" href="/">
          <span class="marca-sello" aria-hidden="true">${escapar(Array.from(marca.nombre)[0].toUpperCase())}</span>
          <span class="marca-nombre">${escapar(marca.nombre)}</span>
        </a>
        <nav aria-label="Secciones">
          <ul class="menu">
          ${menu}
          </ul>
        </nav>
        <p class="lateral-pie"><span class="insignia">${config.modo === 'real' ? 'Modo real' : 'Modo prueba'}</span> Ejemplo de integración</p>
      </aside>
      <main class="contenido">
${cuerpo}
      </main>
    </div>
${scripts.map((src) => `    <script src="${escapar(src)}"></script>`).join('\n')}
  </body>
</html>
`;
}

// La tabla de una lista. `columnas`: [{ titulo, numerica }]; `filas`: el HTML de cada <tr>.
export function tabla(columnas, filas, vacia) {
  if (filas.length === 0) return `        <p class="tarjeta tabla-vacia">${escapar(vacia)}</p>`;
  const encabezados = columnas
    .map((c) => `<th scope="col"${c.numerica ? ' class="num"' : ''}>${escapar(c.titulo)}</th>`)
    .join('');
  return `        <div class="tarjeta tabla-marco">
          <table class="tabla">
            <thead><tr>${encabezados}</tr></thead>
            <tbody>
              ${filas.join('\n              ')}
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
export const cuantos = (n, singular, plural) => `${numero(n)} ${n === 1 ? singular : plural}`;
