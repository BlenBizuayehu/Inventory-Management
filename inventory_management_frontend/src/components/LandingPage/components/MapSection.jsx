import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapContainer, Marker, TileLayer } from 'react-leaflet';
import './MapSection.css';

// Leaflet's default marker images do not resolve through the bundler, so point at the CDN copies.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.3/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.3/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.3/dist/images/marker-shadow.png',
});

// The location already shown on the site.
const POSITION = [11.1450950, 39.6345295];

const MapSection = () => (
  <div className="lp-map">
    <MapContainer center={POSITION} zoom={14} scrollWheelZoom={false} className="lp-map-canvas">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Marker position={POSITION} title="Our location" />
    </MapContainer>
  </div>
);

export default MapSection;
