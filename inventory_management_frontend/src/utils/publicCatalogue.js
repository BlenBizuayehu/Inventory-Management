// Product data for the public website. Names, categories and catalogue links come from
// src/data/totalenergies-catalogue.json, a copy of the backend's verified catalogue file
// (a test keeps the two identical). The catalogue lists no specifications, so the site
// shows only the name, the SAE viscosity grade when the name contains one, and the category.
import catalogue from '../data/totalenergies-catalogue.json';

export const CATALOGUE_SOURCE = catalogue.catalogueSource;
export const CATALOGUE_CHECKED_ON = catalogue.verifiedOn;

const slug = (text) => String(text).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// "QUARTZ 5000 SL 20W-50" -> "20W-50"; names without an SAE grade return ''.
export const viscosityOf = (name = '') => {
  const match = String(name).match(/\b\d{1,2}W-?\d{2,3}\b/i);
  return match ? match[0].toUpperCase() : '';
};

// One sentence per category describing what that kind of product is for. These describe
// the product type only; they make no claims about any individual product.
export const CATEGORY_INFO = {
  'Passenger Car Engine Oil': 'Engine oil for petrol and diesel passenger cars and light vans.',
  'Heavy Duty Engine Oil': 'Engine oil for trucks, buses and other commercial diesel vehicles.',
  'Motorcycle Engine Oil': 'Two-stroke and four-stroke oils for motorcycle engines.',
  'Transmission & Gear Oil': 'Automatic transmission fluids and gear oils for vehicle gearboxes and axles.',
  'Drivetrain & Hydraulic Fluids (Off-Road)': 'Transmission, drivetrain and hydraulic fluids for off-road and construction equipment.',
  'Brake, Coolant & Specialty Fluids': 'Brake fluid, coolant and other specialty fluids for vehicle systems.',
  Greases: 'Greases for bearings, chassis points and other parts that need a lubricant that stays in place.',
  'Industrial Gear Oil': 'Oils for enclosed industrial gearboxes.',
  'Hydraulic Oil': 'Fluids for hydraulic systems in machinery and equipment.',
  'Compressor Oil': 'Oils for air compressors.',
  'Turbine Oil': 'Oils for turbines and similar circulating systems.',
};

export const PRODUCTS = catalogue.products.map((p) => ({
  key: p.catalogueKey,
  name: p.name,
  category: p.category,
  categorySlug: slug(p.category),
  brand: p.brand,
  grade: viscosityOf(p.name),
  sourceUrl: p.sourceUrl,
}));

export const CATEGORIES = [...new Set(PRODUCTS.map((p) => p.category))].map((name) => ({
  name,
  slug: slug(name),
  count: PRODUCTS.filter((p) => p.category === name).length,
}));

const inCategories = (names) => (p) => names.includes(p.category);

// The six product families shown on the home page. `example` is a real catalogue product,
// used to draw the family's package illustration.
export const RANGES = [
  {
    key: 'quartz', name: 'QUARTZ', label: 'Passenger car engine oils', categories: ['Passenger Car Engine Oil'],
    example: 'QUARTZ 5000 SL 20W-50', text: 'Engine oils for everyday cars and light vans, in a choice of viscosity grades.',
  },
  {
    key: 'rubia', name: 'RUBIA', label: 'Heavy-duty diesel engine oils', categories: ['Heavy Duty Engine Oil'],
    example: 'RUBIA TIR 7400 15W-40', text: 'Engine oils for trucks, buses and commercial fleets.',
  },
  {
    key: 'hi-perf', name: 'HI-PERF', label: 'Motorcycle lubricants', categories: ['Motorcycle Engine Oil'],
    example: 'HI-PERF 4T 500 20W-50 (SL)', text: 'Oils for two-stroke and four-stroke motorcycle engines.',
  },
  {
    key: 'fluidmatic', name: 'FLUIDMATIC', label: 'Automatic transmission fluids', categories: ['Transmission & Gear Oil'],
    example: 'FLUIDMATIC ATX', text: 'Automatic transmission fluids, listed alongside our manual gear and axle oils.',
  },
  {
    key: 'azolla-carter', name: 'AZOLLA / CARTER', label: 'Hydraulic and industrial lubricants',
    categories: ['Hydraulic Oil', 'Industrial Gear Oil', 'Compressor Oil', 'Turbine Oil'],
    example: 'AZOLLA ZS 46', text: 'Hydraulic oils, industrial gear oils and other lubricants for plant and machinery.',
  },
  {
    key: 'multis', name: 'MULTIS', label: 'Greases', categories: ['Greases'],
    example: 'MULTIS EP 2', text: 'Greases in several consistency grades for bearings and general lubrication.',
  },
].map((r) => ({ ...r, count: PRODUCTS.filter(inCategories(r.categories)).length }));

// "What do you need it for?" Each application maps to catalogue categories.
export const APPLICATIONS = [
  { key: 'passenger', title: 'Passenger vehicles', text: 'Cars, SUVs and light vans.', categories: ['Passenger Car Engine Oil', 'Transmission & Gear Oil', 'Brake, Coolant & Specialty Fluids'] },
  { key: 'heavy-duty', title: 'Heavy-duty transport', text: 'Trucks, buses and fleets.', categories: ['Heavy Duty Engine Oil', 'Transmission & Gear Oil'] },
  { key: 'motorcycle', title: 'Motorcycles', text: 'Two-stroke and four-stroke engines.', categories: ['Motorcycle Engine Oil'] },
  { key: 'industrial', title: 'Industrial machinery', text: 'Gearboxes, compressors and turbines.', categories: ['Industrial Gear Oil', 'Compressor Oil', 'Turbine Oil', 'Greases'] },
  { key: 'hydraulic', title: 'Hydraulic systems', text: 'Machinery and off-road equipment.', categories: ['Hydraulic Oil', 'Drivetrain & Hydraulic Fluids (Off-Road)'] },
  { key: 'gearbox', title: 'Gearboxes and transmissions', text: 'Vehicle and industrial gear systems.', categories: ['Transmission & Gear Oil', 'Industrial Gear Oil'] },
].map((a) => ({ ...a, count: PRODUCTS.filter(inCategories(a.categories)).length }));

export const rangeByKey = (key) => RANGES.find((r) => r.key === key) || null;
export const applicationByKey = (key) => APPLICATIONS.find((a) => a.key === key) || null;
export const categoryBySlug = (value) => CATEGORIES.find((c) => c.slug === value) || null;
export const productByKey = (key) => PRODUCTS.find((p) => p.key === key) || null;

// Products matching the catalogue page's filters: a family (?range=), an application
// (?use=), a category (?category=) and free text (?q=).
export const filterProducts = ({ range, use, category, q } = {}) => {
  let names = null;
  if (range && rangeByKey(range)) names = rangeByKey(range).categories;
  else if (use && applicationByKey(use)) names = applicationByKey(use).categories;
  else if (category && categoryBySlug(category)) names = [categoryBySlug(category).name];
  const text = String(q || '').trim().toLowerCase();
  return PRODUCTS.filter((p) => (!names || names.includes(p.category))
    && (!text || p.name.toLowerCase().includes(text) || p.category.toLowerCase().includes(text)));
};

// A few products for the home page: the first product of each listed category.
const FEATURED_CATEGORIES = [
  'Passenger Car Engine Oil', 'Heavy Duty Engine Oil', 'Motorcycle Engine Oil', 'Transmission & Gear Oil',
  'Hydraulic Oil', 'Industrial Gear Oil', 'Greases', 'Drivetrain & Hydraulic Fluids (Off-Road)',
];
export const FEATURED = FEATURED_CATEGORIES.map((c) => PRODUCTS.find((p) => p.category === c)).filter(Boolean);

// Groups for the featured-products filter chips.
export const FEATURED_GROUPS = [
  { key: 'all', label: 'All' },
  { key: 'vehicle', label: 'Vehicles', categories: ['Passenger Car Engine Oil', 'Heavy Duty Engine Oil', 'Motorcycle Engine Oil', 'Transmission & Gear Oil'] },
  { key: 'industrial', label: 'Industrial', categories: ['Hydraulic Oil', 'Industrial Gear Oil', 'Drivetrain & Hydraulic Fluids (Off-Road)'] },
  { key: 'grease', label: 'Greases', categories: ['Greases'] },
];
