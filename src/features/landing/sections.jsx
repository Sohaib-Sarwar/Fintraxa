import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { animate, motion, useInView, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight, ArrowUpRight, Ban, Calculator, CandlestickChart, ChartPie, Check, Coins, KeyRound, Lock, MessageSquareText, Play, ScanLine, ShieldCheck, ShoppingCart, Sparkles,
} from 'lucide-react';
import { Cta, Eyebrow, Rise, Section, SectionHead } from './parts';
import { T, ACCENT, EASE, GLASS, MAX_W, GUTTER, FONT_DISPLAY, FONT_NUM, FONT_TEXT, MARKET_URL, headingInk, authLink } from './kit';

const MONO = "'SFMono-Regular', 'JetBrains Mono', Consolas, 'Liberation Mono', monospace";

/* ────────────────────────── marquee ────────────────────────── */

/** Market bodies, brokers and fund managers (PNG logos in public/landing/logos; logos belong to their owners). */
const BRANDS = [
  ['psx', 'PSX'], ['nccpl', 'NCCPL'], ['akd', 'AKD Securities'], ['ktrade', 'KTrade'], ['topline', 'Topline Securities'],
  ['foundation', 'Foundation Securities'], ['intermarket', 'Intermarket Securities'], ['next', 'Next Capital'],
  ['meezan', 'Al Meezan'], ['ubl', 'UBL Funds'], ['mcb', 'MCB Funds'], ['nbp', 'NBP Funds'], ['atlas', 'Atlas Funds'],
  ['hbl-am', 'HBL Asset Management'], ['abl', 'ABL Funds'], ['alfalah-am', 'Alfalah Investments'], ['faysal', 'Faysal Funds'],
  ['lakson', 'Lakson Investments'], ['awt', 'AWT Investments'], ['alhabib', 'AlHabib Funds'], ['786', '786 Investments'], ['mahaana', 'Mahaana'],
];

/** A slow, endless strip of logos: Pakistan's market bodies, brokers and fund managers. Pauses on hover; static with reduced motion. */
export function Marquee() {
  const row = (copy) => BRANDS.map(([key, name]) => (
    <Box key={`${copy}-${key}`} component="li" aria-hidden={copy ? true : undefined}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, px: { xs: 1.75, md: 2.5 }, color: T.ink2, fontFamily: FONT_TEXT, fontSize: { xs: '0.82rem', md: '0.9rem' }, fontWeight: 600, whiteSpace: 'nowrap', transition: 'color .3s', '&:hover': { color: T.ink } }}>
      <Box component="img" src={`/landing/logos/${key}.png`} alt={copy ? '' : name} width={40} height={40} loading="lazy"
        sx={{ width: { xs: 34, md: 40 }, height: { xs: 34, md: 40 }, borderRadius: '11px', bgcolor: '#fff', objectFit: 'contain', display: 'block', boxShadow: '0 0 0 1px rgba(255,255,255,0.08)' }} />
      {name}
    </Box>
  ));
  return (
    <Box component="section" aria-label="Market bodies, brokers and fund managers" sx={{ py: { xs: 5, md: 7 }, borderTop: `1px solid ${T.border}`, borderBottom: `1px solid ${T.border}` }}>
      <Box sx={{ textAlign: 'center', mb: { xs: 2.5, md: 3.5 }, color: T.muted, fontFamily: FONT_TEXT, fontSize: '0.8rem', letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600 }}>
        Built on Pakistan&apos;s market data
      </Box>
      <Box sx={{
        overflow: 'hidden', maskImage: 'linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)',
        '&:hover ul': { animationPlayState: 'paused' },
      }}>
        <Box component="ul" sx={{
          m: 0, p: 0, listStyle: 'none', display: 'flex', alignItems: 'center', width: 'max-content',
          animation: 'lpMarquee 80s linear infinite',
          '@keyframes lpMarquee': { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
        }}>
          {row(0)}{row(1)}
        </Box>
      </Box>
      <Box sx={{ textAlign: 'center', mt: { xs: 2.5, md: 3 }, color: T.muted, fontFamily: FONT_TEXT, fontSize: '0.72rem' }}>
        Every MUFAP fund and every PSX-listed share, from any broker. Logos belong to their owners; Fintraxa is not affiliated with them.
      </Box>
    </Box>
  );
}

/* ────────────────────────── logo cloud ────────────────────────── */

/** Exchanges, brokers and fund managers whose statements and data Fintraxa reads (logos belong to their owners). */
const LOGOS = [
  { src: '/psx.png', name: 'Pakistan Stock Exchange', short: 'PSX' },
  { src: '/broker-logos/akd.webp', name: 'AKD Securities', short: 'AKD' },
  { src: '/broker-logos/ktrade.webp', name: 'KTrade', short: 'KTrade' },
  { src: '/amc-logos/meezan.webp', name: 'Al Meezan Investments', short: 'Al Meezan' },
  { src: '/amc-logos/ubl.webp', name: 'UBL Funds', short: 'UBL Funds' },
  { src: '/amc-logos/mcb.webp', name: 'MCB Funds', short: 'MCB Funds' },
  { src: '/amc-logos/nbp.webp', name: 'NBP Funds', short: 'NBP Funds' },
  { src: '/amc-logos/atlas.webp', name: 'Atlas Asset Management', short: 'Atlas' },
];

/** Floating logo tiles: each bobs on its own slow rhythm; they rise in as the section scrolls into view. */
export function LogoCloud() {
  const reduce = useReducedMotion();
  return (
    <Section id="works-with" sx={{ py: { xs: 7, md: 10 } }}>
      <SectionHead eyebrow="Works with" color={ACCENT.teal} title="Your broker, your funds, one place." sub="Reads trade confirmations, fund statements and market data from the names you already use." />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: 2, md: 3 }, mt: { xs: 4, md: 6 }, maxWidth: 920, mx: 'auto' }}>
        {LOGOS.map((l, i) => (
          <Rise key={l.src} delay={0.05 * i} y={30}>
            <motion.div
              animate={reduce ? undefined : { y: [0, -9, 0] }}
              transition={reduce ? undefined : { duration: 4.2 + (i % 4) * 0.6, repeat: Infinity, ease: 'easeInOut', delay: (i % 3) * 0.5 }}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <Box sx={{
                width: { xs: 72, md: 92 }, height: { xs: 72, md: 92 }, borderRadius: { xs: '20px', md: '24px' }, bgcolor: '#fff',
                display: 'grid', placeItems: 'center', p: { xs: 1.25, md: 1.75 },
                boxShadow: '0 18px 40px -18px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.08)',
                transition: 'transform .35s cubic-bezier(.22,1,.36,1)', '&:hover': { transform: 'translateY(-4px) scale(1.04)' },
              }}>
                <Box component="img" src={l.src} alt={l.name} loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
              </Box>
              <Box component="span" sx={{ fontFamily: FONT_TEXT, fontSize: { xs: '0.7rem', md: '0.78rem' }, color: T.ink2, fontWeight: 600, whiteSpace: 'nowrap' }}>{l.short}</Box>
            </motion.div>
          </Rise>
        ))}
      </Box>
      <Box sx={{ textAlign: 'center', mt: { xs: 3.5, md: 5 }, fontFamily: FONT_TEXT, fontSize: '0.72rem', color: T.muted }}>
        Logos belong to their owners. Fintraxa reads your own statements and public market data; it is not affiliated with these companies.
      </Box>
    </Section>
  );
}

/* ────────────────────────── demo video ────────────────────────── */

/** The narrated demo. `ref.play()` (the hero's Watch demo) starts it. Scales up slightly as it scrolls in. */
export function Demo({ ref }) {
  const reduce = useReducedMotion();
  const video = useRef(null);
  const frame = useRef(null);
  const [started, setStarted] = useState(false);
  const play = useCallback(() => {
    setStarted(true);
    video.current?.play().catch(() => {});
  }, []);
  useImperativeHandle(ref, () => ({ play }), [play]);
  const { scrollYProgress } = useScroll({ target: frame, offset: ['start end', 'center center'] });
  const scale = useTransform(scrollYProgress, [0, 1], [0.88, 1]);
  const opacity = useTransform(scrollYProgress, [0, 0.5], [0.3, 1]);

  return (
    <Section id="demo">
      <SectionHead eyebrow="Demo" color={ACCENT.blue} title="Four minutes, start to finish." sub="A narrated tour of the demo account. Every figure in it is made up." />
      <Box component={motion.div} ref={frame} style={reduce ? undefined : { scale, opacity }}
        sx={{ position: 'relative', maxWidth: 1040, mx: 'auto', aspectRatio: '16 / 10', borderRadius: { xs: '14px', md: '22px' }, overflow: 'hidden',
          border: '1px solid rgba(255,255,255,0.10)', bgcolor: '#000', boxShadow: '0 60px 140px -50px rgba(0,0,0,1), 0 0 0 1px rgba(0,0,0,0.6)' }}>
        <video ref={video} controls preload="none" playsInline poster="/landing/poster.webp" onPlay={() => setStarted(true)}
          style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}>
          <source src="/landing/fintraxa-demo.mp4" type="video/mp4" />
        </video>
        {!started ? (
          <Box component="button" type="button" onClick={play} aria-label="Play the product demo, 3 minutes 56 seconds"
            sx={{
              all: 'unset', position: 'absolute', inset: 0, cursor: 'pointer', display: 'grid', placeItems: 'center',
              background: 'linear-gradient(180deg, rgba(0,0,0,0.05) 30%, rgba(0,0,0,0.6) 100%)',
              '&:focus-visible .lp-play': { outline: '2px solid #fff', outlineOffset: 4 },
              '@media (hover: hover)': { '&:hover .lp-play': { transform: 'scale(1.07)', background: 'rgba(255,255,255,0.18)' } },
            }}>
            <Box className="lp-play" sx={{
              ...GLASS, position: 'relative', width: { xs: 64, md: 92 }, height: { xs: 64, md: 92 }, borderRadius: '50%', display: 'grid', placeItems: 'center',
              background: 'rgba(255,255,255,0.12)', transition: 'transform .45s cubic-bezier(.22,1,.36,1), background .3s',
              '&::after': {
                content: '""', position: 'absolute', inset: -1, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.5)',
                animation: 'lpPulse 2.6s cubic-bezier(.22,1,.36,1) infinite',
              },
              '@keyframes lpPulse': { from: { transform: 'scale(1)', opacity: 0.7 }, to: { transform: 'scale(1.55)', opacity: 0 } },
            }}>
              <Play size={30} fill="#fff" color="#fff" style={{ marginLeft: 4 }} />
            </Box>
            <Box sx={{ position: 'absolute', left: { xs: 14, md: 24 }, bottom: { xs: 12, md: 20 }, display: 'flex', alignItems: 'center', gap: 1.25, color: '#fff', fontFamily: FONT_TEXT }}>
              <Box component="img" src="/brand/mark-256.png" alt="" width={22} height={22} sx={{ display: { xs: 'none', sm: 'block' } }} />
              <Box component="span" sx={{ fontSize: { xs: '0.8rem', md: '0.92rem' }, fontWeight: 600 }}>Product demo</Box>
              <Box component="span" sx={{ fontSize: { xs: '0.75rem', md: '0.85rem' }, color: 'rgba(255,255,255,0.7)', fontFamily: FONT_NUM }}>3:56</Box>
            </Box>
          </Box>
        ) : null}
      </Box>
    </Section>
  );
}

/* ────────────────────────── bento ────────────────────────── */

/** A screenshot crop sitting in a tile, clipped by its edge and fading out at the foot. */
function Shot({ src, alt, width, height, align = 'edge', top = 0 }) {
  return (
    <Box sx={{ position: 'relative', flex: 1, minHeight: height, overflow: 'hidden' }}>
      <Box component="img" className="lp-shot" src={src} alt={alt} loading="lazy" decoding="async"
        sx={{
          position: 'absolute', top, display: 'block', width, height: 'auto', maxWidth: 'none',
          ...(align === 'center' ? { left: '50%', ml: typeof width === 'number' ? `${-width / 2}px` : 0, borderRadius: '16px' } : { left: { xs: 20, md: 28 }, borderRadius: '12px 0 0 0' }),
          border: '1px solid rgba(255,255,255,0.10)', borderRight: align === 'center' ? undefined : 0, borderBottom: 0,
          maskImage: 'linear-gradient(180deg, #000 55%, transparent 100%)', WebkitMaskImage: 'linear-gradient(180deg, #000 55%, transparent 100%)',
          transition: 'transform .8s cubic-bezier(.22,1,.36,1)', transformOrigin: 'top left',
        }} />
    </Box>
  );
}

/** A demo receipt being read: the scan line sweeps it, the transaction it becomes sits below. */
function ReceiptScan() {
  const line = (l, r, bold) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontWeight: bold ? 700 : 400 }}><span>{l}</span><span>{r}</span></Box>
  );
  return (
    <Box sx={{ position: 'relative', flex: 1, minHeight: 250, display: 'flex', justifyContent: 'center', overflow: 'hidden' }}>
      <Box className="lp-shot" sx={{
        position: 'relative', mt: 0.5, width: 196, height: 196, overflow: 'hidden', borderRadius: '6px', bgcolor: '#f3f0e8', color: '#1d1d1b',
        px: 2, pt: 1.75, fontFamily: MONO, fontSize: '10.5px', lineHeight: 1.65, transform: 'rotate(-3deg)', transition: 'transform .8s cubic-bezier(.22,1,.36,1)',
        boxShadow: '0 30px 60px -20px rgba(0,0,0,0.8)',
        maskImage: 'linear-gradient(180deg, #000 70%, transparent 100%)', WebkitMaskImage: 'linear-gradient(180deg, #000 70%, transparent 100%)',
      }}>
        <Box sx={{ textAlign: 'center', fontWeight: 700, fontSize: '12.5px', letterSpacing: '0.04em' }}>CORNER MART</Box>
        <Box sx={{ textAlign: 'center', color: '#6b6a64', fontSize: '9px', mb: 0.75 }}>Date: 01/12/2026 · 18:42</Box>
        <Box sx={{ borderTop: '1px dashed #b5b2a8', mb: 0.75 }} />
        {line('Basmati rice 5kg', '1,850.00')}
        {line('Cooking oil 3L', '1,395.00')}
        {line('Milk 1L x 4', '880.00')}
        {line('Tea 475g', '760.00')}
        <Box sx={{ borderTop: '1px dashed #b5b2a8', my: 0.75 }} />
        {line('TOTAL Rs', '5,365.00', true)}
        {/* the scan beam */}
        <Box aria-hidden sx={{
          position: 'absolute', left: 0, right: 0, top: 0, height: 44,
          background: `linear-gradient(180deg, transparent, ${ACCENT.green}33 70%, ${ACCENT.green})`, borderBottom: `2px solid ${ACCENT.green}`,
          boxShadow: `0 6px 18px ${ACCENT.green}`, animation: 'lpScan 3.2s cubic-bezier(.65,0,.35,1) infinite alternate',
          '@keyframes lpScan': { from: { transform: 'translateY(-44px)' }, to: { transform: 'translateY(196px)' } },
          '@media (prefers-reduced-motion: reduce)': { display: 'none' },
        }} />
      </Box>
      <Box sx={{
        ...GLASS, position: 'absolute', bottom: 18, left: '50%', transform: 'translateX(-50%)', width: 'min(280px, calc(100% - 40px))',
        borderRadius: '14px', p: 1.25, display: 'flex', alignItems: 'center', gap: 1.25,
      }}>
        <Box sx={{ width: 34, height: 34, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.08)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <ShoppingCart size={16} color={T.ink} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, fontFamily: FONT_TEXT }}>
          <Box sx={{ fontSize: '0.84rem', fontWeight: 600, color: T.ink, lineHeight: 1.3 }}>Groceries</Box>
          <Box sx={{ fontSize: '0.72rem', color: T.muted }}>Tue, 1 Dec · Corner Mart</Box>
        </Box>
        <Box sx={{ fontFamily: FONT_NUM, fontWeight: 700, fontSize: '0.9rem', color: T.neg, whiteSpace: 'nowrap' }}>−Rs 5,365</Box>
      </Box>
    </Box>
  );
}

const TILES = [
  { area: 'copilot', icon: Sparkles, color: ACCENT.violet, title: 'AI Copilot', line: 'Eight live reads of your portfolio, every day.',
    visual: <Shot src="/landing/copilot.webp" alt="AI Copilot: diversification score, concentration risk and unrealized P&L tiles" width={{ xs: 620, md: 860 }} height={{ xs: 220, md: 300 }} /> },
  { area: 'xyro', icon: MessageSquareText, color: ACCENT.blue, title: 'Xyro chat', line: 'Ask anything. It answers from your own numbers.',
    visual: <Shot src="/landing/xyro.webp" alt="Xyro answering a net worth question with a table of exact figures" width={300} height={{ xs: 420, md: 560 }} align="center" top={4} /> },
  { area: 'scan', icon: ScanLine, color: ACCENT.green, title: 'Receipt scanning', line: 'Snap a receipt. It becomes a transaction.', visual: <ReceiptScan /> },
  { area: 'psx', icon: CandlestickChart, color: ACCENT.amber, title: 'PSX and NCCPL tax', line: 'Holdings, P&L and CGT worked out the NCCPL way.',
    visual: <Shot src="/landing/psx.webp" alt="PSX holdings with value and unrealized gain per stock" width={420} height={250} /> },
  { area: 'funds', icon: ChartPie, color: ACCENT.teal, title: 'Mutual funds', line: 'FIFO lots from your AMC statements, CGT to the paisa.',
    visual: <Shot src="/landing/funds.webp" alt="Mutual fund holdings with realized, unrealized and estimated CGT" width={470} height={250} /> },
  { area: 'div', icon: Coins, color: ACCENT.pink, title: 'Dividends', line: 'Every payout, net of withholding tax, month by month.',
    visual: <Shot src="/landing/dividends.webp" alt="Dividends by month and by stock" width={{ xs: 640, md: 880 }} height={250} /> },
];

/** Tracks the pointer for the tile's soft spotlight (CSS variables, no re-render). */
const spot = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
};

function Tile({ tile, index }) {
  const { area, icon: Icon, color, title, line, visual } = tile;
  return (
    <Rise delay={(index % 3) * 0.08} y={30} amount={0.15} sx={{ gridArea: area, display: 'flex' }} data-tile={area}>
      <Box onPointerMove={spot} sx={{
        position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: '22px',
        bgcolor: T.surface, border: `1px solid ${T.border}`, transition: 'border-color .4s ease',
        '&::before': {
          content: '""', position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none', opacity: 0, transition: 'opacity .4s ease',
          background: 'radial-gradient(420px circle at var(--mx, 50%) var(--my, 0%), rgba(255,255,255,0.06), transparent 65%)',
        },
        '@media (hover: hover)': {
          '&:hover': { borderColor: 'rgba(255,255,255,0.16)', '&::before': { opacity: 1 }, '& .lp-shot': { transform: 'translateY(-6px) scale(1.015)' } },
        },
      }}>
        <Box sx={{ position: 'relative', zIndex: 1, p: { xs: 2.5, md: 3.5 }, pb: { xs: 2.5, md: 3 } }}>
          <Box sx={{ width: 34, height: 34, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: `${color}1f`, color, mb: 2 }}>
            <Icon size={18} strokeWidth={2} />
          </Box>
          <Box component="h3" sx={{ m: 0, fontFamily: FONT_DISPLAY, fontWeight: 650, fontSize: '1.12rem', letterSpacing: '-0.02em', color: T.ink }}>{title}</Box>
          <Box component="p" sx={{ m: 0, mt: 0.75, fontFamily: FONT_TEXT, fontSize: '0.95rem', lineHeight: 1.5, color: T.ink2 }}>{line}</Box>
        </Box>
        {visual}
      </Box>
    </Rise>
  );
}

export function Bento() {
  return (
    <Section id="product">
      <SectionHead eyebrow="Product" color={ACCENT.green} title="Every rupee, in one place." sub="Shares, funds, dividends and spending, computed exactly and explained simply." />
      <Box sx={{
        display: 'grid', gap: { xs: 1.5, md: 2 },
        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' },
        gridTemplateAreas: {
          xs: '"copilot" "xyro" "scan" "psx" "funds" "div"',
          sm: '"copilot copilot" "xyro scan" "xyro psx" "funds div"',
          md: '"copilot copilot xyro" "scan psx xyro" "funds div div"',
        },
      }}>
        {TILES.map((t, i) => <Tile key={t.area} tile={t} index={i} />)}
      </Box>
    </Section>
  );
}

/* ────────────────────────── how the AI stays honest ────────────────────────── */

const STEPS = [
  { icon: Calculator, title: 'Exact engines compute', line: 'FIFO lots, CGT and returns in decimal maths. No model touches the sums.' },
  { icon: Sparkles, title: 'Gemini explains', line: 'It is handed the computed facts and writes the plain-English read.' },
  { icon: ShieldCheck, title: 'Invented numbers are rejected', line: 'The server checks every figure against your facts before you see it.' },
];

const CHECKS = [
  { n: '58.2%', note: 'sector weight', ok: true },
  { n: '48.3%', note: 'top three holdings', ok: true },
  { n: 'Rs 61,826', note: 'unrealized P&L', ok: true },
  { n: '31%', note: 'not in your data', ok: false },
];

/** The grounding check, as a log: each figure in a draft answer, matched to a fact or thrown out. */
function CheckCard() {
  const reduce = useReducedMotion();
  return (
    <Box sx={{ ...GLASS, background: 'rgba(14,14,16,0.78)', borderRadius: '18px', p: 2.25, width: { xs: '100%', sm: 320 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, fontFamily: FONT_TEXT, fontSize: '0.78rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.ink2 }}>
        <ShieldCheck size={15} color={ACCENT.green} /> Figure check
      </Box>
      {CHECKS.map((c, i) => (
        <Box key={c.n} component={motion.div} initial={reduce ? false : { opacity: 0, x: -10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, amount: 0.6 }}
          transition={{ duration: 0.5, ease: EASE, delay: 0.25 + i * 0.18 }}
          sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 0.9, borderTop: i ? `1px solid ${T.border}` : 0 }}>
          <Box sx={{
            fontFamily: FONT_NUM, fontWeight: 650, fontSize: '0.9rem', color: c.ok ? T.ink : T.neg, minWidth: 82,
            textDecoration: c.ok ? 'none' : 'line-through', textDecorationColor: 'rgba(255,122,112,0.7)',
          }}>{c.n}</Box>
          <Box sx={{ flex: 1, fontFamily: FONT_TEXT, fontSize: '0.8rem', color: T.muted }}>{c.note}</Box>
          <Box sx={{ width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: c.ok ? T.posSoft : T.negSoft, color: c.ok ? T.pos : T.neg }}>
            {c.ok ? <Check size={13} strokeWidth={3} /> : <Ban size={12} strokeWidth={2.6} />}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export function HonestAi() {
  const reduce = useReducedMotion();
  const shot = useRef(null);
  const { scrollYProgress: shotP } = useScroll({ target: shot, offset: ['start end', 'end start'] });
  const shotY = useTransform(shotP, [0, 1], [60, -60]);
  const cardY = useTransform(shotP, [0, 1], [120, -100]);

  return (
    <Section id="ai">
      <SectionHead eyebrow="AI" color={ACCENT.violet} title="How the AI stays honest." sub="Numbers come from code, words from Gemini, and a check stands between them." />
      <Box sx={{ display: 'grid', gap: { xs: 7, md: 6 }, alignItems: 'center', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        {/* the three steps, joined by a line that fills as you read */}
        <Box component="ol" sx={{ position: 'relative', m: 0, p: 0, listStyle: 'none', maxWidth: 480, mx: { xs: 'auto', md: 0 } }}>
          {STEPS.map((s, i) => (
            <Rise key={s.title} component="li" delay={i * 0.1} sx={{ position: 'relative', display: 'flex', gap: 2.5, pb: i < STEPS.length - 1 ? 5 : 0 }}>
              {i < STEPS.length - 1 ? (
                <>
                  {/* the line down to the next step, drawn in as this step arrives */}
                  <Box aria-hidden sx={{ position: 'absolute', left: 21, top: 44, bottom: 0, width: '1px', bgcolor: T.border }} />
                  <Box aria-hidden component={motion.div} initial={reduce ? false : { scaleY: 0 }} whileInView={{ scaleY: 1 }} viewport={{ once: true, amount: 0.8 }}
                    transition={{ duration: 0.9, ease: EASE, delay: 0.35 + i * 0.1 }}
                    sx={{ position: 'absolute', left: 21, top: 44, bottom: 0, width: '1px', transformOrigin: 'top', background: `linear-gradient(180deg, ${ACCENT.green}, ${ACCENT.violet})` }} />
                </>
              ) : null}
              <Box sx={{ position: 'relative', zIndex: 1, width: 44, height: 44, borderRadius: '14px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: T.surface2, border: `1px solid ${T.border}`, color: T.ink }}>
                <s.icon size={19} strokeWidth={1.9} />
              </Box>
              <Box sx={{ pt: 0.25 }}>
                <Box sx={{ fontFamily: FONT_NUM, fontSize: '0.78rem', fontWeight: 600, color: T.muted, letterSpacing: '0.06em' }}>{String(i + 1).padStart(2, '0')}</Box>
                <Box component="h3" sx={{ m: 0, mt: 0.25, fontFamily: FONT_DISPLAY, fontWeight: 650, fontSize: '1.2rem', letterSpacing: '-0.02em', color: T.ink }}>{s.title}</Box>
                <Box component="p" sx={{ m: 0, mt: 0.75, fontFamily: FONT_TEXT, fontSize: '0.98rem', lineHeight: 1.55, color: T.ink2 }}>{s.line}</Box>
              </Box>
            </Rise>
          ))}
        </Box>

        {/* the AI review drawer, with the check floating over it */}
        <Box ref={shot} sx={{ position: 'relative', display: 'flex', justifyContent: 'center', minHeight: { xs: 520, md: 620 } }}>
          <Box component={motion.img} src="/landing/review.webp" loading="lazy" decoding="async"
            alt="AI review drawer: a diversification score of 60 and one-line insights written by Gemini from checked figures"
            style={reduce ? undefined : { y: shotY }}
            sx={{ display: 'block', width: { xs: 280, md: 330 }, height: 'auto', borderRadius: '22px', border: '1px solid rgba(255,255,255,0.10)', boxShadow: '0 50px 100px -40px rgba(0,0,0,1)',
              maskImage: 'linear-gradient(180deg, #000 75%, transparent)', WebkitMaskImage: 'linear-gradient(180deg, #000 75%, transparent)' }} />
          <Box component={motion.div} style={reduce ? undefined : { y: cardY }}
            sx={{ position: 'absolute', bottom: { xs: 0, md: 30 }, left: { xs: 0, sm: '50%', md: 'auto' }, right: { md: '52%', lg: '55%' }, ml: { sm: '-160px', md: 0 }, width: { xs: '100%', sm: 320 } }}>
            <CheckCard />
          </Box>
        </Box>
      </Box>
    </Section>
  );
}

/* ────────────────────────── market stats ────────────────────────── */

/**
 * Counts up to `to` once on screen, on a fixed-length ease so it always lands exactly on the figure (a spring
 * creeps the last few units for seconds). Written to the DOM directly: no re-render per frame.
 */
function Counter({ to, format }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { once: true, amount: 0.6 });
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !inView) return undefined;
    const run = animate(0, to, { duration: 1.8, ease: EASE, onUpdate: (v) => { el.textContent = format(v); } });
    return () => run.stop();
  }, [inView, reduce, to, format]);
  return <span ref={ref}>{format(reduce ? to : 0)}</span>;
}

const grouped = (n) => Math.round(n).toLocaleString('en-US');
const growth = (n) => `+${Math.round(n)}%`;
const trillions = (n) => `Rs ${n.toFixed(2)}T`;
const STATS = [
  { to: 583052, format: grouped, label: 'PSX investor accounts', source: 'SECP, June 2026' },
  { to: 48, format: growth, label: 'more accounts than a year earlier', source: 'SECP, June 2026', color: T.pos },
  { to: 4.49, format: trillions, label: 'held in mutual funds', source: 'SECP via Express Tribune, June 2026' },
];

export function Stats() {
  return (
    <Section id="market">
      <SectionHead eyebrow="The market" color={ACCENT.amber} title="More Pakistanis are investing." />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, borderTop: `1px solid ${T.border}`, borderBottom: { xs: 0, md: `1px solid ${T.border}` } }}>
        {STATS.map((s, i) => (
          <Rise key={s.label} delay={i * 0.1} sx={{
            px: { xs: 1, md: 4 }, py: { xs: 4.5, md: 6 }, textAlign: { xs: 'center', md: 'left' },
            borderBottom: { xs: `1px solid ${T.border}`, md: 0 }, borderLeft: { md: i ? `1px solid ${T.border}` : 0 },
          }}>
            <Box sx={{ fontFamily: FONT_NUM, fontWeight: 700, fontSize: { xs: '3rem', md: 'clamp(3rem, 5.2vw, 4.4rem)' }, letterSpacing: '-0.045em', lineHeight: 1, color: s.color ?? T.ink, fontVariantNumeric: 'tabular-nums' }}>
              <Counter to={s.to} format={s.format} />
            </Box>
            <Box sx={{ mt: 1.5, fontFamily: FONT_TEXT, fontSize: '1rem', color: T.ink2 }}>{s.label}</Box>
            <Box sx={{ mt: 0.75, fontFamily: FONT_TEXT, fontSize: '0.75rem', color: T.muted }}>{s.source}</Box>
          </Rise>
        ))}
      </Box>
    </Section>
  );
}

/* ────────────────────────── security ────────────────────────── */

const GUARDS = [
  { icon: ShieldCheck, title: 'Row-level security on every table', line: 'Postgres itself only returns your own rows.' },
  { icon: KeyRound, title: 'No API keys in the browser', line: 'AI runs on the server, with a daily allowance per user.' },
  { icon: Lock, title: 'A strict content security policy', line: 'The browser only talks to a short allow-list of services.' },
];

export function Security() {
  return (
    <Section id="security">
      <SectionHead eyebrow="Security" color={ACCENT.green} title="Private by design." sub="Enforced by the database and the browser, not by good intentions." />
      <Box sx={{ display: 'grid', gap: { xs: 1.5, md: 2 }, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
        {GUARDS.map((g, i) => (
          <Rise key={g.title} delay={i * 0.08} sx={{
            position: 'relative', p: { xs: 3, md: 3.5 }, borderRadius: '20px', border: `1px solid ${T.border}`, overflow: 'hidden',
            background: 'linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0) 70%)',
            '&::before': { content: '""', position: 'absolute', top: 0, left: 24, right: 24, height: '1px', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.28), transparent)' },
            transition: 'border-color .4s', '@media (hover: hover)': { '&:hover': { borderColor: 'rgba(255,255,255,0.16)' } },
          }}>
            <Box sx={{ width: 42, height: 42, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: T.posSoft, color: T.pos, mb: 2.5 }}>
              <g.icon size={20} strokeWidth={1.9} />
            </Box>
            <Box component="h3" sx={{ m: 0, fontFamily: FONT_DISPLAY, fontWeight: 650, fontSize: '1.1rem', letterSpacing: '-0.02em', color: T.ink }}>{g.title}</Box>
            <Box component="p" sx={{ m: 0, mt: 0.75, fontFamily: FONT_TEXT, fontSize: '0.95rem', lineHeight: 1.55, color: T.ink2 }}>{g.line}</Box>
          </Rise>
        ))}
      </Box>
    </Section>
  );
}

/* ────────────────────────── market data service ────────────────────────── */

const FEEDS = [
  { path: 'psx/stocks.json', what: '747 stocks', when: 'Weekdays, 5 pm' },
  { path: 'psx/indices.json', what: '18 indices', when: 'Weekdays, 5 pm' },
  { path: 'mufap/funds.json', what: '550+ funds', when: 'Evenings, hourly' },
];

export function MarketData() {
  return (
    <Section id="data" sx={{ pt: { xs: 4, md: 6 } }}>
      <Box sx={{
        position: 'relative', overflow: 'hidden', borderRadius: { xs: '22px', md: '28px' }, border: `1px solid ${T.border}`, bgcolor: T.surface,
        display: 'grid', gap: { xs: 4, md: 6 }, alignItems: 'center', gridTemplateColumns: { xs: '1fr', md: '1fr 1.05fr' }, p: { xs: 3, sm: 4, md: 6 },
      }}>
        <Box>
          <Rise><Eyebrow color={ACCENT.amber}>Market data</Eyebrow></Rise>
          <Rise delay={0.06}>
            <Box component="h2" sx={{ m: 0, mt: 2, fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1.05, fontSize: { xs: '2rem', md: '2.6rem' }, ...headingInk }}>
              Prices from our own feed.
            </Box>
          </Rise>
          <Rise delay={0.12}>
            <Box component="p" sx={{ m: 0, mt: 2, fontFamily: FONT_TEXT, fontSize: '1.02rem', lineHeight: 1.55, color: T.ink2, maxWidth: 440 }}>
              A separate service scrapes PSX and MUFAP and republishes them as static JSON on a schedule.
            </Box>
          </Rise>
          <Rise delay={0.18} sx={{ mt: 3.5 }}>
            <Cta href={MARKET_URL} target="_blank" rel="noopener noreferrer" variant="glass" icon={<ArrowUpRight size={16} />}>Explore the market data</Cta>
          </Rise>
        </Box>
        <Rise delay={0.1}>
          <Box sx={{ borderRadius: '16px', border: `1px solid ${T.border}`, bgcolor: '#000', overflow: 'hidden', fontFamily: MONO }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.5, borderBottom: `1px solid ${T.border}`, fontSize: '0.75rem', color: T.muted }}>
              <Box component="span" sx={{
                width: 7, height: 7, borderRadius: '50%', bgcolor: T.pos, boxShadow: `0 0 0 0 ${T.pos}`,
                animation: 'lpLive 2.4s ease-out infinite', '@keyframes lpLive': { '0%': { boxShadow: '0 0 0 0 rgba(60,207,142,0.55)' }, '100%': { boxShadow: '0 0 0 8px rgba(60,207,142,0)' } },
              }} />
              published · sohaib-sarwar.github.io
            </Box>
            {FEEDS.map((f, i) => (
              <Box key={f.path} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr auto', sm: '1.3fr 0.8fr 1fr' }, gap: 1.5, alignItems: 'center', px: 2, py: 1.75, borderTop: i ? `1px solid ${T.hairline}` : 0, fontSize: { xs: '0.78rem', sm: '0.82rem' } }}>
                <Box sx={{ color: T.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <Box component="span" sx={{ color: ACCENT.green }}>GET</Box> /api/{f.path}
                </Box>
                <Box sx={{ color: T.ink2, textAlign: { xs: 'right', sm: 'left' } }}>
                  {f.what}
                  <Box component="span" sx={{ display: { xs: 'block', sm: 'none' }, mt: 0.25, color: T.muted, fontSize: '0.7rem' }}>{f.when}</Box>
                </Box>
                <Box sx={{ display: { xs: 'none', sm: 'block' }, color: T.muted, textAlign: 'right' }}>{f.when}</Box>
              </Box>
            ))}
          </Box>
          <Box sx={{ mt: 1.5, fontFamily: FONT_TEXT, fontSize: '0.75rem', color: T.muted, textAlign: { xs: 'left', md: 'right' } }}>Times in PKT. Live prices for your holdings come from the service&apos;s worker on demand.</Box>
        </Rise>
      </Box>
    </Section>
  );
}

/* ────────────────────────── closing call to action ────────────────────────── */

export function FinalCta({ phone }) {
  return (
    <Box component="section" sx={{ position: 'relative', px: GUTTER, py: { xs: 12, md: 18 }, textAlign: 'center', overflow: 'hidden' }}>
      {/* the brand's gold, as a low light behind the mark */}
      <Box aria-hidden sx={{ position: 'absolute', left: '50%', top: { xs: 40, md: 70 }, width: 520, height: 320, ml: '-260px',
        background: 'radial-gradient(closest-side, rgba(217,180,143,0.16), transparent)', filter: 'blur(20px)', pointerEvents: 'none' }} />
      <Box sx={{ position: 'relative', maxWidth: MAX_W, mx: 'auto' }}>
        <Rise><Box component="img" src="/brand/mark-256.png" alt="" width={72} height={72} sx={{ display: 'block', mx: 'auto', filter: 'drop-shadow(0 12px 30px rgba(217,180,143,0.25))' }} /></Rise>
        <Rise delay={0.06}>
          <Box component="h2" sx={{ m: 0, mt: 3.5, fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.045em', lineHeight: 1, fontSize: { xs: '2.6rem', sm: '3.4rem', md: '4.5rem' }, textWrap: 'balance', ...headingInk }}>
            See your money clearly.
          </Box>
        </Rise>
        <Rise delay={0.12} sx={{ mt: 4.5, display: 'flex', gap: 1.5, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Cta {...authLink('signup', phone)} size="lg" icon={<ArrowRight size={17} />}>Create account</Cta>
          <Cta {...authLink('signin', phone)} size="lg" variant="glass">Sign in</Cta>
        </Rise>
      </Box>
    </Box>
  );
}
