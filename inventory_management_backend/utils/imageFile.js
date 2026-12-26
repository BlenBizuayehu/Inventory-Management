// Uploaded images: type detection from the file's own bytes, safe names, safe removal.
//
// The browser's MIME type and the original file name are never trusted. Only JPEG, PNG, GIF
// and WebP are accepted (recognised by their signatures); SVG, HTML and anything else is
// rejected. The stored extension comes from the detected type, so a file can never be served
// as web content.
const fs = require('fs');
const path = require('path');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
const SERVED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,150}$/;

const startsWith = (buf, bytes, offset = 0) => buf.length >= offset + bytes.length
  && bytes.every((b, i) => buf[offset + i] === b);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

// Returns { ext, mime } for a supported image, or null.
const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return { ext: 'jpg', mime: 'image/jpeg' };
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: 'png', mime: 'image/png' };
  if (startsWith(buffer, ascii('GIF87a')) || startsWith(buffer, ascii('GIF89a'))) return { ext: 'gif', mime: 'image/gif' };
  if (startsWith(buffer, ascii('RIFF')) && startsWith(buffer, ascii('WEBP'), 8)) return { ext: 'webp', mime: 'image/webp' };
  return null;
};

const isSafeName = (name) => typeof name === 'string' && SAFE_NAME.test(name) && !name.includes('..');

// Writes a verified image as `<baseName>.<ext>` in the upload folder. Returns the file name.
const saveImage = (buffer, baseName, type) => {
  const name = `${baseName}.${type.ext}`;
  if (!isSafeName(name)) throw new Error('Unsafe upload file name.');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer, { flag: 'wx' }); // never overwrite
  return name;
};

// Removes an uploaded file by name. Names that are not plain file names inside the upload
// folder (e.g. "../server.js") are ignored, so stored data can never delete other files.
const removeUpload = (name) => {
  if (!isSafeName(name)) return false;
  const full = path.join(UPLOAD_DIR, name);
  if (path.dirname(full) !== UPLOAD_DIR) return false;
  try {
    fs.unlinkSync(full);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
};

module.exports = { UPLOAD_DIR, SERVED_EXTENSIONS, detectImageType, isSafeName, saveImage, removeUpload };
