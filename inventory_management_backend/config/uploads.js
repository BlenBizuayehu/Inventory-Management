// Upload handling. Files are kept in memory (size-limited) and only written to disk after
// their bytes are verified (utils/imageFile.js), so a rejected or failed upload never leaves
// a file behind.
const path = require('path');
const multer = require('multer');
const { UPLOAD_DIR, SERVED_EXTENSIONS } = require('../utils/imageFile');

const MAX_BYTES = Number(process.env.MAX_FILE_UPLOAD) || 5 * 1024 * 1024;

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 50 },
});

// Turns multer errors into 400 responses.
const uploadErrors = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? `Image must be smaller than ${Math.floor(MAX_BYTES / (1024 * 1024))} MB.`
      : 'Only one image file can be uploaded.';
    return res.status(400).json({ success: false, error: message });
  }
  return next(err);
};

// Headers for every served upload: never sniffed or run as a page, never framed.
const uploadHeaders = (res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // product images are shown by the frontend
  res.setHeader('Cache-Control', 'public, max-age=3600');
};

// Serves product images only. Profile photos and leftover temporary files are never served,
// and only image extensions are served at all.
const serveUploads = (express) => {
  const files = express.static(UPLOAD_DIR, {
    index: false, dotfiles: 'deny', fallthrough: true, setHeaders: uploadHeaders,
  });
  return (req, res) => {
    let name;
    try {
      name = path.basename(decodeURIComponent(req.path));
    } catch {
      return res.status(400).json({ success: false, error: 'Bad request' });
    }
    const blocked = /^(profile|temp)-/i.test(name) || !SERVED_EXTENSIONS.has(path.extname(name).toLowerCase());
    if (blocked || req.path !== `/${name}`) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(404).json({ success: false, error: 'Not found' });
    }
    return files(req, res, () => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(404).json({ success: false, error: 'Not found' });
    });
  };
};

module.exports = { imageUpload, uploadErrors, serveUploads, MAX_BYTES };
