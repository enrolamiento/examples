# Herramientas del repositorio

Scripts para mantener el repositorio. No son ejemplos: no los necesita para usar la API.

| Script | Qué hace |
|---|---|
| `generate-postman.mjs` | Genera la colección de Postman y sus dos entornos, en `postman/`, a partir de `contract/openapi.json`. |
| `generate-postman.test.mjs` | Sus pruebas. Comprueban, entre otras cosas, que generar dos veces dé el mismo archivo. |
| `pull-contract.mjs` | Baja el contrato de la API y lo deja en su formato canónico, en `contract/openapi.json`. |

```bash
cd tools && npm ci --ignore-scripts && cd ..
node tools/generate-postman.mjs
(cd tools && npm test)
```

## Overrides

`openapi-to-postmanv2`, la única dependencia, fija versiones exactas de algunas de las suyas, y esas
versiones tienen alertas de seguridad. `package.json` las reemplaza con `overrides`, sin subir
`openapi-to-postmanv2`: `generate-postman.mjs` usa un archivo interno suyo
(`assets/json-schema-faker.js`), y una versión nueva puede cambiarlo.

| Paquete | Versión | Alerta | Quién la fija | Cuándo se quita |
|---|---|---|---|---|
| `js-yaml` | `^4.3.2` (en lugar de 4.3.0) | [GHSA-2883-xcg3-v3hh](https://github.com/advisories/GHSA-2883-xcg3-v3hh), [GHSA-5p4m-2wfm-xmqj](https://github.com/advisories/GHSA-5p4m-2wfm-xmqj) | `openapi-to-postmanv2` | Cuando `openapi-to-postmanv2` pida `js-yaml` ≥ 4.3.2. |
| `yaml` | `^1.10.3` (en lugar de 1.10.2) | [GHSA-48c2-rrv3-qjmp](https://github.com/advisories/GHSA-48c2-rrv3-qjmp) | `openapi-to-postmanv2`, `swagger2openapi`, `oas-resolver`, `oas-validator`, `oas-linter` y `oas-resolver-browser` | Cuando todos pidan `yaml` ≥ 1.10.3. |
| `uuid` | `^11.1.1` (en lugar de 8.3.2) | [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) | `postman-collection`, que trae `openapi-to-postmanv2` | Cuando `postman-collection` pida `uuid` ≥ 11.1.1. |

`uuid` salta de major (8 → 11) porque la 8 no tiene una versión corregida. `postman-collection` solo
llama a `uuid.v4()` con `require`, y la 11 lo sigue ofreciendo en CommonJS. La 12 en adelante no se
usa: el salto sería mayor sin ganar nada.

### Descartada, sin corregir: `@faker-js/faker`

[GHSA-qxc2-j82w-r537](https://github.com/advisories/GHSA-qxc2-j82w-r537) alcanza a toda versión
hasta la 10.4.0. `postman-collection` fija la 5.5.3, y no hay una 5.x corregida. Con la 10.5.0 o una
posterior, `postman-collection` falla al cargar: usa APIs de la 5 que ya no existen
(`faker.address`, por ejemplo). La alerta se cierra cuando `postman-collection` pida
`@faker-js/faker` ≥ 10.5.0.

La herramienta no queda expuesta: la alerta está en `faker.helpers.fake`, y ni `postman-collection`
ni `openapi-to-postmanv2` llaman a `fake()`. Además, `generate-postman.mjs` solo convierte el
contrato de este repositorio.

Por eso la alerta está descartada en GitHub, con el motivo «el código vulnerable no se usa». Se
revisa cada vez que suba `openapi-to-postmanv2` o `postman-collection`: si alguno empieza a llamar a
`fake()`, o si `postman-collection` ya acepta la 10.5.0, se quita el descarte y se corrige. Un aviso
nuevo sobre `@faker-js/faker` abre una alerta nueva; el descarte no la tapa.

## Cómo probar un cambio de dependencias

La colección tiene que salir idéntica, byte a byte. La CI corre las pruebas y la comparación con
`git diff`; `npm audit` se corre a mano:

```bash
cd tools && npm ci --ignore-scripts && npm audit --audit-level=low && npm test && cd ..
node tools/generate-postman.mjs && git diff --exit-code postman/
```

`npm audit` todavía falla por la alerta de `@faker-js/faker` que se describe arriba: `npm audit` no
sabe del descarte de GitHub.
