export default function manifest() {
  return {
    name: 'Eventora',
    short_name: 'Eventora',
    description: 'Beautifully run events: guests, itineraries, meals, stalls and event-day check-in',
    start_url: '/',
    display: 'standalone',
    background_color: '#f7f5f0',
    theme_color: '#5b5ff0',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
