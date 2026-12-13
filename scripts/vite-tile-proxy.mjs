import fs from 'node:fs';
import path from 'node:path';

/**
 * Same-origin map tile & media cache middleware for Vite dev & preview servers.
 * Serves pre-cached real Esri World Street Map UAE tiles from dist/map-tiles/ (and public/map-tiles/)
 * and transparently fetches + caches any extra zoomed/panned tiles from Esri on the server side
 * so embedded side-panel previews with strict CSP never suffer blank/broken external map tiles.
 */
export function sameOriginMapTileProxyPlugin() {
  const tilePattern = /\/map-tiles\/(\d{1,2})\/(\d+)\/(\d+)\.(?:jpg|jpeg|png)(?:\?.*)?$/;

  const attachMiddleware = (server) => {
    server.middlewares.use(async (req, res, next) => {
      const url = req.url || '';
      if (url.includes('/google-media/')) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return next();
      }

      const m = url.match(tilePattern);
      if (!m) return next();

      const [, z, x, y] = m;
      const zNum = Number(z);
      if (zNum < 2 || zNum > 18) {
        res.statusCode = 404;
        res.end();
        return;
      }

      const relJpg = path.join('map-tiles', z, x, `${y}.jpg`);
      const candidates = [
        path.resolve(process.cwd(), 'dist', relJpg),
        path.resolve(process.cwd(), 'public', relJpg),
      ];

      for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          fs.createReadStream(filePath).pipe(res);
          return;
        }
      }

      // Dynamically proxy missing zoom/pan tile from Esri World Street Map (keyless, same-origin to browser!)
      const remoteUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
      try {
        const upstream = await fetch(remoteUrl, {
          headers: { 'User-Agent': 'AtharUAETravelApp/1.0' },
        });
        if (!upstream.ok) {
          res.statusCode = 404;
          res.end();
          return;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        try {
          const savePath = path.resolve(process.cwd(), 'public', relJpg);
          fs.mkdirSync(path.dirname(savePath), { recursive: true });
          fs.writeFileSync(savePath, buf);
        } catch {
          // Non-fatal cache write error
        }
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.end(buf);
      } catch {
        res.statusCode = 502;
        res.end();
      }
    });
  };

  return {
    name: 'athar-same-origin-map-tiles',
    configureServer: attachMiddleware,
    configurePreviewServer: attachMiddleware,
  };
}
