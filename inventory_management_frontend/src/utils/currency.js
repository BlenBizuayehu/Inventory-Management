// The currency configured in Settings, loaded once and shared by every page.
import { useEffect, useState } from 'react';
import api from '../api';

export const DEFAULT_CURRENCY = 'ETB';
let pending = null;

export const loadCurrency = () => {
  if (!pending) {
    pending = api.get('/settings')
      .then((res) => res?.data?.data?.currency || DEFAULT_CURRENCY)
      .catch(() => { pending = null; return DEFAULT_CURRENCY; });
  }
  return pending;
};

export const useCurrency = () => {
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  useEffect(() => {
    let live = true;
    loadCurrency().then((value) => { if (live) setCurrency(value); });
    return () => { live = false; };
  }, []);
  return currency;
};
