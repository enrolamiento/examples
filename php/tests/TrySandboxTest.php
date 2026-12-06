<?php

declare(strict_types=1);

namespace Examples\Tests;

use Enrolamiento\ClienteEnrolamiento;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../quickstart/try-sandbox.php';

/** quickstart/try-sandbox.php contra una API falsa, con las opciones que usa al correrlo. */
final class TrySandboxTest extends TestCase
{
    private ApiFalsa $api;
    private Salida $salida;

    protected function setUp(): void
    {
        $this->api = new ApiFalsa();
        $this->salida = new Salida();
    }

    private function correr(): int
    {
        $enrolamiento = new ClienteEnrolamiento($this->api->opciones(\TrySandbox\opciones()));

        return \TrySandbox\ejecutar($enrolamiento, $this->salida->salida, $this->salida->errores);
    }

    public function testLlamaAlSandboxConLasCredencialesDePrueba(): void
    {
        $this->api->responder(200, ApiFalsa::ESTADISTICAS);

        self::assertSame(0, $this->correr(), $this->salida->errores());
        self::assertSame(
            "El sandbox respondió 200: 3970 certificaciones de ejemplo.\n"
            . "Con su cuenta, la misma llamada está en quickstart/check-account.php.\n",
            $this->salida->salida(),
        );
        $pedido = $this->api->unicoPedido();
        self::assertSame('GET', $pedido->getMethod());
        self::assertSame('https://sandbox.enrolamiento.cl/v1/certificaciones/stats', (string) $pedido->getUri());
        self::assertSame('Basic ' . base64_encode('11111111-1:cualquiera'), $pedido->getHeaderLine('Authorization'));
    }

    public function testNoLeeLasCredencialesDelEntorno(): void
    {
        $anterior = getenv('ENROLAMIENTO_APIKEY');
        putenv('ENROLAMIENTO_APIKEY=una-apikey-real');
        try {
            $this->api->responder(200, ApiFalsa::ESTADISTICAS);
            $this->correr();
        } finally {
            putenv($anterior === false ? 'ENROLAMIENTO_APIKEY' : 'ENROLAMIENTO_APIKEY=' . $anterior);
        }

        self::assertSame(
            'Basic ' . base64_encode('11111111-1:cualquiera'),
            $this->api->unicoPedido()->getHeaderLine('Authorization'),
        );
    }

    public function testSandboxOcupado(): void
    {
        $this->api->responder(429, '{ "message": "Too Many Requests" }');

        self::assertSame(1, $this->correr());
        self::assertSame(
            "429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.\n",
            $this->salida->errores(),
        );
        self::assertSame('', $this->salida->salida());
    }

    public function testOtroErrorDeLaApi(): void
    {
        $this->api->responder(404, '{ "Message": "No HTTP resource was found." }');

        self::assertSame(1, $this->correr());
        self::assertStringContainsString('HTTP 404, código -: No HTTP resource was found.', $this->salida->errores());
    }

    public function testSinRespuestaDelSandbox(): void
    {
        $this->api->fallar();

        self::assertSame(1, $this->correr());
        self::assertStringStartsWith('ErrorDeConexion: ', $this->salida->errores());
    }
}
