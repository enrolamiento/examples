// Pruebe el SDK sin cuenta: la misma primera llamada que check-account.mjs, contra el sandbox público.
// El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve
// ninguna cuenta real. No necesita .env.
//
//   node quickstart/try-sandbox.mjs

import Enrolamiento, { ErrorDeApi, URL_DEL_SANDBOX } from 'enrolamiento';

// ENROLAMIENTO_URL solo existe para las pruebas de este repositorio: déjela vacía.
const enrolamiento = new Enrolamiento({
  urlBase: process.env.ENROLAMIENTO_URL || URL_DEL_SANDBOX,
  usuario: '11111111-1',
  apikey: 'cualquiera',
});

try {
  const estadisticas = await enrolamiento.certificaciones.v1.stats({});
  console.log(`El sandbox respondió 200: ${estadisticas.Total} certificaciones de ejemplo.`);
  console.log('Con su cuenta, la misma llamada está en quickstart/check-account.mjs.');
} catch (error) {
  if (error instanceof ErrorDeApi && error.status === 429) {
    // El sandbox acepta 5 llamadas por segundo, compartidas entre todos los que lo prueban.
    console.error('429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.');
  } else if (error instanceof ErrorDeApi) {
    console.error(`HTTP ${error.status}, código ${error.codigo}: ${error.mensaje}`);
  } else {
    // Sin respuesta del sandbox: falla de red o tiempo agotado.
    console.error(`${error.name}: ${error.message}`);
  }
  process.exit(1);
}
