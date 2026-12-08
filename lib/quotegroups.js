// The four sub-tabs of "Budget and quotes". A quote's category is free text, so each tab owns a list of categories;
// anything that matches none of them (Flights, AV and so on) is shown under "Other" so no quote is ever hidden.
export const QUOTE_TABS = [
  { key: 'venue', label: 'Venue and hotels', cats: ['Venue', 'Hotel', 'Banquet hall', 'Resort'], blurb: 'Venues, banquet halls and hotel stays.' },
  { key: 'meals', label: 'Meals and drinks', cats: ['Dinner', 'Cocktails', 'Lunch', 'Breakfast', 'Tea and snacks', 'Catering'], blurb: 'Dinner, cocktails, lunch, tea and every other food and drink quote.' },
  { key: 'gifts', label: 'Gifts', cats: ['Gifts', 'Return gifts', 'Welcome kit'], blurb: 'Return gifts, welcome kits and hampers.' },
  { key: 'cabs', label: 'Cab vendors', cats: ['Cab', 'Cabs', 'Cab service', 'Airport transfer', 'Tempo traveller', 'Bus'], blurb: 'Cab, airport transfer and bus vendors for guest pick-ups and drops.' },
];
export const OTHER_TAB = { key: 'other', label: 'Other', cats: [], blurb: 'Quotes in any other category.' };
const low = (s) => String(s || '').trim().toLowerCase();

export function tabOfCategory(category) {
  const c = low(category);
  return (QUOTE_TABS.find((t) => t.cats.some((x) => low(x) === c)) || OTHER_TAB).key;
}
export function tabByKey(key) {
  return QUOTE_TABS.find((t) => t.key === key) || (key === 'other' ? OTHER_TAB : QUOTE_TABS[0]);
}
