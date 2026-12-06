<?php

// La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado están.
// Es una lectura: no cambia nada y se puede repetir sin riesgo. No necesita ningún RUT.
//
//   php quickstart/check-account.php

declare(strict_types=1);

namespace CheckAccount;

use Enrolamiento\ClienteEnrolamiento;
use Enrolamiento\ErrorDeApi;
use Enrolamiento\ErrorDeAutenticacion;
use Enrolamiento\ErrorDeConexion;
use Enrolamiento\ErrorDeConfiguracion;
use Enrolamiento\ErrorDeLimite;

require_once __DIR__ . '/../vendor/autoload.php';

/**
 * Sin `usuario` ni `apikey`: el cliente los lee de ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY en cada pedido.
 * ENROLAMIENTO_URL, opcional, cambia la dirección de la API; por omisión, https://api.enrolamiento.cl.
 *
 * @return array<string,mixed>
 */
function opciones(): array
{
    $url = getenv('ENROLAMIENTO_URL');

    return is_string($url) && $url !== '' ? ['urlBase' => $url] : [];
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
        $total = $estadisticas['Total'] ?? 0;
        if ($total === 0) {
            // Una cuenta nueva responde 200 con Total 0: la credencial funciona.
            fwrite($salida, "Su cuenta todavía no tiene certificaciones. La credencial funciona.\n");
        } else {
            fwrite($salida, "Certificaciones: {$total}\n");
            $porEstado = $estadisticas['PorEstado'] ?? [];
            $ancho = 0;
            foreach (array_keys($porEstado) as $estado) {
                $ancho = max($ancho, strlen($estado . ':'));
            }
            foreach ($porEstado as $estado => $cantidad) {
                fwrite($salida, sprintf("  %s %d\n", str_pad($estado . ':', $ancho), $cantidad));
            }
        }

        return 0;
    } catch (ErrorDeConfiguracion $error) {
        // Faltan las credenciales, o un parámetro tiene otra forma: no se envió nada.
        fwrite($errores, $error->getMessage() . "\n");

        return 2;
    } catch (ErrorDeAutenticacion) {
        fwrite($errores, "401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.\n");
    } catch (ErrorDeLimite) {
        fwrite($errores, "409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.\n");
    } catch (ErrorDeApi $error) {
        // Decida por el código, nunca por el status: los rechazos de negocio llegan como HTTP 500.
        fwrite($errores, sprintf(
            "HTTP %d, código %s, reintentable %s: %s\n",
            $error->status,
            $error->codigo ?? '-',
            $error->reintentable ?? '-',
            $error->mensaje,
        ));
    } catch (ErrorDeConexion $error) {
        // Sin respuesta de la API: falla de red o tiempo agotado.
        fwrite($errores, sprintf("%s: %s\n", (new \ReflectionClass($error))->getShortName(), $error->getMessage()));
    }

    return 1;
}

// Solo al correr este archivo: las pruebas lo cargan para llamar a ejecutar().
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    exit(ejecutar(new ClienteEnrolamiento(opciones()), STDOUT, STDERR));
}
