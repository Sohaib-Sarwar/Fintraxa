/**
 * The line-chart hover card as Apple-style glass (owner, 2026-12-10: "the same blur hover as the phone app, light and
 * dark, on every line graph"): translucent frosted panel (backdrop blur + saturation), a lit top edge and a soft
 * sheen, dark glass with white text in the dark theme, light glass with near-black text in the light one. Used by
 * FlowChart (and through it ValueChart / BenchmarkChart), EarningsChart and GrowthChart. The card is plain HTML in
 * the chart's hover layer, so the blur really frosts the chart behind it.
 */

/** Text and accent colours on the glass, per theme. Rows can name a tone (pos, neg, muted) instead of a colour. */
export function tipInk(mode) {
  return mode === 'dark'
    ? { ink: '#ffffff', ink2: 'rgba(255,255,255,0.9)', muted: 'rgba(235,235,245,0.62)', rule: 'rgba(255,255,255,0.12)', chip: 'rgba(255,255,255,0.12)',
      pos: '#34d399', neg: '#f87171', gross: '#b7acff', net: '#7fe3f2' }
    : { ink: '#0b0d12', ink2: 'rgba(11,13,18,0.86)', muted: 'rgba(60,60,67,0.66)', rule: 'rgba(15,23,42,0.08)', chip: 'rgba(15,23,42,0.06)',
      pos: '#047857', neg: '#c4302b', gross: '#4f3fa6', net: '#0e7f93' };
}

/** sx for the card box itself. */
export function glassTipSx(mode) {
  const dark = mode === 'dark';
  const blur = 'blur(24px) saturate(180%)';
  return {
    position: 'relative', width: 'max-content', boxSizing: 'border-box', borderRadius: '16px', px: 1.75, py: 1.25, whiteSpace: 'nowrap',
    color: tipInk(mode).ink,
    bgcolor: dark ? 'rgba(26,26,30,0.58)' : 'rgba(255,255,255,0.62)',
    backgroundImage: dark
      ? 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0) 70%)'
      : 'linear-gradient(180deg, rgba(255,255,255,0.6), rgba(255,255,255,0) 70%)',
    backdropFilter: blur, WebkitBackdropFilter: blur,
    border: '1px solid', borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
    borderTopColor: dark ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.95)',
    boxShadow: dark ? '0 18px 44px -14px rgba(0,0,0,0.75)' : '0 18px 44px -16px rgba(15,23,42,0.28)',
  };
}
