"""La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado están.

Es una lectura: no cambia nada y se puede repetir sin riesgo. No necesita ningún RUT.

    uv run quickstart/check_account.py
"""

from __future__ import annotations

import os
import sys
from typing import Any, TextIO

from enrolamiento import (
    ClienteEnrolamiento,
    ErrorDeApi,
    ErrorDeAutenticacion,
    ErrorDeConexion,
    ErrorDeConfiguracion,
    ErrorDeLimite,
)


def opciones() -> dict[str, Any]:
    """Sin `usuario` ni `apikey`: el cliente los lee de ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY en el primer pedido.

    ENROLAMIENTO_URL, opcional, cambia la dirección de la API; por omisión, https://api.enrolamiento.cl.
    """
    url = os.environ.get("ENROLAMIENTO_URL", "")
    return {"url_base": url} if url != "" else {}


def ejecutar(enrolamiento: ClienteEnrolamiento, salida: TextIO, errores: TextIO) -> int:
    """Separado del arranque para que las pruebas le pasen un cliente con una API falsa. Devuelve el código de
    salida."""
    try:
        estadisticas = enrolamiento.certificaciones.v1.stats() or {}
        total = estadisticas.get("Total", 0)
        if total == 0:
            # Una cuenta nueva responde 200 con Total 0: la credencial funciona.
            print("Su cuenta todavía no tiene certificaciones. La credencial funciona.", file=salida)
        else:
            print(f"Certificaciones: {total}", file=salida)
            por_estado = estadisticas.get("PorEstado") or {}
            ancho = max((len(f"{estado}:") for estado in por_estado), default=0)
            for estado, cantidad in por_estado.items():
                print(f"  {f'{estado}:':<{ancho}} {cantidad}", file=salida)
        return 0
    except ErrorDeConfiguracion as error:
        # Faltan las credenciales, o un parámetro tiene otra forma: no se envió nada.
        print(error, file=errores)
        return 2
    except ErrorDeAutenticacion:
        print("401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.", file=errores)
    except ErrorDeLimite:
        print("409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.", file=errores)
    except ErrorDeApi as error:
        # Decida por el código, nunca por el status: los rechazos de negocio llegan como HTTP 500.
        print(
            f"HTTP {error.status}, código {error.codigo or '-'}, reintentable {error.reintentable or '-'}: "
            f"{error.mensaje}",
            file=errores,
        )
    except ErrorDeConexion as error:
        # Sin respuesta de la API: falla de red o tiempo agotado.
        print(f"{type(error).__name__}: {error}", file=errores)
    return 1


# Solo al correr este archivo: las pruebas lo importan para llamar a ejecutar().
if __name__ == "__main__":
    sys.exit(ejecutar(ClienteEnrolamiento(**opciones()), sys.stdout, sys.stderr))
