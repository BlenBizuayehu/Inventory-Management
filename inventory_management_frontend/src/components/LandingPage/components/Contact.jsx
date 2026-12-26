import './contact.css'; // Assuming you'll add styles in this file
import { lazy, Suspense } from 'react';

// The map (Leaflet) and the icon set load only when this section renders.
const ContactUs = lazy(() => import('./ContactUs'));
const MapSection = lazy(() => import('./MapSection'));

function Contact() {
  return (
    <section className="contact-section" id="contact-visit">
        <div className="contact-visit-content">
            <Suspense fallback={null}><MapSection/></Suspense>
            <div className="divider"></div> {/* Bold line in the center */}
            <Suspense fallback={null}><ContactUs/></Suspense>
        </div>

    </section>
  );
}

export default Contact;
