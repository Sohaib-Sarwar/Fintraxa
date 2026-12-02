import { useEffect, useRef, useState } from 'react';
import { Box, GlobalStyles } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, ArrowUpRight, ChevronRight, Play, Zap } from 'lucide-react';
import { Cta } from './parts';
import { Bento, Demo, FinalCta, HonestAi, Marquee, MarketData, Security, Stats, LogoCloud } from './sections';
import PhoneShowcase from './PhoneShowcase';
import {
  T, GLASS, MAX_W, GUTTER, NAV_LINKS, GITHUB_URL, MARKET_URL, FONT_DISPLAY, FONT_NUM, FONT_TEXT, SERIF, headingInk, scrollToId,
  authLink, isPhoneApp,
} from './kit';

/**
 * The public landing page at "/" for signed-out visitors (signed in, "/" is still the app).
 * Always dark. Lazy-loaded from App.jsx, outside AppLayout, so no Xyro orb or app chrome.
 *
 * Motion: the hero enters with CSS keyframes (its resting style is the visible end state, so a
 * background tab never shows an empty page; see components/motion/Reveal.jsx); sections reveal on
 * scroll with framer-motion; the hero screenshot flattens from a tilt as you scroll. With reduced
 * motion everything renders in place and nothing moves with the scroll.
 */

/** Hero buttons: full size from tablets up, a little tighter on phones so both sit on one line. */
const HERO_CTA = { height: { xs: 46, sm: 50 }, px: { xs: 2.25, sm: 3 }, fontSize: { xs: '0.92rem', sm: '0.98rem' } };

/** CSS entrance for the hero, `d` seconds in. */
const enter = (d) => ({ animation: `lpRise 1s cubic-bezier(.22,1,.36,1) ${d}s both` });

/**
 * The app pins scrolling to <body> (html is overflow: hidden, see index.css). A marketing page wants the
 * document to scroll: mobile browsers collapse their toolbars, anchors and scroll-linked motion use the
 * window. Global styles go in while the page is mounted (emotion inserts them during render, before any
 * scroll hook measures) and leave with it. `position` because scroll-linked motion measures targets against
 * the scrolling root, which must not be static.
 */
const DOCUMENT_SCROLL = {
  html: { overflow: 'auto !important', height: 'auto !important', position: 'relative', background: '#000 !important' },
  body: { overflow: 'visible !important', height: 'auto !important', background: '#000 !important' },
};

function Logo({ onClick }) {
  return (
    <Box component="a" href="/" onClick={onClick} aria-label="Fintraxa, back to the top"
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, textDecoration: 'none', borderRadius: '999px', pr: 1, '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 2 } }}>
      <Box component="img" src="/brand/mark-256.png" alt="" width={30} height={30} sx={{ display: 'block' }} />
      <Box component="span" sx={{ fontFamily: FONT_DISPLAY, fontWeight: 800, fontSize: '1.08rem', letterSpacing: '-0.03em', color: '#f5efe7' }}>Fintraxa</Box>
    </Box>
  );
}

function Nav({ phone }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const [solid, setSolid] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setSolid(y > 24));
  const jump = (id) => (e) => { e.preventDefault(); scrollToId(id, reduce); };
  return (
    <Box component="nav" aria-label="Main" sx={{ position: 'fixed', top: { xs: 10, md: 14 }, left: 0, right: 0, zIndex: 50, px: { xs: 1.25, md: 2 }, pointerEvents: 'none', ...enter(0) }}>
      <Box sx={{
        pointerEvents: 'auto', maxWidth: 1120, mx: 'auto', height: { xs: 54, md: 60 }, borderRadius: '999px', display: 'flex', alignItems: 'center', gap: 1,
        pl: { xs: 1, md: 1.5 }, pr: { xs: 0.75, md: 1 },
        background: solid ? 'rgba(12,12,13,0.72)' : 'rgba(255,255,255,0.025)',
        border: `1px solid ${solid ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.06)'}`,
        backdropFilter: 'blur(20px) saturate(160%)', WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        boxShadow: solid ? '0 18px 40px -20px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,255,255,0.06)' : 'none',
        transition: 'background .35s ease, border-color .35s ease, box-shadow .35s ease',
      }}>
        <Logo onClick={jump('top')} />
        <Box component="ul" sx={{ display: { xs: 'none', md: 'flex' }, flex: 1, justifyContent: 'center', gap: 0.5, m: 0, p: 0, listStyle: 'none' }}>
          {NAV_LINKS.map((l) => (
            <li key={l.id}>
              <Box component="a" href={`#${l.id}`} onClick={jump(l.id)} sx={{
                display: 'inline-flex', alignItems: 'center', height: 36, px: 1.75, borderRadius: '999px', textDecoration: 'none',
                fontFamily: FONT_TEXT, fontSize: '0.9rem', fontWeight: 500, color: T.ink2, transition: 'color .25s, background-color .25s',
                '&:hover': { color: T.ink, bgcolor: 'rgba(255,255,255,0.06)' }, '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 1 },
              }}>{l.label}</Box>
            </li>
          ))}
        </Box>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: { xs: 0.25, sm: 0.75 } }}>
          <Cta {...authLink('signin', phone)} variant="text" size="sm" sx={{ display: 'none', '@media (min-width:360px)': { display: 'inline-flex' } }}>Sign in</Cta>
          <Cta {...authLink('signup', phone)} size="sm">Create account</Cta>
        </Box>
      </Box>
    </Box>
  );
}

/** Diversification score ring (the AI Copilot tile, in miniature). */
function ScoreRing({ value }) {
  const r = 17; const c = 2 * Math.PI * r;
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
      <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="4.5" />
      <circle cx="23" cy="23" r={r} fill="none" stroke={T.warn} strokeWidth="4.5" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 23 23)" />
      <text x="23" y="27.5" textAnchor="middle" fontFamily={FONT_NUM} fontWeight="700" fontSize="13" fill={T.ink}>{value}</text>
    </svg>
  );
}

function Hero({ onWatch, phone }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  // The product shot starts tipped back and settles flat as the page scrolls; the chips drift at their own pace.
  const rotateX = useTransform(scrollY, [0, 560], [18, 0]);
  const scale = useTransform(scrollY, [0, 560], [0.93, 1]);
  const chipA = useTransform(scrollY, [0, 800], [0, -110]);
  const chipB = useTransform(scrollY, [0, 800], [0, -190]);

  return (
    <Box component="header" id="top" sx={{ position: 'relative', pt: { xs: 15, md: 21 }, px: GUTTER, textAlign: 'center', overflow: 'clip' }}>
      {/* a fine grid and a soft light from above; no colour */}
      <Box aria-hidden sx={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        backgroundImage: 'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)',
        backgroundSize: '72px 72px', backgroundPosition: 'center top',
        maskImage: 'radial-gradient(ellipse 70% 55% at 50% 0%, #000 20%, transparent 75%)', WebkitMaskImage: 'radial-gradient(ellipse 70% 55% at 50% 0%, #000 20%, transparent 75%)',
      }} />
      <Box aria-hidden sx={{ position: 'absolute', top: -260, left: '50%', width: 1100, height: 720, ml: '-550px', pointerEvents: 'none',
        background: 'radial-gradient(closest-side, rgba(255,255,255,0.09), transparent)' }} />

      <Box sx={{ position: 'relative', maxWidth: 900, mx: 'auto' }}>
        <Box component="a" href="#ai" onClick={(e) => { e.preventDefault(); scrollToId('ai', reduce); }} sx={{
          display: 'inline-flex', alignItems: 'center', gap: 1, height: 34, pl: 0.5, pr: 1.5, borderRadius: '999px', textDecoration: 'none',
          bgcolor: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.10)', color: T.ink2, fontFamily: FONT_TEXT, fontSize: '0.84rem',
          transition: 'border-color .3s, color .3s', '&:hover': { borderColor: 'rgba(255,255,255,0.22)', color: T.ink, '& svg': { transform: 'translateX(2px)' } },
          '& svg': { transition: 'transform .3s' }, '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 2 }, ...enter(0.05),
        }}>
          <Box component="span" sx={{ height: 26, px: 1.25, borderRadius: '999px', display: 'inline-flex', alignItems: 'center', bgcolor: T.posSoft, color: T.pos, fontWeight: 600, fontSize: '0.76rem' }}>New</Box>
          <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>AI Copilot, grounded in your exact figures</Box>
          <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>AI Copilot, on your figures</Box>
          <ChevronRight size={15} />
        </Box>

        <Box component="h1" sx={{ m: 0, mt: 3.5, fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.05em', lineHeight: 0.98,
          fontSize: { xs: 'clamp(2.3rem, 10.6vw, 3rem)', sm: '4.2rem', md: '5.6rem' } }}>
          <Box component="span" sx={{ display: 'block', ...headingInk, ...enter(0.12) }}>Your money,</Box>
          <Box component="span" sx={{ display: 'block', pb: '0.06em', ...headingInk, ...enter(0.22) }}>
            <Box component="em" sx={{ fontFamily: SERIF, fontStyle: 'italic', fontWeight: 500, letterSpacing: '-0.035em', pr: '0.04em' }}>explained</Box> by AI.
          </Box>
        </Box>

        <Box component="p" sx={{ m: 0, mt: 3, mx: 'auto', maxWidth: 620, color: T.ink2, fontFamily: FONT_TEXT, fontSize: { xs: '1.02rem', md: '1.18rem' }, lineHeight: 1.55, textWrap: 'balance', ...enter(0.32) }}>
          PSX shares, mutual funds, dividends and spending in one place, with an assistant that answers from your exact numbers.
        </Box>

        <Box sx={{ mt: 4.5, display: 'flex', gap: 1.25, justifyContent: 'center', flexWrap: 'wrap', ...enter(0.42) }}>
          <Cta {...authLink('signup', phone)} size="lg" icon={<ArrowRight size={17} />} sx={HERO_CTA}>Create account</Cta>
          <Cta onClick={onWatch} size="lg" variant="glass" startIcon={<Play size={14} fill="currentColor" />} sx={HERO_CTA}>Watch demo</Cta>
        </Box>
      </Box>

      {/* the product, tipped back and settling flat */}
      <Box sx={{ position: 'relative', mt: { xs: 8, md: 11 }, maxWidth: MAX_W, mx: 'auto', ...enter(0.55) }}>
        <Box aria-hidden sx={{ position: 'absolute', top: '-8%', left: '12%', right: '12%', height: '55%', pointerEvents: 'none',
          background: 'radial-gradient(ellipse 50% 60% at 50% 0%, rgba(255,255,255,0.13), transparent 70%)', filter: 'blur(10px)' }} />
        <Box sx={{ perspective: '2200px' }}>
          <Box component={motion.div} style={reduce ? undefined : { rotateX, scale }} sx={{
            position: 'relative', transformOrigin: '50% 0%', p: { xs: '4px', md: '8px' }, borderRadius: { xs: '12px', md: '22px' },
            bgcolor: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.10)',
            boxShadow: '0 80px 160px -60px rgba(0,0,0,1), inset 0 1px 0 rgba(255,255,255,0.08)',
            '&::before': { content: '""', position: 'absolute', top: -1, left: '18%', right: '18%', height: '1px', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.65), transparent)' },
          }}>
            <Box component="img" src="/landing/home.webp" alt="Fintraxa Home: net worth, holdings value by month and allocation by fund and stock (demo figures)"
              width={1440} height={900} fetchPriority="high" decoding="async"
              sx={{ display: 'block', width: '100%', height: 'auto', borderRadius: { xs: '9px', md: '15px' } }} />
          </Box>
        </Box>

        {/* floating chips (wide screens) */}
        <Box component={motion.div} style={reduce ? undefined : { y: chipA }} sx={{ display: { xs: 'none', md: 'block' }, position: 'absolute', zIndex: 3, top: '58%', left: { md: -12, lg: -52 }, textAlign: 'left' }}>
          <Box sx={{ ...GLASS, ...enter(1), width: 292, borderRadius: '18px', p: 1.75 }}>
            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
              <Box component="img" src="/xyro-orb.webp" alt="" width={30} height={30} sx={{ borderRadius: '50%', flexShrink: 0 }} />
              <Box sx={{ fontFamily: FONT_TEXT, fontSize: '0.88rem', lineHeight: 1.45, color: T.ink }}>
                You have collected <Box component="b" sx={{ fontFamily: FONT_NUM }}>Rs 9,669</Box> in dividends this fiscal year, after tax.
              </Box>
            </Box>
            <Box sx={{ mt: 1.25, pl: '42px', display: 'flex', alignItems: 'center', gap: 0.5, fontFamily: FONT_TEXT, fontSize: '0.72rem', color: T.muted }}>
              <Zap size={12} /> Instant, from your data
            </Box>
          </Box>
        </Box>
        <Box component={motion.div} style={reduce ? undefined : { y: chipB }} sx={{ display: { xs: 'none', md: 'block' }, position: 'absolute', zIndex: 3, top: '40%', right: { md: -12, lg: -44 }, textAlign: 'left' }}>
          <Box sx={{ ...GLASS, ...enter(1.15), width: 238, borderRadius: '18px', p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <ScoreRing value={60} />
            <Box sx={{ fontFamily: FONT_TEXT }}>
              <Box sx={{ fontSize: '0.86rem', fontWeight: 600, color: T.ink }}>Diversification</Box>
              <Box sx={{ fontSize: '0.74rem', color: T.muted, mt: 0.25 }}>Moderately concentrated</Box>
            </Box>
          </Box>
        </Box>

        {/* the shot dissolves into the page */}
        <Box aria-hidden sx={{ position: 'absolute', left: -2, right: -2, bottom: -2, height: '42%', zIndex: 2, pointerEvents: 'none', background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, #000 92%)' }} />
      </Box>
    </Box>
  );
}

function Footer({ phone }) {
  const reduce = useReducedMotion();
  const link = { fontFamily: FONT_TEXT, fontSize: '0.88rem', color: T.ink2, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 0.5, transition: 'color .25s', '&:hover': { color: T.ink }, '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 2 } };
  return (
    <Box component="footer" sx={{ px: GUTTER, py: { xs: 5, md: 6 }, borderTop: `1px solid ${T.border}` }}>
      <Box sx={{ maxWidth: MAX_W, mx: 'auto', display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', justifyContent: 'space-between', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
          <Logo onClick={(e) => { e.preventDefault(); scrollToId('top', reduce); }} />
          <Box component="span" sx={{ fontFamily: FONT_TEXT, fontSize: '0.84rem', color: T.muted }}>© 2026 Fintraxa</Box>
        </Box>
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: 2.5, sm: 3.5 } }}>
          <li><Box component="a" href={GITHUB_URL} target="_blank" rel="noopener noreferrer" sx={link}>GitHub <ArrowUpRight size={14} /></Box></li>
          <li><Box component="a" href={MARKET_URL} target="_blank" rel="noopener noreferrer" sx={link}>Market data <ArrowUpRight size={14} /></Box></li>
          <li>{phone ? <Box component="a" href="/m" sx={link}>Sign in</Box> : <Box component={RouterLink} to="/login" sx={link}>Sign in</Box>}</li>
        </Box>
      </Box>
    </Box>
  );
}

export default function Landing() {
  const reduce = useReducedMotion();
  const demo = useRef(null);
  const [phone] = useState(isPhoneApp);
  useEffect(() => {
    const prev = document.title;
    document.title = 'Fintraxa: your money, explained by AI';
    return () => { document.title = prev; window.scrollTo(0, 0); };
  }, []);
  // Watch demo: bring the video up and start it within the same click (Safari needs the gesture).
  const watch = () => { scrollToId('demo', reduce); demo.current?.play(); };

  return (
    <Box sx={{
      position: 'relative', minHeight: '100dvh', bgcolor: '#000', color: T.ink, fontFamily: FONT_TEXT, overflowX: 'clip',
      '@keyframes lpRise': {
        from: { opacity: 0, transform: 'translateY(18px)', filter: 'blur(8px)' },
        to: { opacity: 1, transform: 'none', filter: 'none' },
      },
      '& ::selection': { background: 'rgba(255,255,255,0.22)', color: '#fff' },
      '& section[id], & header[id]': { scrollMarginTop: '96px' },
    }}>
      <GlobalStyles styles={DOCUMENT_SCROLL} />
      <Nav phone={phone} />
      <Box component="main">
        <Hero onWatch={watch} phone={phone} />
        <Marquee />
        <LogoCloud />
        <Demo ref={demo} />
        <Bento />
        <PhoneShowcase />
        <HonestAi />
        <Stats />
        <Security />
        <MarketData />
        <FinalCta phone={phone} />
      </Box>
      <Footer phone={phone} />
    </Box>
  );
}
