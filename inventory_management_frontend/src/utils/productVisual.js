// How a product is drawn when it has no photo: a package shape and colour chosen from its
// category (engine oils in bottles or jerrycans, industrial oils in drums, greases in tubs),
// labelled with the product's own name and grade. It is an illustration, never a photo.

const RULES = [
  { test: /grease/i, shape: 'tub', tone: '#b5651d', family: 'Grease' },
  { test: /coolant|brake|specialty|antifreeze/i, shape: 'slim', tone: '#2a9d8f', family: 'Specialty fluid' },
  { test: /motorcycle|2t|4t/i, shape: 'slim', tone: '#d1495b', family: 'Motorcycle oil' },
  { test: /heavy duty|diesel|truck|off-road|drivetrain/i, shape: 'jerrycan', tone: '#1d4e89', family: 'Heavy duty' },
  { test: /hydraulic|industrial|compressor|turbine/i, shape: 'drum', tone: '#3d5a80', family: 'Industrial' },
  { test: /transmission|gear|atf/i, shape: 'bottle', tone: '#6a4c93', family: 'Transmission' },
  { test: /engine|car|passenger|oil/i, shape: 'bottle', tone: '#c0392b', family: 'Engine oil' },
];

const FALLBACK = { shape: 'bottle', tone: '#5d6d7e', family: 'Lubricant' };

export const packageFor = (categoryName = '', productName = '') => {
  const text = `${categoryName} ${productName}`;
  const rule = RULES.find((r) => r.test.test(categoryName)) || RULES.find((r) => r.test.test(text));
  return rule ? { shape: rule.shape, tone: rule.tone, family: rule.family } : FALLBACK;
};

// "QUARTZ 5000 SL 20W-50" -> { line: "QUARTZ 5000 SL", grade: "20W-50" }
export const labelFor = (name = '') => {
  const clean = String(name).trim().replace(/\s+/g, ' ');
  const viscosity = clean.match(/\b\d{1,2}W-?\d{2,3}\b/i);
  let grade = viscosity ? viscosity[0].toUpperCase() : '';
  let rest = viscosity ? clean.replace(viscosity[0], '').trim() : clean;
  if (!grade) {
    const tail = rest.match(/\b(?:ISO\s?|EP\s?|NLGI\s?)?\d{1,4}\b$/i);
    if (tail && tail.index > 0) {
      grade = tail[0].toUpperCase();
      rest = rest.slice(0, tail.index).trim();
    }
  }
  const words = rest.split(' ');
  const line = words.slice(0, 3).join(' ') || clean;
  return { line: line.length > 16 ? `${line.slice(0, 15)}…` : line, grade };
};

// Resolves a stored image name to a URL; null when there is nothing usable to show.
export const imageSource = (imageUrl, assetBase) => {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  if (/^(blob:|data:image\/)/.test(imageUrl)) return imageUrl;
  if (/^https?:\/\//.test(imageUrl)) return imageUrl;
  if (!/^[\w.-]+\.(jpe?g|png|gif|webp)$/i.test(imageUrl) || /^profile-|^temp-/i.test(imageUrl)) return null;
  return `${assetBase}/uploads/${imageUrl}`;
};
