import { FaArrowRight } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { PackageArt } from '../system/ProductImage';
import { RANGES } from '../../utils/publicCatalogue';
import Reveal from './Reveal';

// The six product families, each linking to its products in the catalogue.
export default function RangeGrid() {
  return (
    <div className="lp-ranges">
      {RANGES.map((r, i) => (
        <Reveal as="article" key={r.key} className={`lp-range lp-range-${r.key}`} delay={i * 60}>
          <Link to={`/products?range=${r.key}`} className="lp-range-link">
            <div className="lp-range-art"><PackageArt name={r.example} category={r.categories[0]} /></div>
            <div className="lp-range-body">
              <span className="lp-range-label">{r.label}</span>
              <h3>{r.name}</h3>
              <p>{r.text}</p>
              <span className="lp-range-more">{r.count} products <FaArrowRight aria-hidden="true" /></span>
            </div>
          </Link>
        </Reveal>
      ))}
    </div>
  );
}
