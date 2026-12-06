<?php

declare(strict_types=1);

namespace Examples\Tests;

use Http\Mock\Client;
use Nyholm\Psr7\Factory\Psr17Factory;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * Una API falsa: un cliente PSR-18 que responde lo que la prueba le pide y guarda los pedidos. Llega al SDK por las
 * opciones públicas `clienteHttp`, `fabricaDePedidos` y `fabricaDeFlujos`. No sale a la red.
 */
final class ApiFalsa
{
    public const ESTADISTICAS =
        '{"Total":3970,"PorEstado":{"Completada":3300,"Creada":120,"EnProgreso":410,"Error":140},'
        . '"PorEtapa":{},"PorPasoEnSII":{}}';

    public readonly Psr17Factory $psr17;
    public readonly Client $http;

    public function __construct()
    {
        $this->psr17 = new Psr17Factory();
        $this->http = new Client($this->psr17);
    }

    /** @param array<string,string> $cabeceras */
    public function responder(int $status, string $cuerpo, array $cabeceras = []): void
    {
        $respuesta = $this->psr17->createResponse($status)->withBody($this->psr17->createStream($cuerpo));
        foreach ($cabeceras + ['Content-Type' => 'application/json; charset=utf-8'] as $nombre => $valor) {
            $respuesta = $respuesta->withHeader($nombre, $valor);
        }
        $this->http->addResponse($respuesta);
    }

    /** El transporte falla sin respuesta, como con la red caída. */
    public function fallar(): void
    {
        $this->http->addException(new \RuntimeException('Connection refused'));
    }

    /**
     * Las opciones del ejemplo más la API falsa, sin reintentos para que ninguna prueba espere.
     *
     * @param array<string,mixed> $opciones
     *
     * @return array<string,mixed>
     */
    public function opciones(array $opciones): array
    {
        return $opciones + [
            'clienteHttp' => $this->http,
            'fabricaDePedidos' => $this->psr17,
            'fabricaDeFlujos' => $this->psr17,
            'maxReintentos' => 0,
        ];
    }

    /** @return list<RequestInterface> */
    public function pedidos(): array
    {
        return $this->http->getRequests();
    }

    public function unicoPedido(): RequestInterface
    {
        $pedidos = $this->pedidos();
        if (count($pedidos) !== 1) {
            throw new \LogicException('Se esperaba un pedido y hubo ' . count($pedidos) . '.');
        }

        return $pedidos[0];
    }
}
