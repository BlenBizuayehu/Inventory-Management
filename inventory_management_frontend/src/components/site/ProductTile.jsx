import { FaArrowRight } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { PackageArt } from '../system/ProductImage';

// A catalogue product: its package illustration, name, viscosity grade and category.
// Products have no approved photographs, so every tile uses its category's illustration.
export default function ProductTile({ product, headingLevel = 3 }) {
  const Heading = `h${headingLevel}`;
  return (
    <article className="lp-product">
      <Link to={`/products/${product.key}`} className="lp-product-link" aria-label={`View ${product.name}`}>
        <div className="lp-product-art">
          <PackageArt name={product.name} category={product.category} />
        </div>
        <div className="lp-product-body">
          <span className="lp-product-category">{product.category}</span>
          <Heading className="lp-product-name">{product.name}</Heading>
          {product.grade && <span className="lp-grade">Viscosity {product.grade}</span>}
          <span className="lp-product-more">View product <FaArrowRight aria-hidden="true" /></span>
        </div>
      </Link>
    </article>
  );
}
