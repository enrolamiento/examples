<?php

declare(strict_types=1);

namespace Examples\Tests;

/** La salida y los errores de un ejemplo, en memoria. */
final class Salida
{
    /** @var resource */
    public $salida;
    /** @var resource */
    public $errores;

    public function __construct()
    {
        $this->salida = self::abrir();
        $this->errores = self::abrir();
    }

    public function salida(): string
    {
        return (string) stream_get_contents($this->salida, -1, 0);
    }

    public function errores(): string
    {
        return (string) stream_get_contents($this->errores, -1, 0);
    }

    /** @return resource */
    private static function abrir()
    {
        $flujo = fopen('php://memory', 'w+');
        if ($flujo === false) {
            throw new \RuntimeException('No se pudo abrir php://memory.');
        }

        return $flujo;
    }
}
