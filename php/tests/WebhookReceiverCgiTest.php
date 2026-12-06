<?php

declare(strict_types=1);

namespace Examples\Tests;

use Enrolamiento\Webhooks;
use PHPUnit\Framework\TestCase;

/**
 * webhook-receiver/index.php con otro SAPI que `php -S`: php-cgi, como lo llamaría Apache o un servidor CGI. El
 * receptor tiene que atender el pedido también ahí; si no, respondería 200 sin verificar y el aviso se perdería. Se
 * salta si php-cgi no está junto a PHP ni en el PATH, salvo con ENROLAMIENTO_EXIGIR_PHP_CGI=1 (la CI): ahí falla.
 */
final class WebhookReceiverCgiTest extends TestCase
{
    private const SECRETO = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    private string $carpeta;

    protected function setUp(): void
    {
        $this->carpeta = sys_get_temp_dir() . '/receptor-cgi-' . bin2hex(random_bytes(8));
        mkdir($this->carpeta);
    }

    protected function tearDown(): void
    {
        self::borrar($this->carpeta);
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
     * php-cgi de la misma versión que el PHP que corre las pruebas: primero `php-cgi8.4` junto a PHP (así lo instalan
     * los paquetes de Debian y Ubuntu), después `php-cgi` junto a PHP y al final el primero del PATH.
     */
    private static function phpCgi(): ?string
    {
        $extension = PHP_OS_FAMILY === 'Windows' ? '.exe' : '';
        $junto = dirname(PHP_BINARY) . DIRECTORY_SEPARATOR;
        $candidatos = [
            $junto . 'php-cgi' . PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . $extension,
            $junto . 'php-cgi' . $extension,
        ];
        foreach (explode(PATH_SEPARATOR, (string) getenv('PATH')) as $carpeta) {
            if ($carpeta !== '') {
                $candidatos[] = $carpeta . DIRECTORY_SEPARATOR . 'php-cgi' . $extension;
            }
        }
        foreach ($candidatos as $candidato) {
            if (is_file($candidato) && is_executable($candidato)) {
                return $candidato;
            }
        }

        return null;
    }

    /**
     * Un pedido por CGI: las cabeceras como variables HTTP_*, el cuerpo por la entrada estándar.
     *
     * @param array<string,string> $cabeceras
     *
     * @return array{0: string, 1: string} La respuesta CGI (cabeceras y cuerpo) y lo que el receptor registró.
     */
    private function enviar(string $cuerpo, array $cabeceras): array
    {
        $cgi = self::phpCgi();
        if ($cgi === null) {
            if (getenv('ENROLAMIENTO_EXIGIR_PHP_CGI') === '1') {
                self::fail('ENROLAMIENTO_EXIGIR_PHP_CGI=1 y php-cgi no está junto a PHP ni en el PATH.');
            }
            self::markTestSkipped('php-cgi no está junto a PHP ni en el PATH.');
        }
        $entorno = [
            'GATEWAY_INTERFACE' => 'CGI/1.1',
            'SERVER_PROTOCOL' => 'HTTP/1.1',
            'REQUEST_METHOD' => 'POST',
            'REQUEST_URI' => '/',
            'SCRIPT_FILENAME' => realpath(__DIR__ . '/../webhook-receiver/index.php'),
            'REDIRECT_STATUS' => '200', // cgi.force_redirect: como si lo llamara un servidor web
            'CONTENT_TYPE' => 'application/json',
            'CONTENT_LENGTH' => (string) strlen($cuerpo),
            'ENROLAMIENTO_WEBHOOK_SECRETO' => self::SECRETO,
            'TMPDIR' => $this->carpeta,
            'PATH' => (string) getenv('PATH'),
        ];
        foreach ($cabeceras as $nombre => $valor) {
            $entorno['HTTP_' . strtoupper(str_replace('-', '_', $nombre))] = $valor;
        }
        $registro = $this->carpeta . '/cgi.log';
        $proceso = proc_open(
            [
                $cgi,
                '-d', 'display_errors=0',
                '-d', 'log_errors=1',
                '-d', 'error_log=' . $registro,
                '-d', 'sys_temp_dir=' . $this->carpeta,
            ],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', $registro, 'a']],
            $tuberias,
            dirname(__DIR__),
            $entorno,
        );
        self::assertNotFalse($proceso);
        fwrite($tuberias[0], $cuerpo);
        fclose($tuberias[0]);
        $respuesta = (string) stream_get_contents($tuberias[1]);
        fclose($tuberias[1]);
        proc_close($proceso);

        return [$respuesta, is_file($registro) ? (string) file_get_contents($registro) : ''];
    }

    public function testUnAvisoSinFirmaRecibe401(): void
    {
        [$respuesta] = $this->enviar('{"evento":"prueba","id":"5f1e2d3c-4b5a-4968-8776-655443322110"}', []);

        self::assertMatchesRegularExpression('/^Status: 401\b/m', $respuesta);
    }

    public function testUnAvisoBienFirmadoRecibe204YSeProcesa(): void
    {
        $cuerpo = json_encode(
            ['evento' => 'prueba', 'id' => '6a2f3e4d-5c6b-4a79-8887-766554433221', 'fecha' => gmdate('Y-m-d\TH:i:s\Z')],
            JSON_THROW_ON_ERROR,
        );

        [$respuesta, $registro] = $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO));

        self::assertMatchesRegularExpression('/^Status: 204\b/m', $respuesta);
        self::assertStringContainsString('Llegó el aviso de «Enviar prueba».', $registro);
    }
}
