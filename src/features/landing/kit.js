/**
 * Shared constants for the public landing page (`Landing.jsx`). The page is always dark, whatever the
 * signed-in theme was, so it reads the dark token set directly instead of `useFx()`.
 */
import { fxTokens, FONT_TEXT, FONT_DISPLAY, FONT_NUM } from '../../components/fx/tokens';
import { SERIF } from '../xyro/theme';

export const T = fxTokens('dark');
export { FONT_TEXT, FONT_DISPLAY, FONT_NUM, SERIF };

/** Section accents: one series colour each, used only on small marks (eyebrow dots, tile badges). */
export const ACCENT = {
  green: T.series[0], blue: T.series[1], amber: T.series[2], violet: T.series[3], pink: T.series[4], teal: T.series[5],
};
/** The phone app's lime accent (mobile/src/ui/tokens.ts). */
export const LIME = '#C6F16D';

export const EASE = [0.22, 1, 0.36, 1];
export const MAX_W = 1180;
/** Side padding: 16 px on phones, 24 px on tablets, 32 px on desktops. */
export const GUTTER = { xs: 2, sm: 3, md: 4 };
/** Clears the floating nav when jumping to an anchor. */
export const ANCHOR_OFFSET = 96;

export const GITHUB_URL = 'https://github.com/Sohaib-Sarwar/Fintraxa';
export const MARKET_URL = 'https://sohaib-sarwar.github.io/PSX-MUFAP-MicroService/';

export const NAV_LINKS = [
  { id: 'product', label: 'Product' },
  { id: 'ai', label: 'AI' },
  { id: 'security', label: 'Security' },
  { id: 'data', label: 'Data' },
];

/** Glass for floating elements (nav, chips, play button). */
export const GLASS = {
  background: 'rgba(16,16,18,0.62)',
  backdropFilter: 'blur(20px) saturate(160%)',
  WebkitBackdropFilter: 'blur(20px) saturate(160%)',
  border: '1px solid rgba(255,255,255,0.10)',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 20px 50px -24px rgba(0,0,0,0.9)',
};

/**
 * Phones use the phone app at /m (index.html sends them there, except a signed-out visitor at "/"), so on a phone
 * the landing page's sign-in and sign-up open the phone app's screens instead of the web ones. Same test as index.html.
 */
export function isPhoneApp() {
  try {
    return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600 && localStorage.getItem('fx-view') !== 'desktop';
  } catch {
    return false;
  }
}
/** Props for a `Cta` that signs in or signs up: an app route on the web, a full page load into /m on a phone. */
export const authLink = (kind, phone) => (phone
  ? { href: kind === 'signup' ? '/m/sign-up' : '/m' }
  : { to: kind === 'signup' ? '/signup' : '/login' });

/** White text that dims slightly towards its foot, like lit metal; plain white where clip-text is missing. */
export const headingInk = {
  color: T.ink,
  '@supports (-webkit-background-clip: text)': {
    backgroundImage: 'linear-gradient(180deg, #ffffff 0%, #ffffff 45%, rgba(255,255,255,0.66) 100%)',
    WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent',
  },
};

/** Smooth-scroll to a section (instant when the reader asked for less motion). */
export function scrollToId(id, reduce) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - (id === 'top' ? 0 : ANCHOR_OFFSET);
  window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
}
