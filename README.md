# Créditos

Tier list de juegos y anime. Web estática para GitHub Pages, sin cuentas y sin dependencias.

- La lista de cada persona se guarda en su navegador (`localStorage`). Se puede descargar y cargar como archivo.
- Sincronización opcional con un código (`sync.js`). La lista se cifra en el navegador y se guarda en un Cloudflare Worker con D1 (`servidor/`), que no puede leerla.
- Juegos: catálogo propio (`juegos.json`) con datos de [Wikidata](https://www.wikidata.org) (CC0). Para actualizarlo: `node tools/catalogo.mjs`.
- Anime: [AniList](https://anilist.co).
- Carátulas: Steam, Wikipedia y AniList, enlazadas desde su origen. Para completarlas: `node tools/caratulas.mjs`. Sus derechos son de sus propietarios.

Al publicar cambios, sube el número `?v=` en `index.html` (y en `datos.js` si cambia el catálogo) para que los móviles no usen archivos antiguos.

Para probarla en local: `npx serve` en esta carpeta.
