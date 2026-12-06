<?php

// Pruebe el SDK sin cuenta: la misma primera llamada que check-account.php, contra el sandbox público.
// El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve
// ninguna cuenta real. No necesita variables de entorno.
//
//   php quickstart/try-sandbox.php

declare(strict_types=1);

namespace TrySandbox;

use Enrolamiento\ClienteEnrolamiento;
use Enrolamiento\ErrorDeApi;
use Enrolamiento\ErrorDeConexion;

require_once __DIR__ . '/../vendor/autoload.php';

/** @return array<string,mixed> */
function opciones(): array
{
    return [
        'urlBase' => ClienteEnrolamiento::URL_DEL_SANDBOX,
        'usuario' => '11111111-1',
        'apikey' => 'cualquiera',
    ];
}

/**
 * Separado del arranque para que las pruebas le pasen un cliente con una API falsa. Devuelve el código de salida.
 *
 * @param resource $salida
 * @param resource $errores
 */
function ejecutar(ClienteEnrolamiento $enrolamiento, $salida, $errores): int
{
    try {
        $estadisticas = $enrolamiento->certificaciones->v1->stats();
        fwrite($salida, sprintf("El sandbox respondió 200: %d certificaciones de ejemplo.\n", $estadisticas['Total'] ?? 0));
        fwrite($salida, "Con su cuenta, la misma llamada está en quickstart/check-account.php.\n");

        return 0;
    } catch (ErrorDeApi $error) {
        if ($error->status === 429) {
            // El sandbox acepta 5 llamadas por segundo, compartidas entre todos los que lo prueban.
            fwrite($errores, "429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.\n");
        } else {
            fwrite($errores, sprintf("HTTP %d, código %s: %s\n", $error->status, $error->codigo ?? '-', $error->mensaje));
        }
    } catch (ErrorDeConexion $error) {
        // Sin respuesta del sandbox: falla de red o tiempo agotado.
        fwrite($errores, sprintf("%s: %s\n", (new \ReflectionClass($error))->getShortName(), $error->getMessage()));
    }

    return 1;
}

// Solo al correr este archivo: las pruebas lo cargan para llamar a ejecutar().
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    exit(ejecutar(new ClienteEnrolamiento(opciones()), STDOUT, STDERR));
}
