// The kinds of meal an event can plan. Shared by the Meals page and the Add an entry dialog.
export const MEAL_TYPES = ['Breakfast', 'Lunch', 'High tea', 'Cocktails', 'Dinner', 'Snacks', 'Other'];

// The Date box of a meal has no time: a day such as 2027-03-18 is kept as the start of that day (event time zone).
// A full date and time from an older form is still understood.
export const mealStart = (fromInput, s) => fromInput(/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? `${s}T00:00` : s);

// Where a kind of meal falls in the day (minutes after midnight), only so a day's plan lists it in a sensible place. It is never shown as a time.
export const MEAL_SORT_MIN = { Breakfast: 480, Lunch: 780, 'High tea': 1020, Cocktails: 1140, Dinner: 1200, Snacks: 960, Other: 720 };
