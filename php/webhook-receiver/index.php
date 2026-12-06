<?php

// Receptor de webhooks de Enrolamiento: verifica la firma, deduplica y responde rápido.
//
//   php -d display_errors=0 -d log_errors=1 -S 127.0.0.1:3000 webhook-receiver/index.php
//
// PHP sin framework: este archivo atiende cada pedido que llega al servidor de `php -S`, en cualquier ruta. En
// producción, sírvalo con PHP-FPM o con el servidor que ya usa; `php -S` es para desarrollo. display_errors=0 deja
// las advertencias de PHP (por ejemplo, la de un cuerpo mayor que post_max_size) fuera de la respuesta, donde
// mostrarían rutas del servidor; log_errors=1 las manda a la terminal.
//
// Enrolamiento solo entrega a direcciones https públicas con un certificado válido:
// publique este servidor detrás de su proxy o de un túnel https para recibir avisos reales.

declare(strict_types=1);

namespace WebhookReceiver;

use Enrolamiento\EnrolamientoError;
use Enrolamiento\ErrorDeFirma;
use Enrolamiento\Webhooks;

require_once __DIR__ . '/../vendor/autoload.php';

const TOPE_BYTES = 64 * 1024; // un aviso pesa menos de 1 KB

/**
 * Los avisos ya vistos. Un aviso puede llegar más de una vez, con el mismo `id`.
 *
 * PHP arranca cada pedido desde cero, con `php -S` y con PHP-FPM: un arreglo en memoria no llega al pedido siguiente.
 * Este ejemplo anota cada `id` como un archivo vacío en una carpeta temporal, que crece en un archivo por aviso y
 * nadie limpia. En producción, guarde los identificadores en una tabla de su base de datos, con un índice único, y
 * borre los viejos con una tarea periódica.
 */
final class AvisosVistos
{
    public function __construct(private readonly string $carpeta)
    {
    }

    /** `true` la primera vez que ve el `id`; `false` si ya lo vio. */
    public function primeraVez(string $id): bool
    {
        if (!is_dir($this->carpeta) && !@mkdir($this->carpeta, 0700, true) && !is_dir($this->carpeta)) {
            throw new \RuntimeException('no se pudo crear la carpeta de avisos vistos');
        }
        // El modo 'x' crea el archivo solo si no existe, en un paso: dos entregas a la vez no pasan las dos.
        $archivo = @fopen($this->carpeta . '/' . hash('sha256', $id), 'x');
        if ($archivo === false) {
            if (file_exists($this->carpeta . '/' . hash('sha256', $id))) {
                return false;
            }
            throw new \RuntimeException('no se pudo anotar el aviso como visto');
        }
        fclose($archivo);

        return true;
    }
}

/**
 * Decide la respuesta a un pedido. Devuelve el status y, cuando es 204, el evento verificado.
 *
 * @param array<mixed> $cabeceras
 * @param callable(string): void $registrar
 *
 * @return array{0: int, 1: array<string,mixed>|null}
 */
function verificar(string $metodo, ?string $cuerpo, array $cabeceras, ?string $secreto, callable $registrar): array
{
    // Cualquier ruta: escriba en el portal la que quiera. Otro método que POST recibe 405.
    if ($metodo !== 'POST') {
        return [405, null];
    }
    if ($cuerpo === null) {
        return [413, null];
    }
    if ($secreto === null || $secreto === '') {
        $registrar('Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez.');

        return [500, null];
    }

    // Verifique siempre antes de procesar, y sobre el cuerpo crudo: la firma cubre los bytes exactos.
    // verificar también rechaza un aviso con más de 5 minutos de diferencia con su reloj.
    try {
        return [204, Webhooks::verificar($cuerpo, $cabeceras, ['secreto' => $secreto])];
    } catch (ErrorDeFirma) {
        return [401, null];
    } catch (EnrolamientoError $error) {
        $registrar($error->getMessage());

        return [500, null];
    }
}

/**
 * Procesa un aviso verificado, una sola vez por `id`.
 *
 * @param array<string,mixed> $evento
 * @param callable(string): void $registrar
 */
function procesarUnaVez(array $evento, AvisosVistos $vistos, callable $registrar): void
{
    // El id del aviso es el mismo en cada reintento.
    $id = texto($evento, 'id') ?? '';
    try {
        if ($vistos->primeraVez($id)) {
            procesar($evento, $registrar);
        }
    } catch (\Throwable $error) {
        $registrar("No se pudo procesar el aviso {$id}: " . $error->getMessage());
    }
}

/**
 * @param array<string,mixed> $evento
 * @param callable(string): void $registrar
 */
function procesar(array $evento, callable $registrar): void
{
    switch ($evento['evento']) {
        case 'certificacion.finalizada':
            $respaldo = is_array($evento['respaldo'] ?? null) ? texto($evento['respaldo'], 'estado') : null;
            $registrar(sprintf(
                'Certificación finalizada: %s %s %s',
                texto($evento, 'rut'),
                json_encode($evento['resolucion'] ?? null, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                $respaldo ?? 'sin respaldo',
            ));
            break;
        case 'respaldo.finalizado':
            // Con "listo", respaldo.url se descarga con su usuario y su APIKey.
            $bloque = is_array($evento['respaldo'] ?? null) ? $evento['respaldo'] : [];
            $registrar(sprintf(
                'Respaldo %s: %s %s',
                texto($bloque, 'estado'),
                texto($evento, 'rut'),
                texto($bloque, 'codigo') ?? '',
            ));
            break;
        case 'prueba':
            $registrar('Llegó el aviso de «Enviar prueba».');
            break;
        default:
            // La API puede agregar eventos: uno que este receptor no conoce se ignora, sin fallar.
            $registrar("Evento que este receptor no conoce: {$evento['evento']}");
    }
}

/**
 * El valor de texto de una clave, o `null` si falta o no es texto.
 *
 * @param array<mixed> $objeto
 */
function texto(array $objeto, string $clave): ?string
{
    return is_string($objeto[$clave] ?? null) ? $objeto[$clave] : null;
}

/**
 * Envía la respuesta ya, antes de procesar: pasados 10 segundos sin respuesta, la entrega cuenta como fallida y se
 * reintenta.
 */
function responderAntesDeProcesar(): void
{
    // Sin esto, PHP corta el script cuando Enrolamiento cierra la conexión después de recibir la respuesta.
    ignore_user_abort(true);
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request(); // PHP-FPM: cierra la conexión y el script sigue.

        return;
    }
    while (ob_get_level() > 0) {
        ob_end_flush();
    }
    flush();
}

// Al atender un pedido, con `php -S`, PHP-FPM, Apache o CGI. Desde la terminal (PHP_SAPI 'cli' o 'phpdbg') no hace
// nada: las pruebas cargan este archivo para llamar a las funciones de arriba.
if (!in_array(PHP_SAPI, ['cli', 'phpdbg'], true)) {
    // Una línea por aviso en el registro de errores de PHP: con `php -S`, la terminal, con la hora delante.
    $registrar = static function (string $linea): void {
        error_log($linea);
    };

    // El cuerpo crudo, tal como llegó. Lee un byte más que el tope para saber si lo pasa.
    $crudo = (string) file_get_contents('php://input', false, null, 0, TOPE_BYTES + 1);
    $secreto = getenv('ENROLAMIENTO_WEBHOOK_SECRETO');
    [$status, $evento] = verificar(
        $_SERVER['REQUEST_METHOD'] ?? '',
        strlen($crudo) > TOPE_BYTES ? null : $crudo,
        // Si su servidor no tiene getallheaders(), $_SERVER también sirve.
        function_exists('getallheaders') ? getallheaders() : $_SERVER,
        is_string($secreto) ? $secreto : null,
        $registrar,
    );
    if ($status === 405) {
        header('Allow: POST');
    }
    http_response_code($status);

    if ($evento !== null) {
        // Cualquier 2xx cuenta como entregado. Responda primero y procese después.
        responderAntesDeProcesar();
        // Una carpeta por copia del receptor, para que dos proyectos en la misma máquina no compartan avisos vistos.
        $carpeta = sys_get_temp_dir() . '/enrolamiento-avisos-vistos-' . substr(hash('sha256', __DIR__), 0, 12);
        procesarUnaVez($evento, new AvisosVistos($carpeta), $registrar);
    }
}
