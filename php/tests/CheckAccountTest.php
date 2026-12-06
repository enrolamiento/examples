<?php

declare(strict_types=1);

namespace Examples\Tests;

use Enrolamiento\ClienteEnrolamiento;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../quickstart/check-account.php';

/** quickstart/check-account.php contra una API falsa, con las credenciales en el entorno, como al correrlo. */
final class CheckAccountTest extends TestCase
{
    private const VARIABLES = ['ENROLAMIENTO_USUARIO', 'ENROLAMIENTO_APIKEY', 'ENROLAMIENTO_URL'];

    private ApiFalsa $api;
    private Salida $salida;
    /** @var array<string,array{0: mixed, 1: mixed, 2: string|false}> */
    private array $anteriores = [];

    protected function setUp(): void
    {
        $this->api = new ApiFalsa();
        $this->salida = new Salida();
        // El SDK lee $_SERVER, luego $_ENV y al final getenv(): las pruebas fijan las tres y las restauran.
        foreach (self::VARIABLES as $nombre) {
            $this->anteriores[$nombre] = [$_SERVER[$nombre] ?? null, $_ENV[$nombre] ?? null, getenv($nombre)];
        }
        $this->definir('ENROLAMIENTO_USUARIO', '11111111-1');
        $this->definir('ENROLAMIENTO_APIKEY', 'apikey-de-prueba');
        $this->definir('ENROLAMIENTO_URL', null);
    }

    protected function tearDown(): void
    {
        foreach ($this->anteriores as $nombre => [$servidor, $entorno, $proceso]) {
            unset($_SERVER[$nombre], $_ENV[$nombre]);
            if ($servidor !== null) {
                $_SERVER[$nombre] = $servidor;
            }
            if ($entorno !== null) {
                $_ENV[$nombre] = $entorno;
            }
            putenv($proceso === false ? $nombre : "{$nombre}={$proceso}");
        }
    }

    private function definir(string $nombre, ?string $valor): void
    {
        unset($_SERVER[$nombre], $_ENV[$nombre]);
        if ($valor === null) {
            putenv($nombre);

            return;
        }
        $_SERVER[$nombre] = $valor;
        putenv("{$nombre}={$valor}");
    }

    private function correr(): int
    {
        $enrolamiento = new ClienteEnrolamiento($this->api->opciones(\CheckAccount\opciones()));

        return \CheckAccount\ejecutar($enrolamiento, $this->salida->salida, $this->salida->errores);
    }

    public function testImprimeElTotalYLosEstados(): void
    {
        $this->api->responder(200, ApiFalsa::ESTADISTICAS);

        self::assertSame(0, $this->correr(), $this->salida->errores());
        self::assertSame(
            "Certificaciones: 3970\n"
            . "  Completada: 3300\n"
            . "  Creada:     120\n"
            . "  EnProgreso: 410\n"
            . "  Error:      140\n",
            $this->salida->salida(),
        );
        $pedido = $this->api->unicoPedido();
        self::assertSame('GET', $pedido->getMethod());
        self::assertSame('https://api.enrolamiento.cl/v1/certificaciones/stats', (string) $pedido->getUri());
        self::assertSame('Basic ' . base64_encode('11111111-1:apikey-de-prueba'), $pedido->getHeaderLine('Authorization'));
    }

    public function testCuentaNueva(): void
    {
        $this->api->responder(200, '{ "Total": 0, "PorEstado": {}, "PorEtapa": {}, "PorPasoEnSII": {} }');

        self::assertSame(0, $this->correr(), $this->salida->errores());
        self::assertSame(
            "Su cuenta todavía no tiene certificaciones. La credencial funciona.\n",
            $this->salida->salida(),
        );
    }

    public function testStatus401(): void
    {
        $this->api->responder(401, '{ "Message": "Authorization has been denied for this request." }');

        self::assertSame(1, $this->correr());
        self::assertSame("401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.\n", $this->salida->errores());
    }

    public function testLimiteDeLlamadas(): void
    {
        // Un 409 sin X-Codigo-Error: la API pide esperar 60 segundos, más que la espera máxima del SDK, que no
        // reintenta. Con los reintentos por omisión, para ver que no reintenta.
        $this->api->responder(409, '');
        $enrolamiento = new ClienteEnrolamiento(['maxReintentos' => 2] + $this->api->opciones(\CheckAccount\opciones()));

        self::assertSame(1, \CheckAccount\ejecutar($enrolamiento, $this->salida->salida, $this->salida->errores));
        self::assertSame(
            "409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.\n",
            $this->salida->errores(),
        );
        self::assertCount(1, $this->api->pedidos());
    }

    public function testErrorDeNegocioConSuCodigo(): void
    {
        $this->api->responder(500, 'USUARIO_BLOQUEADO:La cuenta está bloqueada.', [
            'X-Codigo-Error' => 'USUARIO_BLOQUEADO',
            'X-Reintentable' => 'no',
        ]);

        self::assertSame(1, $this->correr());
        self::assertSame(
            "HTTP 500, código USUARIO_BLOQUEADO, reintentable no: La cuenta está bloqueada.\n",
            $this->salida->errores(),
        );
    }

    public function testSinRespuestaDeLaApi(): void
    {
        $this->api->fallar();

        self::assertSame(1, $this->correr());
        self::assertStringStartsWith('ErrorDeConexion: ', $this->salida->errores());
    }

    public function testSinCredencialesSaleConDosSinEnviarNada(): void
    {
        $this->definir('ENROLAMIENTO_USUARIO', null);
        $this->definir('ENROLAMIENTO_APIKEY', null);

        self::assertSame(2, $this->correr());
        self::assertSame('', $this->salida->salida());
        self::assertStringContainsString('Faltan las credenciales de la API', $this->salida->errores());
        self::assertSame([], $this->api->pedidos());
    }

    /** @return iterable<string,array{0: ?string}> */
    public static function urlsVacias(): iterable
    {
        yield 'sin definir' => [null];
        yield 'vacía' => [''];
    }

    #[DataProvider('urlsVacias')]
    public function testSinEnrolamientoUrlLlamaALaApi(?string $url): void
    {
        $this->definir('ENROLAMIENTO_URL', $url);
        $this->api->responder(200, ApiFalsa::ESTADISTICAS);

        self::assertSame(0, $this->correr(), $this->salida->errores());
        self::assertSame(
            'https://api.enrolamiento.cl/v1/certificaciones/stats',
            (string) $this->api->unicoPedido()->getUri(),
        );
    }

    public function testEnrolamientoUrlCambiaLaDireccion(): void
    {
        $this->definir('ENROLAMIENTO_URL', 'http://127.0.0.1:9');
        $this->api->responder(200, ApiFalsa::ESTADISTICAS);

        self::assertSame(0, $this->correr(), $this->salida->errores());
        self::assertSame('http://127.0.0.1:9/v1/certificaciones/stats', (string) $this->api->unicoPedido()->getUri());
    }
}
