"""Una API falsa: un transporte que responde lo que la prueba le pide y guarda los pedidos.

Llega al SDK por la opción pública `transporte`. No sale a la red.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from enrolamiento import ClienteEnrolamiento
from enrolamiento.transporte import FallaDeRed, Respuesta

ESTADISTICAS = (
    '{"Total":3970,"PorEstado":{"Completada":3300,"Creada":120,"EnProgreso":410,"Error":140},'
    '"PorEtapa":{},"PorPasoEnSII":{}}'
)


@dataclass(frozen=True)
class Pedido:
    metodo: str
    url: str
    cabeceras: dict[str, str]  # con los nombres en minúsculas


class ApiFalsa:
    def __init__(self) -> None:
        self._respuestas: list[Respuesta | FallaDeRed] = []
        self.pedidos: list[Pedido] = []

    def responder(self, status: int, cuerpo: str, cabeceras: dict[str, str] | None = None) -> None:
        todas = {"content-type": "application/json; charset=utf-8"} | {
            nombre.lower(): valor for nombre, valor in (cabeceras or {}).items()
        }
        self._respuestas.append(Respuesta(status=status, cabeceras=todas, cuerpo=cuerpo.encode()))

    def fallar(self) -> None:
        """El transporte falla sin respuesta, como con la red caída."""
        self._respuestas.append(FallaDeRed(tiempo_agotado=False, pudo_enviarse=False))

    def enviar(
        self, *, metodo: str, url: str, cabeceras: Sequence[tuple[str, str]], cuerpo: bytes | None, timeout_s: float
    ) -> Respuesta:
        self.pedidos.append(Pedido(metodo, url, {nombre.lower(): valor for nombre, valor in cabeceras}))
        if not self._respuestas:
            raise AssertionError(f"La API falsa no tiene respuesta para {metodo} {url}.")
        respuesta = self._respuestas.pop(0)
        if isinstance(respuesta, FallaDeRed):
            raise respuesta
        return respuesta

    def cliente(self, opciones: dict[str, Any], **otras: Any) -> ClienteEnrolamiento:
        """Un cliente con las opciones del ejemplo más la API falsa, sin reintentos para que ninguna prueba espere."""
        return ClienteEnrolamiento(**({"max_reintentos": 0} | opciones | otras), transporte=self)

    def unico_pedido(self) -> Pedido:
        assert len(self.pedidos) == 1, f"Se esperaba un pedido y hubo {len(self.pedidos)}."
        return self.pedidos[0]
