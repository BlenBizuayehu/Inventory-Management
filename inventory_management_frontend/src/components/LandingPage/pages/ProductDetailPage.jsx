import { useEffect } from 'react';
import { FaArrowLeft, FaExternalLinkAlt } from 'react-icons/fa';
import { Link, useParams } from 'react-router-dom';
import ProductTile from '../../site/ProductTile';
import SiteFooter from '../../site/SiteFooter';
import { PackageArt } from '../../system/ProductImage';
import { CATEGORY_INFO, PRODUCTS, RANGES, productByKey } from '../../../utils/publicCatalogue';
import '../../site/site.css';

// One catalogue product. The catalogue holds no specifications, so the page shows what is
// verified (name, category, viscosity grade) and links to the official product page.
function ProductDetailPage() {
  const { key } = useParams();
  const product = productByKey(key);

  useEffect(() => { window.scrollTo?.(0, 0); }, [key]);

  if (!product) {
    return (
      <div className="lp-site">
        <header className="lp-page-head">
          <div className="lp-container">
            <h1>Product not found</h1>
            <p>This product is not in our catalogue. It may have been renamed.</p>
          </div>
        </header>
        <div className="lp-container lp-detail-missing" style={{ padding: '40px 24px 96px' }}>
          <Link to="/products" className="lp-btn lp-btn-primary">Browse all products</Link>
        </div>
        <SiteFooter />
      </div>
    );
  }

  const range = RANGES.find((r) => r.categories.includes(product.category));
  const related = PRODUCTS.filter((p) => p.category === product.category && p.key !== product.key).slice(0, 4);

  return (
    <div className="lp-site">
      <div className="lp-container">
        <div className="lp-detail">
          <div className="lp-detail-art">
            <PackageArt name={product.name} category={product.category} />
          </div>
          <div>
            <ol className="lp-crumbs">
              <li><Link to="/">Home</Link></li>
              <li><Link to="/products">Products</Link></li>
              <li><Link to={`/products?category=${product.categorySlug}`}>{product.category}</Link></li>
            </ol>
            <span className="lp-product-category">{product.category}</span>
            <h1>{product.name}</h1>
            <p className="lp-detail-lead">{CATEGORY_INFO[product.category]}</p>
            <dl className="lp-facts">
              <dt>Brand</dt><dd>{product.brand}</dd>
              {range && (<><dt>Product family</dt><dd>{range.name}</dd></>)}
              <dt>Category</dt><dd>{product.category}</dd>
              {product.grade && (<><dt>Viscosity grade</dt><dd>{product.grade}</dd></>)}
            </dl>
            <div className="lp-detail-actions">
              <a href={product.sourceUrl} className="lp-btn lp-btn-primary" target="_blank" rel="noopener noreferrer">
                Official product page <FaExternalLinkAlt aria-hidden="true" />
              </a>
              <Link to="/products" className="lp-btn lp-btn-outline"><FaArrowLeft aria-hidden="true" /> All products</Link>
            </div>
            <p className="lp-detail-note">
              For specifications and approvals, see the official TotalEnergies product page. Check your vehicle or
              equipment manual to confirm this is the right product, and ask us in store about pack sizes and prices.
            </p>
          </div>
        </div>

        {related.length > 0 && (
          <section className="lp-section" style={{ paddingTop: 0 }} aria-labelledby="related-title">
            <div className="lp-section-head-row lp-section-head">
              <h2 id="related-title">More {product.category.toLowerCase()}</h2>
              <Link to={`/products?category=${product.categorySlug}`} className="lp-text-link">See all</Link>
            </div>
            <div className="lp-products">
              {related.map((p) => <ProductTile key={p.key} product={p} />)}
            </div>
          </section>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}

export default ProductDetailPage;
