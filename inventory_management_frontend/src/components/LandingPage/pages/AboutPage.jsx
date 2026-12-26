import { FaArrowRight } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import RangeGrid from '../../site/RangeGrid';
import Reveal from '../../site/Reveal';
import SiteFooter from '../../site/SiteFooter';

import { CATALOGUE_SOURCE, CATEGORIES, PRODUCTS } from '../../../utils/publicCatalogue';
import '../../site/site.css';

// About the business. Only verified facts: what we sell and who it is for.
function AboutPage() {
  return (
    <div className="lp-site">
      <header className="lp-page-head">
        <div className="lp-container">
          <ol className="lp-crumbs">
            <li><Link to="/">Home</Link></li>
            <li aria-current="page">About us</li>
          </ol>
          <h1>About Birhane Teferi</h1>
          <p>We supply TotalEnergies lubricants to drivers, fleets and industrial customers in Ethiopia.</p>
        </div>
      </header>

      <section className="lp-section">
        <div className="lp-container lp-about">
          <Reveal className="lp-about-copy">
            <p className="lp-eyebrow">What we do</p>
            <h2>The right lubricant for every application</h2>
            <p>
              Our range covers {PRODUCTS.length} products in {CATEGORIES.length} categories, from engine oils for
              everyday cars to hydraulic and gear oils for industrial machinery. Product names match the{' '}
              <a href={CATALOGUE_SOURCE} target="_blank" rel="noopener noreferrer">official TotalEnergies Ethiopia lubricants catalogue</a>.
            </p>
            <p>
              Come and see us to find the product your vehicle or equipment needs. Bring the manufacturer&apos;s
              recommendation if you have it, and we will help you match it.
            </p>
            <Link to="/products" className="lp-btn lp-btn-primary">Browse the catalogue <FaArrowRight aria-hidden="true" /></Link>
          </Reveal>
          <Reveal className="lp-about-photos" delay={100}>
            <img src="/shop1.jpg" alt="Inside one of our shops, shelves stocked with TotalEnergies lubricants" width="640" height="640" loading="lazy" />
            <img src="/shop2.jpg" alt="TotalEnergies lubricants displayed in one of our shops" width="640" height="640" loading="lazy" />
          </Reveal>
        </div>
      </section>

      <section className="lp-section lp-section-alt">
        <div className="lp-container">
          <Reveal className="lp-section-head">
            <p className="lp-eyebrow">Our ranges</p>
            <h2>Six product families</h2>
          </Reveal>
          <RangeGrid />
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

export default AboutPage;
