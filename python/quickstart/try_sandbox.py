"""Pruebe el SDK sin cuenta: la misma primera llamada que check_account.py, contra el sandbox público.

El sandbox acepta cualquier usuario y APIKey, responde los datos de ejemplo del contrato y no ve ninguna cuenta real.
No necesita variables de entorno.

    uv run quickstart/try_sandbox.py
"""

from __future__ import annotations

import sys
from typing import Any, TextIO

from enrolamiento import ClienteEnrolamiento, ErrorDeApi, ErrorDeConexion


def opciones() -> dict[str, Any]:
    return {
        "url_base": ClienteEnrolamiento.URL_DEL_SANDBOX,
        "usuario": "11111111-1",
        "apikey": "cualquiera",
    }


def ejecutar(enrolamiento: ClienteEnrolamiento, salida: TextIO, errores: TextIO) -> int:
    """Separado del arranque para que las pruebas le pasen un cliente con una API falsa. Devuelve el código de
    salida."""
    try:
        estadisticas = enrolamiento.certificaciones.v1.stats() or {}
        print(f"El sandbox respondió 200: {estadisticas.get('Total', 0)} certificaciones de ejemplo.", file=salida)
        print("Con su cuenta, la misma llamada está en quickstart/check_account.py.", file=salida)
        return 0
    except ErrorDeApi as error:
        if error.status == 429:
            # El sandbox acepta 5 llamadas por segundo, compartidas entre todos los que lo prueban.
            print("429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.", file=errores)
        else:
            print(f"HTTP {error.status}, código {error.codigo or '-'}: {error.mensaje}", file=errores)
    except ErrorDeConexion as error:
        # Sin respuesta del sandbox: falla de red o tiempo agotado.
        print(f"{type(error).__name__}: {error}", file=errores)
    return 1


# Solo al correr este archivo: las pruebas lo importan para llamar a ejecutar().
if __name__ == "__main__":
    sys.exit(ejecutar(ClienteEnrolamiento(**opciones()), sys.stdout, sys.stderr))
