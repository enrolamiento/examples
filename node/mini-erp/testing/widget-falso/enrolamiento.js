// El cargador del widget falso: deja la función global `Enrolamiento`, como el script de verdad. Monta un
// iframe del origen de este script y le pasa a la página los eventos que el iframe le manda. Solo acepta
// mensajes de ese iframe y de ese origen, y le escribe solo a ese origen.
(function () {
  'use strict';
  const ORIGEN = new URL(document.currentScript.src).origin;

  window.Enrolamiento = function () {
    return {
      portabilidad(opciones) {
        let secreto = opciones && opciones.clientSecret;
        const apariencia = opciones && opciones.appearance;
        const oyentes = {};
        let iframe = null;

        const emitir = (tipo, datos) => {
          for (const oyente of oyentes[tipo] || []) oyente(datos);
        };
        const enviar = (mensaje) => {
          if (iframe && iframe.contentWindow) iframe.contentWindow.postMessage(mensaje, ORIGEN);
        };
        const alRecibir = (evento) => {
          if (!iframe || evento.source !== iframe.contentWindow || evento.origin !== ORIGEN) return;
          const mensaje = evento.data;
          if (!mensaje || typeof mensaje.tipo !== 'string') return;
          if (mensaje.tipo === 'listo') {
            enviar({ tipo: 'iniciar', clientSecret: secreto, appearance: apariencia });
            return;
          }
          emitir(mensaje.tipo, Object.assign({ tipo: mensaje.tipo }, mensaje.datos || {}));
        };

        const portabilidad = {
          mount(destino) {
            const contenedor = typeof destino === 'string' ? document.querySelector(destino) : destino;
            if (!contenedor) throw new Error('widget falso: no existe el contenedor ' + String(destino));
            portabilidad.unmount();
            const marco = document.createElement('iframe');
            marco.setAttribute('title', 'Portabilidad');
            // Por CSSOM, como el de verdad: la CSP de la página no deja atributos style.
            marco.style.border = '0';
            marco.style.width = '100%';
            marco.style.height = '360px';
            marco.style.display = 'block';
            marco.src = ORIGEN + '/v1/marco#origen=' + encodeURIComponent(location.origin);
            iframe = marco;
            window.addEventListener('message', alRecibir);
            contenedor.appendChild(marco);
          },
          unmount() {
            if (!iframe) return;
            window.removeEventListener('message', alRecibir);
            iframe.remove();
            iframe = null;
          },
          update(cambios) {
            if (cambios && typeof cambios.clientSecret === 'string') {
              secreto = cambios.clientSecret;
              enviar({ tipo: 'secreto', clientSecret: secreto });
            }
          },
          on(evento, oyente) {
            (oyentes[evento] = oyentes[evento] || []).push(oyente);
          },
        };
        return portabilidad;
      },
    };
  };
})();
