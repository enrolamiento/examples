<?php

declare(strict_types=1);

namespace Examples\Tests;

use Enrolamiento\Webhooks;
use PHPUnit\Framework\TestCase;

/**
 * webhook-receiver/index.php servido por `php -S`, como en el README: lee el cuerpo crudo de php://input y las
 * cabeceras de getallheaders(), responde antes de procesar y registra en la terminal del servidor. Solo usa
 * 127.0.0.1, en un puerto libre.
 */
final class WebhookReceiverServerTest extends TestCase
{
    private const SECRETO = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    /** @var resource|null */
    private static $servidor = null;
    private static string $destino;
    private static string $carpeta;
    private static string $registro;

    public static function setUpBeforeClass(): void
    {
        // Una carpeta temporal propia (TMPDIR) para los avisos vistos y para la salida del servidor.
        self::$carpeta = sys_get_temp_dir() . '/receptor-' . bin2hex(random_bytes(8));
        mkdir(self::$carpeta);
        self::$registro = self::$carpeta . '/servidor.log';

        $libre = stream_socket_server('tcp://127.0.0.1:0');
        self::assertNotFalse($libre);
        $direccion = (string) stream_socket_get_name($libre, false);
        fclose($libre);
        self::$destino = 'http://' . $direccion;

        $entorno = getenv();
        $entorno['ENROLAMIENTO_WEBHOOK_SECRETO'] = self::SECRETO;
        $entorno['TMPDIR'] = self::$carpeta;
        $servidor = proc_open(
            [PHP_BINARY, '-d', 'display_errors=0', '-d', 'log_errors=1', '-S', $direccion, __DIR__ . '/../webhook-receiver/index.php'],
            [0 => ['pipe', 'r'], 1 => ['file', self::$registro, 'a'], 2 => ['file', self::$registro, 'a']],
            $tuberias,
            dirname(__DIR__),
            $entorno,
        );
        self::assertNotFalse($servidor);
        fclose($tuberias[0]);
        self::$servidor = $servidor;

        $limite = microtime(true) + 10;
        while (($conexion = @stream_socket_client('tcp://' . $direccion, $codigo, $mensaje, 0.2)) === false) {
            if (microtime(true) > $limite || !proc_get_status($servidor)['running']) {
                self::fail('El receptor no arrancó: ' . file_get_contents(self::$registro));
            }
            usleep(50_000);
        }
        fclose($conexion);
    }

    public static function tearDownAfterClass(): void
    {
        if (self::$servidor !== null) {
            proc_terminate(self::$servidor);
            proc_close(self::$servidor);
        }
        self::borrar(self::$carpeta);
    }

    private static function borrar(string $ruta): void
    {
        if (is_dir($ruta)) {
            foreach (scandir($ruta) ?: [] as $nombre) {
                if ($nombre !== '.' && $nombre !== '..') {
                    self::borrar($ruta . '/' . $nombre);
                }
            }
            rmdir($ruta);
        } elseif (file_exists($ruta)) {
            unlink($ruta);
        }
    }

    /**
     * @param array<string,string> $cabeceras
     *
     * @return array{0: int, 1: string} El status y las cabeceras de la respuesta.
     */
    private static function enviar(string $metodo, string $ruta, string $cuerpo = '', array $cabeceras = []): array
    {
        $curl = curl_init(self::$destino . $ruta);
        $lineas = ['Content-Type: application/json'];
        foreach ($cabeceras as $nombre => $valor) {
            $lineas[] = "{$nombre}: {$valor}";
        }
        curl_setopt_array($curl, [
            CURLOPT_CUSTOMREQUEST => $metodo,
            CURLOPT_HTTPHEADER => $lineas,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 10,
        ] + ($metodo === 'POST' ? [CURLOPT_POSTFIELDS => $cuerpo] : []));
        $respuesta = curl_exec($curl);
        self::assertIsString($respuesta, curl_error($curl));

        return [curl_getinfo($curl, CURLINFO_RESPONSE_CODE), $respuesta];
    }

    private static function aviso(string $evento = 'prueba'): string
    {
        $id = vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex(random_bytes(16)), 4));

        return json_encode(['evento' => $evento, 'id' => $id, 'fecha' => gmdate('Y-m-d\TH:i:s\Z')], JSON_THROW_ON_ERROR);
    }

    /** Espera a que el servidor registre la línea y cuenta cuántas veces aparece. */
    private static function esperarLinea(string $linea): int
    {
        $limite = microtime(true) + 5;
        do {
            $veces = substr_count((string) file_get_contents(self::$registro), $linea);
            if ($veces > 0) {
                return $veces;
            }
            usleep(50_000);
        } while (microtime(true) < $limite);

        self::fail("El receptor no registró «{$linea}»: " . file_get_contents(self::$registro));
    }

    public function testAceptaUnAvisoEnCualquierRutaYProcesaSuRepeticionUnaVez(): void
    {
        $cuerpo = self::aviso('evento.repetido');
        $firma = Webhooks::firmar($cuerpo, self::SECRETO);

        self::assertSame(204, self::enviar('POST', '/', $cuerpo, $firma)[0]);
        self::assertSame(204, self::enviar('POST', '/webhooks/enrolamiento', $cuerpo, $firma)[0]);

        // Otro aviso detrás: cuando se procesa, la repetición del primero ya pasó por el receptor.
        $otro = self::aviso('evento.siguiente');
        self::assertSame(204, self::enviar('POST', '/', $otro, Webhooks::firmar($otro, self::SECRETO))[0]);
        self::esperarLinea('Evento que este receptor no conoce: evento.siguiente');
        self::assertSame(1, self::esperarLinea('Evento que este receptor no conoce: evento.repetido'));
    }

    public function testRechazaUnaFirmaQueNoCorresponde(): void
    {
        $cuerpo = self::aviso();

        self::assertSame(401, self::enviar('POST', '/', $cuerpo, Webhooks::firmar($cuerpo, str_repeat('b', 64)))[0]);
        self::assertSame(401, self::enviar('POST', '/', $cuerpo)[0]);
    }

    public function testRechazaUnCuerpoDeMasDe64KB(): void
    {
        $cuerpo = self::aviso(str_repeat('x', 64 * 1024));

        self::assertSame(413, self::enviar('POST', '/', $cuerpo, Webhooks::firmar($cuerpo, self::SECRETO))[0]);
    }

    public function testSoloAceptaPost(): void
    {
        [$status, $respuesta] = self::enviar('GET', '/');

        self::assertSame(405, $status);
        self::assertMatchesRegularExpression('/^Allow: POST\r$/mi', $respuesta);
    }

    public function testNoSirveLosArchivosDeLaCarpeta(): void
    {
        self::assertSame(405, self::enviar('GET', '/composer.json')[0]);
    }
}
