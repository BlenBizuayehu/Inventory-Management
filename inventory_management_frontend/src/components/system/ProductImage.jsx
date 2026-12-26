// A product's photo, or a package illustration matched to its category when there is no photo
// or the photo fails to load. Fixed square frame, lazy-loaded, so grids stay even.
import { useState } from 'react';
import { ASSET_BASE_URL } from '../../api';
import { imageSource, labelFor, packageFor } from '../../utils/productVisual';
import './ProductImage.css';

const Shape = ({ shape, tone }) => {
  switch (shape) {
    case 'drum':
      return (
        <g>
          <rect x="30" y="18" width="60" height="88" rx="6" fill={tone} />
          <ellipse cx="60" cy="18" rx="30" ry="6" fill={tone} />
          <ellipse cx="60" cy="18" rx="24" ry="3.5" fill="#000" opacity="0.18" />
          <rect x="30" y="34" width="60" height="3" fill="#000" opacity="0.15" />
          <rect x="30" y="92" width="60" height="3" fill="#000" opacity="0.15" />
        </g>
      );
    case 'tub':
      return (
        <g>
          <path d="M24 46 h72 l-6 58 a6 6 0 0 1 -6 5 H36 a6 6 0 0 1 -6 -5 z" fill={tone} />
          <rect x="20" y="36" width="80" height="12" rx="4" fill={tone} />
          <rect x="20" y="36" width="80" height="12" rx="4" fill="#000" opacity="0.15" />
        </g>
      );
    case 'jerrycan':
      return (
        <g>
          <rect x="24" y="26" width="72" height="82" rx="8" fill={tone} />
          <path d="M40 26 v-10 h26 v10" fill="none" stroke={tone} strokeWidth="7" strokeLinejoin="round" />
          <rect x="74" y="12" width="12" height="14" rx="2" fill="#2c3e50" />
        </g>
      );
    case 'slim':
      return (
        <g>
          <rect x="40" y="30" width="40" height="78" rx="8" fill={tone} />
          <rect x="52" y="16" width="16" height="16" rx="3" fill="#2c3e50" />
        </g>
      );
    default:
      return (
        <g>
          <path d="M34 34 q0 -8 8 -8 h22 l8 -8 h10 v12 q6 4 6 12 v58 a8 8 0 0 1 -8 8 H42 a8 8 0 0 1 -8 -8 z" fill={tone} />
          <rect x="62" y="10" width="20" height="10" rx="2" fill="#2c3e50" />
        </g>
      );
  }
};

export const PackageArt = ({ name, category }) => {
  const pkg = packageFor(category, name);
  const { line, grade } = labelFor(name);
  const labelY = pkg.shape === 'tub' ? 60 : 52;
  return (
    <svg viewBox="0 0 120 120" className="package-art" role="img" aria-label={`${name || 'Product'}: ${pkg.family.toLowerCase()} package illustration`}>
      <Shape shape={pkg.shape} tone={pkg.tone} />
      <rect x="32" y={labelY} width="56" height="36" rx="3" fill="#fff" opacity="0.95" />
      <rect x="32" y={labelY} width="56" height="5" rx="2" fill="#e74c3c" />
      <text x="60" y={labelY + 17} textAnchor="middle" className="package-line" {...(line.length > 11 ? { textLength: 50, lengthAdjust: "spacingAndGlyphs" } : {})}>{line}</text>
      {grade && <text x="60" y={labelY + 30} textAnchor="middle" className="package-grade">{grade}</text>}
    </svg>
  );
};

const ProductImage = ({ product, category, size = 'md', className = '' }) => {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : imageSource(product?.imageUrl, ASSET_BASE_URL);
  return (
    <div className={`product-image-frame size-${size} ${className}`.trim()}>
      {src ? (
        <img src={src} alt={product?.name || 'Product'} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <PackageArt name={product?.name} category={category} />
      )}
    </div>
  );
};

export default ProductImage;
