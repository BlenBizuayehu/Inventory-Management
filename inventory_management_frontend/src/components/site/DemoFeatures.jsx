import { FaBoxes, FaCashRegister, FaChartBar, FaHandHoldingUsd, FaTruckMoving, FaUsersCog, FaWarehouse } from 'react-icons/fa';
import Reveal from './Reveal';

// What a visitor can look at in the demo application.
const FEATURES = [
  { icon: FaBoxes, title: 'Products and catalogue', text: 'Browse products by category, with pack sizes, reorder levels and prices.' },
  { icon: FaWarehouse, title: 'Inventory and stock', text: 'See stock by store and shop, batch by batch, with low-stock alerts.' },
  { icon: FaCashRegister, title: 'Sales and purchases', text: 'Look through recorded sales and the supplier invoices stock came from.' },
  { icon: FaHandHoldingUsd, title: 'Customer credit', text: 'Follow credit sales, outstanding balances and the payments made against them.' },
  { icon: FaTruckMoving, title: 'Stock transfers', text: 'Trace stock moved from stores to shops, with the full transfer history.' },
  { icon: FaChartBar, title: 'Reports', text: 'Sales, profit, inventory and stock-movement reports, with PDF and Excel export.' },
  { icon: FaUsersCog, title: 'Users and permissions', text: 'See how roles and shop assignments control what each person can do.' },
];

export default function DemoFeatures() {
  return (
    <ul className="lp-features">
      {FEATURES.map((feature, i) => {
        const { icon: Icon, title, text } = feature;
        return (
        <Reveal as="li" key={title} className="lp-feature" delay={i * 50}>
          <span className="lp-feature-icon"><Icon aria-hidden="true" /></span>
          <div>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        </Reveal>
        );
      })}
    </ul>
  );
}
