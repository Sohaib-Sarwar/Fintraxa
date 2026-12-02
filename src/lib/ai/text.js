/** Small helpers shared by the AI screens. */

/** Amounts in model-written text follow the privacy toggle ("Rs 1,234" → "Rs ••••"). */
export const maskAmounts = (text, hidden) => (hidden ? String(text ?? '').replace(/Rs\.?\s?-?[\d,]+(?:\.\d+)?/g, 'Rs ••••') : text);

/** Open Xyro and ask a question at once (XyroLauncher listens). */
export const askXyro = (question) => window.dispatchEvent(new CustomEvent('fintraxa:open-xyro', { detail: { question } }));
