const express = require('express');

const storage = require('../storage');

const router = express.Router();

router.get('/posters/:key', async (req, res, next) => {
  const { key } = req.params;
  if (!storage.isValidKey(key)) return next();

  let object;
  try {
    object = await storage.getObject(key, req.get('if-none-match'));
  } catch (err) {
    console.error('MinIO:', err.message);
    return res.status(503).type('text/plain').send('Сховище файлів тимчасово недоступне');
  }

  if (!object) return next();
  if (object.notModified) return res.status(304).end();

  res.set({
    'Content-Type': object.contentType || 'application/octet-stream',
    'Content-Length': object.contentLength,
    'Cache-Control': object.cacheControl || 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    ETag: object.etag,
  });
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

module.exports = router;
