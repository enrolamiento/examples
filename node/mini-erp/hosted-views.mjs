// Las dos pantallas propias del modo alojado: la entrada y la lista de empresas. Las del ERP son las de
// views.mjs, sin cambios. Todo lo que no es fijo pasa por escapar().

import { escapar } from './views.mjs';

function pagina(config, titulo, cuerpo, scripts = []) {
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <title>${escapar(titulo)} · ${escapar(config.marca.nombre)}</title>
    <link rel="stylesheet" href="/public/app.css">
    <link rel="stylesheet" href="/marca.css">
  </head>
  <body>
    <main class="contenido">
${cuerpo}
    </main>
${scripts.map((src) => `    <script src="${escapar(src)}"></script>`).join('\n')}
  </body>
</html>
`;
}

export function paginaEntrar(config) {
  return pagina(
    config,
    'Entrando',
    `      <h1>${escapar(config.marca.nombre)}</h1>
      <p role="status" aria-live="polite" data-entrar-estado>Abriendo la demostración…</p>`,
    ['/public/entrar.js'],
  );
}

export function paginaSinSesion(config) {
  return pagina(
    config,
    'Entre desde el portal',
    `      <h1>${escapar(config.marca.nombre)}</h1>
      <p>Para usar la demostración, entre desde el portal de Enrolamiento: Portabilidad › En vivo.</p>`,
  );
}

const ROTULO = { confirmada: 'En certificación', reservada: 'Lugar reservado' };

// estado: { maximo, quedan, empresas } de la API, o null si no se pudo leer. locales: los RUT que este ERP
// ya tiene. aviso: un texto para mostrar arriba, o null.
export function paginaEmpresas(config, { estado, locales, actual, aviso = null }) {
  const ruts = [...new Set([...(estado?.empresas ?? []).map((e) => e.rut), ...locales])];
  const estadoDe = new Map((estado?.empresas ?? []).map((e) => [e.rut, e.estado]));
  const filas = ruts
    .map(
      (rut) => `        <li>
          <form method="post" action="/empresas">
            <input type="hidden" name="rut" value="${escapar(rut)}">
            <button type="submit"${rut === actual ? ' aria-current="true"' : ''}>${escapar(rut)}</button>
            <span>${escapar(ROTULO[estadoDe.get(rut)] ?? 'En este ERP')}</span>
          </form>
        </li>`,
    )
    .join('\n');
  const quedan = estado === null ? null : estado.quedan;
  return pagina(
    config,
    'Empresas',
    `      <h1>Empresas de la prueba</h1>
${aviso === null ? '' : `      <p role="alert">${escapar(aviso)}</p>\n`}${
      estado === null
        ? '      <p>No pudimos leer el estado de su prueba. Las empresas que ya trajo siguen acá.</p>'
        : `      <p>${escapar(String(estado.maximo - estado.quedan))} de ${escapar(String(estado.maximo))} empresas usadas.</p>`
    }
${ruts.length === 0 ? '      <p>Todavía no trajo ninguna empresa.</p>' : `      <ul>\n${filas}\n      </ul>`}
${
  quedan === 0
    ? '      <p>Ya usó las empresas de la prueba. Puede seguir con las que ya empezó.</p>'
    : `      <form method="post" action="/empresas">
        <label for="rut">RUT de la empresa que quiere traer</label>
        <input id="rut" name="rut" inputmode="text" autocomplete="off" required pattern="[0-9]{7,8}-[0-9Kk]" placeholder="12345678-5">
        <button type="submit">Traer esta empresa</button>
      </form>`
}
      <form method="post" action="/salir"><button type="submit">Salir</button></form>`,
  );
}
