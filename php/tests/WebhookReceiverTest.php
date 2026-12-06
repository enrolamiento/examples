<?php

declare(strict_types=1);

namespace Examples\Tests;

use Enrolamiento\Webhooks;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use WebhookReceiver\AvisosVistos;

use function WebhookReceiver\procesarUnaVez;
use function WebhookReceiver\verificar;

require_once __DIR__ . '/../webhook-receiver/index.php';

/**
 * Las funciones de webhook-receiver/index.php, sin servidor: avisos bien y mal firmados con Webhooks::firmar(), como
 * los firma Enrolamiento.
 */
final class WebhookReceiverTest extends TestCase
{
    private const SECRETO = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    /** @var list<string> */
    private array $registro = [];
    private string $carpeta;

    protected function setUp(): void
    {
        $this->carpeta = sys_get_temp_dir() . '/avisos-vistos-' . bin2hex(random_bytes(8));
    }

    protected function tearDown(): void
    {
        foreach (glob($this->carpeta . '/*') ?: [] as $archivo) {
            unlink($archivo);
        }
        if (is_dir($this->carpeta)) {
            rmdir($this->carpeta);
        }
    }

    private static function aviso(string $id, string $evento = 'prueba'): string
    {
        return json_encode(['evento' => $evento, 'id' => $id, 'fecha' => gmdate('Y-m-d\TH:i:s\Z')], JSON_THROW_ON_ERROR);
    }

    /**
     * @param array<mixed> $cabeceras
     *
     * @return array{0: int, 1: array<string,mixed>|null}
     */
    private function enviar(string $cuerpo, array $cabeceras, string $metodo = 'POST', ?string $secreto = self::SECRETO): array
    {
        $registrar = function (string $linea): void {
            $this->registro[] = $linea;
        };

        return verificar($metodo, $cuerpo, $cabeceras, $secreto, $registrar);
    }

    /** Lo que hace el receptor tras responder 204. */
    private function procesar(?array $evento): void
    {
        self::assertNotNull($evento);
        procesarUnaVez($evento, new AvisosVistos($this->carpeta), function (string $linea): void {
            $this->registro[] = $linea;
        });
    }

    public function testAceptaUnAvisoBienFirmadoYSuRepeticionSeProcesaUnaVez(): void
    {
        $cuerpo = '{"evento":"certificacion.finalizada","id":"5a7e9d10-2b3c-4f6a-8d1e-7c9b0a4e6f21",'
            . '"fecha":"2026-11-14T15:04:05-03:00","rut":"22222222-2","resolucion":null,"respaldo":null}';
        $firma = Webhooks::firmar($cuerpo, self::SECRETO);

        [$status, $evento] = $this->enviar($cuerpo, $firma);
        self::assertSame(204, $status);
        $this->procesar($evento);
        [$status, $repetido] = $this->enviar($cuerpo, $firma);
        self::assertSame(204, $status);
        $this->procesar($repetido);

        self::assertSame(['Certificación finalizada: 22222222-2 null sin respaldo'], $this->registro);
    }

    public function testProcesaCadaEvento(): void
    {
        $avisos = [
            '{"evento":"certificacion.finalizada","id":"0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c",'
                . '"fecha":"2026-11-14T15:04:05-03:00","rut":"1-9","resolucion":{"numero":80,"fecha":"2026-11-13"},'
                . '"respaldo":null}',
            '{"evento":"respaldo.finalizado","id":"7c9e6679-7425-40de-944b-e07fc1f90ae7",'
                . '"fecha":"2026-11-17T10:30:00-03:00","rut":"11111111-1",'
                . '"respaldo":{"estado":"fallido","codigo":"SIN_ACCESO_MIPYME","url":null}}',
            self::aviso('9b2d5c4a-6f1e-4a3b-8c7d-0e9f8a7b6c5d'),
            self::aviso('8f14e45f-ceea-467f-a0e6-1b2c3d4e5f60', 'evento.nuevo'),
        ];

        foreach ($avisos as $cuerpo) {
            [$status, $evento] = $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO));
            self::assertSame(204, $status);
            $this->procesar($evento);
        }

        self::assertSame([
            'Certificación finalizada: 1-9 {"numero":80,"fecha":"2026-11-13"} sin respaldo',
            'Respaldo fallido: 11111111-1 SIN_ACCESO_MIPYME',
            'Llegó el aviso de «Enviar prueba».',
            'Evento que este receptor no conoce: evento.nuevo',
        ], $this->registro);
    }

    public function testAceptaLasCabecerasDeServer(): void
    {
        // Sin getallheaders(), el receptor pasa $_SERVER.
        $cuerpo = self::aviso('1b4e28ba-2fa1-41d2-883f-0016d3cca427');
        $firma = Webhooks::firmar($cuerpo, self::SECRETO);
        $servidor = [
            'REQUEST_METHOD' => 'POST',
            'HTTP_X_ENROLAMIENTO_FECHA' => $firma['X-Enrolamiento-Fecha'],
            'HTTP_X_ENROLAMIENTO_FIRMA' => $firma['X-Enrolamiento-Firma'],
        ];

        self::assertSame(204, $this->enviar($cuerpo, $servidor)[0]);
    }

    public function testRechazaUnCuerpoCambiadoOtroSecretoYUnAvisoSinFirma(): void
    {
        $cuerpo = self::aviso('0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c');

        self::assertSame(401, $this->enviar(str_replace('prueba', 'otro', $cuerpo), Webhooks::firmar($cuerpo, self::SECRETO))[0]);
        self::assertSame(401, $this->enviar($cuerpo, Webhooks::firmar($cuerpo, str_repeat('b', 64)))[0]);
        self::assertSame(401, $this->enviar($cuerpo, [])[0]);
        self::assertSame([], $this->registro);
    }

    public function testRechazaUnAvisoFirmadoHaceUnaHora(): void
    {
        $cuerpo = self::aviso('7c9e6679-7425-40de-944b-e07fc1f90ae7');
        $vieja = gmdate('Y-m-d\TH:i:s\Z', time() - 3600);

        self::assertSame(401, $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO, $vieja))[0]);
    }

    /** @return iterable<string,array{0: string}> */
    public static function cuerposQueNoSonUnEvento(): iterable
    {
        yield 'vacío' => [''];
        yield 'cortado' => ['{"evento":'];
        yield 'una lista' => ['[1, 2]'];
    }

    #[DataProvider('cuerposQueNoSonUnEvento')]
    public function testRechazaUnCuerpoVacioOQueNoEsUnEventoAunqueVengaFirmado(string $cuerpo): void
    {
        self::assertSame(401, $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO))[0]);
    }

    public function testSoloAceptaPost(): void
    {
        $cuerpo = self::aviso('2c1d7f3e-9a8b-4c6d-8e5f-1a2b3c4d5e6f');

        self::assertSame([405, null], $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO), 'GET'));
    }

    public function testSinSecretoRespondeQuinientosYLoDice(): void
    {
        $cuerpo = self::aviso('3d2e8f4a-0b9c-4d7e-9f6a-2b3c4d5e6f70');

        self::assertSame(500, $this->enviar($cuerpo, Webhooks::firmar($cuerpo, self::SECRETO), secreto: null)[0]);
        self::assertSame(
            ['Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez.'],
            $this->registro,
        );
    }

    public function testUnaFallaAlProcesarSeRegistraConElId(): void
    {
        // Un archivo donde iría la carpeta: no se puede anotar el aviso.
        touch($this->carpeta);
        try {
            procesarUnaVez(
                ['evento' => 'prueba', 'id' => '4e3f9a5b-1c0d-4e8f-a07b-3c4d5e6f7081'],
                new AvisosVistos($this->carpeta),
                function (string $linea): void {
                    $this->registro[] = $linea;
                },
            );
        } finally {
            unlink($this->carpeta);
        }

        self::assertSame(
            ['No se pudo procesar el aviso 4e3f9a5b-1c0d-4e8f-a07b-3c4d5e6f7081: no se pudo crear la carpeta de avisos vistos'],
            $this->registro,
        );
    }
}
