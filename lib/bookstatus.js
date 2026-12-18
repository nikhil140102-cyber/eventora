// The statuses of a cab, flight or stay entry in the Itinerary. "Not booked" is for something that still has to be arranged.
// Not a 'use server' file: it only holds plain values that pages, actions and downloads share.
export const BOOKING_STATUS = ['booked', 'not_booked', 'changed', 'delayed', 'cancelled'];
export const STATUS_LABEL = { booked: 'Booked', not_booked: 'Not booked', changed: 'Changed', delayed: 'Delayed', cancelled: 'Cancelled' };
export const statusLabel = (s) => STATUS_LABEL[s] || String(s || '');

// How many people share the room, for a stay.
export const OCCUPANCY = ['Single', 'Double', 'Triple', 'Quad'];
