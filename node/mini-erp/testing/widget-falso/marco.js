// El iframe del widget falso. Le escribe solo a la página que lo montó (el origen que le pasa el cargador
// en el fragmento) y solo le cree a esa página. Cada botón manda un evento, como el widget de verdad:
//   Avanzar la copia → progress (buscando, copiando 40 de 120, revisando 120 de 120)
//   Terminar         → completed
//   Avisar un error  → error (un rechazo que la empresa corrige en el widget)
//   Vencer la sesión → session_expired; la página responde con update({ clientSecret }).
(function () {
  'use strict';
  const padre = new URLSearchParams(location.hash.slice(1)).get('origen');
  const estado = document.querySelector('#estado');
  const titulo = document.querySelector('#titulo');
  const botones = [...document.querySelectorAll('button')];
  const mandar = (tipo, datos) => window.parent.postMessage({ tipo, datos }, padre);

  const AVANCES = [
    { etapa: 'buscando', listados: null, completos: null, proximo_intento: null },
    { etapa: 'copiando', listados: 120, completos: 40, proximo_intento: null },
    { etapa: 'revisando', listados: 120, completos: 120, proximo_intento: null },
  ];
  let avance = 0;

  window.addEventListener('message', (evento) => {
    if (evento.source !== window.parent || evento.origin !== padre) return;
    const mensaje = evento.data;
    if (!mensaje) return;
    if (mensaje.tipo === 'iniciar') {
      const nombre = mensaje.appearance && mensaje.appearance.nombre;
      titulo.textContent = nombre ? `Tu facturación electrónica en ${nombre}` : 'Widget de prueba';
      estado.textContent = `Sesión ${mensaje.clientSecret ? 'recibida' : 'sin secreto'}.`;
      for (const boton of botones) boton.disabled = false;
      mandar('ready');
    } else if (mensaje.tipo === 'secreto') {
      estado.textContent = 'Sesión renovada.';
    }
  });

  document.querySelector('#avanzar').addEventListener('click', () => {
    mandar('progress', { avance: AVANCES[Math.min(avance, AVANCES.length - 1)] });
    avance += 1;
  });
  document.querySelector('#terminar').addEventListener('click', () => {
    estado.textContent = 'Listo.';
    mandar('completed', { resolucion: { numero: 1, fecha: '2026-12-14' }, resumen: null });
  });
  document.querySelector('#fallar').addEventListener('click', () => {
    estado.textContent = 'El SII rechazó el certificado. Corrígelo y vuelve a intentarlo.';
    mandar('error', { codigo: 'CERTIFICADO_RECHAZADO' });
  });
  document.querySelector('#vencer').addEventListener('click', () => {
    estado.textContent = 'La sesión venció.';
    mandar('session_expired');
  });

  mandar('listo');
})();
