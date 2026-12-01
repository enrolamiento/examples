// La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado están.
// Es una lectura: no cambia nada y se puede repetir sin riesgo. No necesita ningún RUT.
//
//   node --env-file=.env quickstart/check-account.mjs

import Enrolamiento, { ErrorDeApi, ErrorDeAutenticacion, ErrorDeConfiguracion, ErrorDeLimite } from 'enrolamiento';

// Lee ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY del entorno. ENROLAMIENTO_URL, opcional, cambia
// la dirección de la API; por omisión, https://api.enrolamiento.cl.
const enrolamiento = new Enrolamiento(process.env.ENROLAMIENTO_URL ? { urlBase: process.env.ENROLAMIENTO_URL } : {});

try {
  const estadisticas = await enrolamiento.certificaciones.v1.stats({});
  if (!estadisticas.Total) {
    // Una cuenta nueva responde 200 con Total 0: la credencial funciona.
    console.log('Su cuenta todavía no tiene certificaciones. La credencial funciona.');
  } else {
    console.log(`Certificaciones: ${estadisticas.Total}`);
    const porEstado = Object.entries(estadisticas.PorEstado ?? {});
    const ancho = Math.max(...porEstado.map(([estado]) => estado.length)) + 1;
    for (const [estado, cantidad] of porEstado) {
      console.log(`  ${`${estado}:`.padEnd(ancho)} ${cantidad}`);
    }
  }
} catch (error) {
  if (error instanceof ErrorDeConfiguracion) {
    // Faltan las credenciales, o un parámetro tiene otra forma: no se envió nada.
    console.error(error.message);
    process.exit(2);
  }
  if (error instanceof ErrorDeAutenticacion) {
    console.error('401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.');
  } else if (error instanceof ErrorDeLimite) {
    console.error('409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.');
  } else if (error instanceof ErrorDeApi) {
    // Decida por el código, nunca por el status: los rechazos de negocio llegan como HTTP 500.
    console.error(`HTTP ${error.status}, código ${error.codigo}, reintentable ${error.reintentable}: ${error.mensaje}`);
  } else {
    // Sin respuesta de la API: falla de red o tiempo agotado.
    console.error(`${error.name}: ${error.message}`);
  }
  process.exit(1);
}
