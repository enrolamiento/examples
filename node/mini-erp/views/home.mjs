// El inicio: sin datos, la invitación a traer la empresa; con datos, el resumen.

import { escapar, numero, pagina } from './layout.mjs';

// Lo que muestra el inicio con datos, en este orden.
const CIFRAS = [
  { clave: 'productos', ruta: '/productos', rotulo: 'Productos y servicios' },
  { clave: 'clientes', ruta: '/clientes', rotulo: 'Clientes' },
  { clave: 'proveedores', ruta: '/proveedores', rotulo: 'Proveedores' },
  { clave: 'ventas', ruta: '/ventas', rotulo: 'Ventas' },
  { clave: 'compras', ruta: '/compras', rotulo: 'Compras' },
];

// Inicio. Sin datos, la invitación a traer la empresa. Con datos, el resumen de almacen.resumen():
// la empresa, cuántos hay de cada cosa y el acceso a cada lista.
export function paginaInicio(config, resumen = null) {
  if (resumen?.empresa) return paginaInicioConDatos(config, resumen);
  const nombre = escapar(config.marca.nombre);
  return pagina(config, {
    titulo: 'Inicio',
    actual: '/',
    cuerpo: `        <section class="vacio">
          <svg class="vacio-icono" viewBox="0 0 48 48" aria-hidden="true">
            <rect x="6" y="10" width="36" height="30" rx="4" fill="none" stroke="currentColor" stroke-width="2.5"></rect>
            <path d="M6 18h36M16 27h16M16 33h10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></path>
          </svg>
          <h1>Trae tu empresa desde el facturador gratuito</h1>
          <p class="entrada">La empresa certifica su facturación electrónica sin salir de ${nombre}. Al terminar, el respaldo
            del facturador gratuito del SII llega solo, con todo lo que la empresa ya tenía.</p>
          <ul class="vacio-lista">
            <li>Productos</li>
            <li>Clientes</li>
            <li>Proveedores</li>
            <li>Ventas</li>
            <li>Compras</li>
          </ul>
          <a class="boton boton-primario" href="/recorrido">Traer mi empresa</a>
        </section>`,
  });
}

function paginaInicioConDatos(config, resumen) {
  const cifras = CIFRAS.map(
    (c) => `<li>
            <a class="cifra" href="${escapar(c.ruta)}">
              <span class="cifra-numero">${escapar(numero(resumen[c.clave]))}</span>
              <span class="cifra-rotulo">${escapar(c.rotulo)}</span>
            </a>
          </li>`,
  ).join('\n          ');
  return pagina(config, {
    titulo: 'Inicio',
    actual: '/',
    cuerpo: `        <header class="encabezado">
          <p class="sobretitulo">Empresa</p>
          <h1>${escapar(resumen.empresa.razon_social)}</h1>
          <p class="entrada">RUT ${escapar(resumen.empresa.rut)} · Datos traídos del respaldo del facturador gratuito del SII.</p>
        </header>
        <ul class="cifras">
          ${cifras}
        </ul>
        <section class="tarjeta zona-reinicio">
          <div>
            <h2>Empezar de nuevo</h2>
            <p>Borra los datos importados y deja ${escapar(config.marca.nombre)} como recién instalado, para repetir la demo.</p>
          </div>
          <form method="post" action="/reiniciar">
            <button class="boton boton-peligro" type="submit">Borrar los datos</button>
          </form>
        </section>`,
  });
}
