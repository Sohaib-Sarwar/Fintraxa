import { Box } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { T, EASE, MAX_W, GUTTER, FONT_DISPLAY, FONT_TEXT, headingInk } from './kit';

/**
 * Scroll reveal: fades and lifts its content the first time a fifth of it is on screen. Each grid tile
 * reveals itself (with a small `delay` for the stagger), so a tall stack on a phone never waits for the
 * whole grid to scroll in. With reduced motion it renders in place, without movement.
 */
const TAGS = { div: motion.div, li: motion.li };

export function Rise({ children, delay = 0, y = 26, amount = 0.2, sx, component = 'div', ...rest }) {
  const reduce = useReducedMotion();
  return (
    <Box component={TAGS[component] ?? motion.div} sx={sx} {...rest}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount }}
      transition={{ duration: 0.8, ease: EASE, delay }}>
      {children}
    </Box>
  );
}

/** A page band: centred, max width, side gutters, generous vertical rhythm. */
export function Section({ id, children, sx, inner }) {
  return (
    <Box component="section" id={id} sx={{ position: 'relative', px: GUTTER, py: { xs: 9, md: 13 }, ...sx }}>
      <Box sx={{ maxWidth: MAX_W, mx: 'auto', ...inner }}>{children}</Box>
    </Box>
  );
}

/** Small label over a heading: a coloured dot and a word. */
export function Eyebrow({ color = T.ink2, children, sx }) {
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, fontFamily: FONT_TEXT, fontSize: '0.78rem', fontWeight: 600,
      letterSpacing: '0.12em', textTransform: 'uppercase', color: T.ink2, ...sx }}>
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color, boxShadow: `0 0 12px ${color}` }} />
      {children}
    </Box>
  );
}

/** Eyebrow, heading and one line, revealed one after another. */
export function SectionHead({ eyebrow, color, title, sub, align = 'center', sx }) {
  const center = align === 'center';
  return (
    <Box sx={{ textAlign: align, mx: center ? 'auto' : 0, maxWidth: center ? 760 : 560, mb: { xs: 5, md: 7 }, ...sx }}>
      {eyebrow ? <Rise><Eyebrow color={color}>{eyebrow}</Eyebrow></Rise> : null}
      <Rise delay={0.06}>
        <Box component="h2" sx={{
          m: 0, mt: 2, fontFamily: FONT_DISPLAY, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1.04,
          fontSize: { xs: '2.15rem', sm: '2.7rem', md: '3.4rem' }, textWrap: 'balance', ...headingInk,
        }}>
          {title}
        </Box>
      </Rise>
      {sub ? (
        <Rise delay={0.12}>
          <Box component="p" sx={{ m: 0, mt: 2, color: T.ink2, fontFamily: FONT_TEXT, fontSize: { xs: '1rem', md: '1.125rem' }, lineHeight: 1.55,
            maxWidth: 560, mx: center ? 'auto' : 0, textWrap: 'pretty' }}>
            {sub}
          </Box>
        </Rise>
      ) : null}
    </Box>
  );
}

/**
 * Call-to-action pill. `to` = an app route, `href` = a link, `onClick` = a button.
 * `primary` is solid white; `glass` is a frosted outline; `text` is bare until hovered. The end icon nudges forward on hover.
 */
export function Cta({ to, href, onClick, variant = 'primary', size = 'md', icon, startIcon, children, sx, ...rest }) {
  const primary = variant === 'primary';
  const text = variant === 'text';
  const h = size === 'lg' ? 50 : size === 'sm' ? 38 : 44;
  const link = to ? { component: RouterLink, to } : href ? { component: 'a', href } : { component: 'button', type: 'button', onClick };
  return (
    <Box {...link} {...rest} sx={{
      all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 1,
      height: h, px: size === 'lg' ? 3 : size === 'sm' ? 1.75 : 2.5, borderRadius: '999px', whiteSpace: 'nowrap',
      fontFamily: FONT_TEXT, fontWeight: 600, fontSize: size === 'lg' ? '0.98rem' : size === 'sm' ? '0.85rem' : '0.92rem', letterSpacing: '-0.01em',
      color: primary ? '#000' : text ? T.ink2 : T.ink,
      bgcolor: primary ? '#fff' : text ? 'transparent' : 'rgba(255,255,255,0.06)',
      border: primary ? '1px solid #fff' : text ? '1px solid transparent' : '1px solid rgba(255,255,255,0.14)',
      boxShadow: primary ? '0 10px 30px -12px rgba(255,255,255,0.35), inset 0 -1px 0 rgba(0,0,0,0.12)' : text ? 'none' : 'inset 0 1px 0 rgba(255,255,255,0.06)',
      backdropFilter: primary || text ? 'none' : 'blur(12px)', WebkitBackdropFilter: primary || text ? 'none' : 'blur(12px)',
      transition: 'background-color .25s ease, border-color .25s ease, transform .2s ease, box-shadow .25s ease',
      '& .cta-icon': { display: 'inline-flex', transition: 'transform .3s cubic-bezier(.22,1,.36,1)' },
      '@media (hover: hover)': {
        '&:hover': {
          bgcolor: primary ? '#e8e8ec' : text ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.11)',
          borderColor: primary ? '#e8e8ec' : text ? 'transparent' : 'rgba(255,255,255,0.24)', color: primary ? '#000' : T.ink,
          '& .cta-icon.end': { transform: 'translateX(3px)' },
        },
      },
      '&:active': { transform: 'scale(0.98)' },
      '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 3 },
      ...sx,
    }}>
      {startIcon ? <span className="cta-icon">{startIcon}</span> : null}
      {children}
      {icon ? <span className="cta-icon end">{icon}</span> : null}
    </Box>
  );
}
