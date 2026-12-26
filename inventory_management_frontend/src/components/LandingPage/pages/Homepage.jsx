import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  FaArrowRight, FaBookOpen, FaCar, FaCogs, FaIndustry, FaMotorcycle, FaPlayCircle, FaSlidersH, FaThermometerHalf, FaTint, FaTruck,
} from 'react-icons/fa';
import { Link, useLocation } from 'react-router-dom';
import DemoFeatures from '../../site/DemoFeatures';
import ProductTile from '../../site/ProductTile';
import RangeGrid from '../../site/RangeGrid';
import Reveal from '../../site/Reveal';
import SiteFooter from '../../site/SiteFooter';
import { PackageArt } from '../../system/ProductImage';
import {
  APPLICATIONS, CATEGORIES, FEATURED, FEATURED_GROUPS, PRODUCTS, RANGES,
} from '../../../utils/publicCatalogue';
import '../../site/site.css';

// Leaflet loads only when the visit section renders.
const MapSection = lazy(() => import('../components/MapSection'));

const APPLICATION_ICONS = {
  passenger: FaCar, 'heavy-duty': FaTruck, motorcycle: FaMotorcycle, industrial: FaIndustry, hydraulic: FaTint, gearbox: FaCogs,
};

const GUIDE = [
  {
    icon: FaBookOpen,
    title: 'Start with the manufacturer',
    text: 'Your vehicle handbook or equipment manual states the oil type, viscosity grade and performance standard it needs. That recommendation comes first.',
  },
  {
    icon: FaSlidersH,
    title: 'Read the viscosity grade',
    text: 'In a grade such as 20W-50, the figure before the W describes how the oil flows when cold and the figure after describes its thickness at operating temperature.',
  },
  {
    icon: FaCogs,
    title: 'Match the product to the job',
    text: 'Engine oils, gear oils, hydraulic fluids and greases do different jobs. They are not interchangeable, so choose the type made for the system you are servicing.',
  },
  {
    icon: FaThermometerHalf,
    title: 'Think about operating conditions',
    text: 'Heavy loads, dust, heat and frequent short trips are harder on lubricants. Manufacturers often give separate guidance for severe service, so check it.',
  },
];

// Scrolls to a section when the page is opened at /#section.
function useScrollToHash() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1));
    if (target && target.scrollIntoView) target.scrollIntoView({ block: 'start' });
  }, [hash]);
}

function Hero() {
  return (
    <section className="lp-hero" aria-labelledby="hero-title">
      <div className="lp-hero-bg" aria-hidden="true" />
      <div className="lp-container lp-hero-grid">
        <div className="lp-hero-copy">
          <p className="lp-hero-kicker"><span className="lp-hero-dot" aria-hidden="true" /> TotalEnergies lubricants distributor</p>
          <h1 id="hero-title">Powering Performance. <span>Protecting Every Journey.</span></h1>
          <p className="lp-hero-lead">
            Explore a comprehensive range of automotive, commercial and industrial lubricants designed to support
            performance, reliability and everyday operations.
          </p>
          <div className="lp-hero-actions">
            <Link to="/products" className="lp-btn lp-btn-primary lp-btn-lg">Explore Our Products <FaArrowRight aria-hidden="true" /></Link>
            <Link to="/demo" className="lp-btn lp-btn-ghost lp-btn-lg"><FaPlayCircle aria-hidden="true" /> Try the live demo</Link>
          </div>
          <a href="#ranges" className="lp-hero-link">Discover Our Product Ranges <FaArrowRight aria-hidden="true" /></a>
          <dl className="lp-hero-stats">
            <div><dt>Products</dt><dd>{PRODUCTS.length}</dd></div>
            <div><dt>Categories</dt><dd>{CATEGORIES.length}</dd></div>
            <div><dt>Product families</dt><dd>{RANGES.length}</dd></div>
          </dl>
        </div>
        <figure className="lp-hero-visual">
          <div className="lp-hero-photo">
            <img src="/total2.jpg" alt="A row of TotalEnergies QUARTZ engine oil containers" width="1080" height="442" fetchPriority="high" />
          </div>
          <div className="lp-hero-shop">
            <img src="/shop2.jpg" alt="Inside our lubricant shop: shelves stocked with TotalEnergies products" width="640" height="640" loading="lazy" />
            <span>Our shop</span>
          </div>
          <figcaption className="lp-sr-only">TotalEnergies QUARTZ engine oils, and the inside of our shop.</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Ranges() {
  return (
    <section className="lp-section" id="ranges">
      <div className="lp-container">
        <Reveal className="lp-section-head">
          <p className="lp-eyebrow">Product ranges</p>
          <h2>Six families, one trusted brand</h2>
          <p>From everyday cars to heavy machinery, each range is made for a different kind of work.</p>
        </Reveal>
        <RangeGrid />
      </div>
    </section>
  );
}

function About() {
  return (
    <section className="lp-section lp-section-alt" id="about">
      <div className="lp-container lp-about">
        <Reveal className="lp-about-copy">
          <p className="lp-eyebrow">About us</p>
          <h2>The Right Lubricant for Every Application</h2>
          <p>
            Birhane Teferi supplies TotalEnergies lubricants to customers in Ethiopia. Whether you look after a family
            car, run a fleet of trucks, ride a motorcycle or keep industrial equipment running, there is a product in
            our range made for the job.
          </p>
          <ul className="lp-about-list">
            <li><strong>Automotive.</strong> Engine oils, transmission fluids, brake fluid and coolant for cars and light vans.</li>
            <li><strong>Transport.</strong> Heavy-duty engine oils and gear oils for trucks, buses and fleets.</li>
            <li><strong>Motorcycles.</strong> Oils for two-stroke and four-stroke engines.</li>
            <li><strong>Industry.</strong> Hydraulic, gear, compressor and turbine oils, and greases.</li>
          </ul>
          <Link to="/about" className="lp-text-link">More about us <FaArrowRight aria-hidden="true" /></Link>
        </Reveal>
        <Reveal className="lp-about-photos" delay={100}>
          <img src="/shop1.jpg" alt="Inside one of our shops, shelves stocked with TotalEnergies lubricants" width="640" height="640" loading="lazy" />
          <img src="/shop2.jpg" alt="TotalEnergies lubricants displayed in one of our shops" width="640" height="640" loading="lazy" />
        </Reveal>
      </div>
    </section>
  );
}

function Applications() {
  return (
    <section className="lp-section" id="applications">
      <div className="lp-container">
        <Reveal className="lp-section-head">
          <p className="lp-eyebrow">Explore by application</p>
          <h2>What do you need it for?</h2>
          <p>Choose what you are looking after and we will show the products made for it.</p>
        </Reveal>
        <div className="lp-apps">
          {APPLICATIONS.map((a, i) => {
            const Icon = APPLICATION_ICONS[a.key];
            return (
              <Reveal as="div" key={a.key} delay={i * 50}>
                <Link to={`/products?use=${a.key}`} className="lp-app">
                  <span className="lp-app-icon"><Icon aria-hidden="true" /></span>
                  <span className="lp-app-text">
                    <strong>{a.title}</strong>
                    <small>{a.text}</small>
                  </span>
                  <span className="lp-app-count">{a.count} products <FaArrowRight aria-hidden="true" /></span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Guide() {
  return (
    <section className="lp-section lp-section-navy" id="guide">
      <div className="lp-container">
        <Reveal className="lp-section-head">
          <p className="lp-eyebrow">Why the right lubricant matters</p>
          <h2>Four things to check before you choose</h2>
          <p>A short guide to choosing well. When in doubt, follow the manufacturer and ask us in store.</p>
        </Reveal>
        <div className="lp-guide">
          {GUIDE.map((step, i) => {
            const { icon: Icon, title, text } = step;
            return (
            <Reveal as="article" key={title} className="lp-guide-item" delay={i * 70}>
              <span className="lp-guide-step">{String(i + 1).padStart(2, '0')}</span>
              <Icon className="lp-guide-icon" aria-hidden="true" />
              <h3>{title}</h3>
              <p>{text}</p>
            </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Featured() {
  const [group, setGroup] = useState('all');
  const shown = useMemo(() => {
    const g = FEATURED_GROUPS.find((x) => x.key === group);
    return g?.categories ? FEATURED.filter((p) => g.categories.includes(p.category)) : FEATURED;
  }, [group]);

  return (
    <section className="lp-section" id="featured">
      <div className="lp-container">
        <Reveal className="lp-section-head lp-section-head-row">
          <div>
            <p className="lp-eyebrow">Featured products</p>
            <h2>A look at the range</h2>
          </div>
          <div className="lp-chips" role="group" aria-label="Filter featured products">
            {FEATURED_GROUPS.map((g) => (
              <button key={g.key} type="button" className={`lp-chip ${group === g.key ? 'is-active' : ''}`} aria-pressed={group === g.key} onClick={() => setGroup(g.key)}>
                {g.label}
              </button>
            ))}
          </div>
        </Reveal>
        <div className="lp-products lp-products-scroll">
          {shown.map((p) => <ProductTile key={p.key} product={p} />)}
        </div>
        <div className="lp-center">
          <Link to="/products" className="lp-btn lp-btn-outline">View All Products <FaArrowRight aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}

function DemoSection() {
  return (
    <section className="lp-section lp-section-alt" id="demo">
      <div className="lp-container lp-demo">
        <Reveal className="lp-demo-copy">
          <p className="lp-eyebrow">Live demo</p>
          <h2>See the system behind the shops</h2>
          <p>
            Explore a demonstration copy of the stock and sales application built for this business. It is filled
            with sample data: nothing you see in the demo is a real transaction.
          </p>
          <Link to="/demo" className="lp-btn lp-btn-primary"><FaPlayCircle aria-hidden="true" /> Explore Live Demo</Link>
        </Reveal>
        <div className="lp-demo-features">
          <h3 className="lp-sr-only">What you can explore</h3>
          <DemoFeatures />
        </div>
      </div>
    </section>
  );
}

function CatalogueCta() {
  return (
    <section className="lp-cta">
      <Reveal className="lp-container lp-cta-inner">
        <div>
          <h2>Find the Right Product for Your Needs.</h2>
          <p>
            Explore our lubricant range and discover products for passenger vehicles, commercial fleets, motorcycles
            and industrial applications.
          </p>
        </div>
        <Link to="/products" className="lp-btn lp-btn-light">Explore the Catalogue <FaArrowRight aria-hidden="true" /></Link>
      </Reveal>
    </section>
  );
}

function Visit() {
  return (
    <section className="lp-section" id="visit">
      <div className="lp-container lp-visit">
        <Reveal className="lp-visit-copy">
          <p className="lp-eyebrow">Visit us</p>
          <h2>Come and see the range</h2>
          <p>
            Visit us to see the products, check what your vehicle or equipment needs, and buy the right lubricant in
            the size you need.
          </p>
          <div className="lp-visit-actions">
            <Link to="/products" className="lp-btn lp-btn-primary">Browse before you visit</Link>
          </div>
        </Reveal>
        <Reveal className="lp-visit-map" delay={100}>
          <Suspense fallback={<div className="lp-map-placeholder" />}>
            <MapSection />
          </Suspense>
        </Reveal>
      </div>
    </section>
  );
}

function Homepage() {
  useScrollToHash();
  return (
    <div className="lp-site">
      <Hero />
      <Ranges />
      <About />
      <Applications />
      <Featured />
      <Guide />
      <DemoSection />
      <CatalogueCta />
      <Visit />
      <SiteFooter />
    </div>
  );
}

export default Homepage;
