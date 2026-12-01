# Colección de Postman

Todas las operaciones de la API de Enrolamiento, listas para importar en
[Postman](https://www.postman.com), con dos entornos: homologación y sandbox.

| Archivo | Qué es |
|---|---|
| `enrolamiento.postman_collection.json` | La colección: una carpeta por grupo del SDK (`certificaciones`, `caf`, `certificados`, `empresas`, `portabilidad` y `respaldos`), con los ejemplos de respuesta del contrato. |
| `homologacion.postman_environment.json` | La API real, `https://api.enrolamiento.cl`, contra el SII de certificación (`ambiente` = `0`). Usted completa su usuario y su APIKey. |
| `sandbox.postman_environment.json` | El sandbox, `https://sandbox.enrolamiento.cl`, que responde los ejemplos del contrato sin llegar al SII. Trae credenciales de prueba: usuario `11111111-1`, APIKey `cualquiera`. |

No hay un entorno de producción. Una operación que recibe `ambiente` corre en el SII de producción
si `ambiente` falta, y algunas, como anular folios, no se pueden deshacer: por eso los dos entornos
traen `ambiente` = `0` (homologación) y cada pedido que lo recibe lo toma del entorno. Cámbielo a
`1` solo cuando quiera operar en producción, y vuelva a `0` al terminar.

## Importar

1. En Postman, **Import**, y arrastre los tres archivos `.json` de esta carpeta.
2. Arriba a la derecha, elija el entorno: **Enrolamiento: sandbox** para probar sin cuenta, o
   **Enrolamiento: homologación** para llamar a la API con su cuenta.
3. Abra `certificaciones › v1 › stats` y presione **Send**: la primera respuesta 200, con el total
   de certificaciones de la cuenta y cuántas hay en cada estado. No pide ningún RUT.

El sandbox abre pronto. Hasta que esté disponible, use el entorno de homologación.

Si vuelve a importar una versión nueva, Postman ofrece reemplazar la colección y los entornos que ya
tiene, en vez de duplicarlos.

## Sus credenciales

La autenticación es Basic y está definida una sola vez, en la colección: cada pedido toma
`{{usuario}}` y `{{apikey}}` del entorno elegido. Su usuario y su APIKey están en el portal de
clientes, **Mi cuenta › API**.

En el entorno de homologación, escriba la APIKey en **Current value**, no en **Initial value**: el
valor actual queda en su máquina, y el inicial se sincroniza con su cuenta de Postman y con quien
comparta el entorno. **Nunca pegue una APIKey real en un workspace compartido** ni en un entorno
que vaya a exportar. Si una APIKey quedó expuesta, genere otra en **Mi cuenta › API**.

## Cómo se genera

La colección y los entornos se generan del contrato de la API, `contract/openapi.json`, con
`tools/generate-postman.mjs`. No los edite a mano: la CI vuelve a generarlos y falla si no
coinciden con lo que está en el repositorio.

```bash
cd tools && npm ci --ignore-scripts && cd ..
node tools/generate-postman.mjs
(cd tools && npm test)
```
