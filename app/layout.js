import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './globals.css';
import ConfirmGuard from '@/components/ConfirmGuard.js';
import CardFold from '@/components/CardFold.js';
import Feedback from '@/components/Feedback.js';

export const metadata = { title: 'Eventora', description: 'Beautifully run events: guests, itineraries, meals, stalls and event-day check-in' };
export const viewport = { themeColor: '#5b5ff0' };

// Runs before the page paints: use the saved choice, otherwise the device's own light or dark setting.
const THEME_SCRIPT = "(function(){try{var t=localStorage.getItem('eventora-theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}<ConfirmGuard /><CardFold /><Feedback /></body>
    </html>
  );
}
