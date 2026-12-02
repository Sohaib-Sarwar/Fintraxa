// The xyro Edge Function's logic (supabase/functions/xyro/handler.js): request cleaning, the grounding check on
// insights, news and scan validation, the model fallback chain. No network: fetch is injected. Made-up data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareChat, publicError, CHAT_POLICY, modelChain, MODELS, prepareInsights, checkInsights, ungrounded, numbersOf,
  prepareNews, checkNews, prepareScan, checkScan, generate, chatModels, HttpError, LIMITS, printedDate,
} from '../../supabase/functions/xyro/handler.js';

const chatBody = (over = {}) => ({
  model: 'gemini-2.5-flash',
  request: {
    systemInstruction: { parts: [{ text: 'DATA' }] },
    contents: [{ role: 'user', parts: [{ text: 'hi' }] }, { role: 'model', parts: [{ text: 'hello' }] }, { role: 'user', parts: [{ text: 'June?' }] }],
    generationConfig: { temperature: 5, maxOutputTokens: 99999, thinkingConfig: { thinkingLevel: 'minimal' } },
    tools: [{ google_search: {} }],
    ...over,
  },
});

test('chat: the request is cleaned — text only, sizes and settings clamped, no tools, the server policy appended', () => {
  const { model, request } = prepareChat(chatBody(), 'gemini-3.5-flash-lite');
  assert.equal(model, 'gemini-2.5-flash');
  assert.equal(request.tools, undefined);
  assert.equal(request.generationConfig.temperature, 1);
  assert.equal(request.generationConfig.maxOutputTokens, 4096);
  assert.deepEqual(request.generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });
  assert.equal(request.systemInstruction.parts[1].text, CHAT_POLICY);
  assert.equal(request.contents.length, 3);
  assert.throws(() => prepareChat({ request: { systemInstruction: { parts: [{ text: 'x' }] }, contents: [{ role: 'model', parts: [{ text: 'a' }] }] } }), HttpError);
  assert.throws(() => prepareChat({}), /Missing request/);
  // A made-up model name falls back to the defaults.
  assert.equal(prepareChat(chatBody({}), 'gemini-3.5-flash-lite').model, 'gemini-2.5-flash');
  assert.deepEqual(modelChain('evil/../model', MODELS[0]), MODELS);
});

test('chat: Google errors never blame the user for the server key; a thinking refusal keeps its words', () => {
  assert.equal(publicError(400, { error: { message: 'API key not valid.' } }).body.error.reason, 'not_configured');
  assert.equal(publicError(403, {}).status, 503);
  assert.equal(publicError(400, { error: { message: 'thinking_level is not supported' } }).body.error.reason, 'thinking');
  assert.equal(publicError(429, {}).body.error.reason, 'busy');
  assert.equal(publicError(500, {}).status, 503);
  assert.deepEqual(LIMITS, { chat: 150, insights: 60, news: 20, scan: 40 });
});

const facts = {
  totals: { investments: 'Rs 100,000', sharesPct: 80 },
  diversification: { score: 41, largestHolding: { name: 'AAA', weightPct: 60 } },
  holdings: [{ symbol: 'AAA', name: 'Alpha Bank', weightPct: 60, unrealizedPct: 20 }, { symbol: 'BBB', name: 'Beta Bank', weightPct: 20, unrealizedPct: -20 }],
};

test('insights: structured output requested; unknown topics refused', () => {
  const p = prepareInsights({ topic: 'portfolio', facts }, MODELS[0], '2026-12-02');
  assert.equal(p.request.generationConfig.responseMimeType, 'application/json');
  assert.ok(p.request.generationConfig.responseSchema.properties.items);
  assert.match(p.request.contents[0].parts[0].text, /Rs 100,000/);
  assert.match(p.request.systemInstruction.parts[0].text, /Today is 2026-12-02/);
  assert.throws(() => prepareInsights({ topic: 'crypto', facts }), /Unknown topic/);
  assert.throws(() => prepareInsights({ topic: 'portfolio', facts: { big: 'x'.repeat(50_000) } }), /Too many facts/);
});

test('grounding check: numbers must come from the facts (rounding allowed, counts and years ignored)', () => {
  const nums = numbersOf(facts);
  assert.deepEqual(ungrounded('AAA is 60% of Rs 100,000 and up 20%', nums), []);
  assert.deepEqual(ungrounded('AAA is 60.0% of your money', nums), []);
  assert.deepEqual(ungrounded('Your 2 banks, in 2026, over 12 months', nums), []);
  assert.deepEqual(ungrounded('AAA could return 35% or Rs 250,000', nums), ['35', '250,000']);
  assert.deepEqual(ungrounded('score 41 of 100', nums), []);
});

test('insights: invented numbers and unknown symbols are dropped; tone and lengths are checked', () => {
  const raw = {
    headline: 'AAA is 60% of your investments.',
    items: [
      { title: 'One bank is most of it', detail: 'AAA is 60% of Rs 100,000.', tone: 'risk', symbols: ['AAA', 'ZZZ'], ask: 'Why is AAA so big?' },
      { title: 'Expect big returns', detail: 'AAA could grow 35% next year.', tone: 'good', symbols: ['AAA'] },
      { title: 'BBB is down', detail: 'BBB is 20% below cost.', tone: 'shouting', symbols: ['bbb'] },
      { title: '', detail: 'no title' },
    ],
  };
  const out = checkInsights(raw, facts, 'portfolio');
  assert.equal(out.items.length, 2);
  assert.equal(out.dropped, 2);
  assert.deepEqual(out.items[0].symbols, ['AAA']);
  assert.equal(out.items[0].ask, 'Why is AAA so big?');
  assert.equal(out.items[1].tone, 'watch');
  assert.deepEqual(out.items[1].symbols, ['BBB']);
  assert.equal(out.headline, 'AAA is 60% of your investments.');
  // An invented headline is replaced by the first item's title; ideas are always "idea".
  assert.equal(checkInsights({ headline: 'You will make Rs 999,999', items: raw.items.slice(0, 1) }, facts, 'portfolio').headline, 'One bank is most of it');
  assert.equal(checkInsights({ headline: 'x', items: [{ title: 'Look at AAA', detail: 'A bank.', tone: 'risk' }] }, facts, 'opportunities').items[0].tone, 'idea');
});

test('news: Google Search grounding, only the user\'s symbols, dates in the window, sources kept', () => {
  const p = prepareNews({ holdings: [{ symbol: 'aaa', name: 'Alpha Bank' }, { symbol: 'B B', name: 'bad' }] }, MODELS[0], '2026-12-02');
  assert.deepEqual(p.holdings, [{ symbol: 'AAA', name: 'Alpha Bank' }]);
  assert.deepEqual(p.request.tools, [{ google_search: {} }]);
  assert.throws(() => prepareNews({ holdings: [] }), /No holdings/);
  const answer = {
    candidates: [{
      content: { parts: [{ text: '```json\n{"items":[{"symbol":"AAA","kind":"upcoming","date":"2026-12-10","title":"Board meeting","summary":"To consider results.","source":"PSX"},{"symbol":"ZZZ","kind":"news","date":"2026-11-30","title":"Not held","summary":"x"},{"symbol":"AAA","kind":"news","date":"2025-01-01","title":"Too old","summary":"x"},{"symbol":"AAA","kind":"upcoming","date":"2026-11-01","title":"Past event","summary":"x"}]}\n```' }] },
      groundingMetadata: {
        webSearchQueries: ['Alpha Bank PSX news'],
        groundingChunks: [{ web: { uri: 'https://example.com/a', title: 'example.com' } }, { web: { uri: 'https://example.com/b', title: 'example.com' } }, { web: { uri: 'http://insecure.test', title: 'x' } }],
      },
    }],
  };
  const out = checkNews(answer, p.holdings, '2026-12-02');
  assert.deepEqual(out.items.map((i) => [i.title, i.kind]), [['Board meeting', 'upcoming'], ['Past event', 'news']]);
  assert.deepEqual(out.sources, [{ title: 'example.com', uri: 'https://example.com/a' }]);
  assert.deepEqual(out.queries, ['Alpha Bank PSX news']);
});

test('scan: file type and size checked; the reading is validated against the user\'s categories', () => {
  assert.throws(() => prepareScan({ file: { mime: 'text/html', data: 'AAAA' } }), /photo/);
  assert.throws(() => prepareScan({ file: { mime: 'image/png', data: '' } }), /empty/);
  const p = prepareScan({ file: { mime: 'image/jpeg', data: 'QUJD' }, categories: { expense: ['Groceries', 'Bills'], income: ['Salary'] } }, MODELS[0], '2026-12-02');
  assert.equal(p.request.contents[0].parts[0].inlineData.mimeType, 'image/jpeg');
  assert.match(p.request.contents[0].parts[1].text, /Groceries \| Bills/);
  const cats = p.categories;
  const ok = checkScan({ readable: true, kind: 'receipt', direction: 'expense', amount: 1234.567, currency: 'PKR', date: '2026-11-30', merchant: 'Corner Store', category: 'groceries', items: [{ name: 'Milk', amount: 300 }], confidence: 0.9 }, cats, '2026-12-02');
  assert.equal(ok.amount, 1234.57);
  assert.equal(ok.category, 'Groceries');
  assert.equal(ok.date, '2026-11-30');
  assert.equal(checkScan({ readable: true, direction: 'expense', amount: 10, date: '2027-05-01', category: 'Salary' }, cats, '2026-12-02').date, null);
  assert.equal(checkScan({ readable: true, direction: 'expense', amount: 10, category: 'Salary' }, cats, '2026-12-02').category, null);
  assert.equal(checkScan({ readable: true, amount: -5 }, cats).readable, false);
  // Pakistani receipts print day first: the printed text wins over the model's month-first reading.
  assert.equal(checkScan({ readable: true, direction: 'expense', amount: 10, date: '2026-01-12', date_text: '01/12/2026' }, cats, '2026-12-02').date, '2026-12-01');
  assert.equal(printedDate('1 Dec 2026'), '2026-12-01');
  assert.equal(printedDate('Dec 1, 2026'), '2026-12-01');
  assert.equal(printedDate('2026-12-01'), '2026-12-01');
  assert.equal(printedDate('31/02/2026'), null);
  assert.equal(printedDate('12-01-26'), '2026-01-12');
  assert.equal(checkScan({ readable: false }, cats).readable, false);
});

test('generate: a busy or missing model hands over to the next; a bad request stops; failures are public errors', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const model = decodeURIComponent(String(url).match(/models\/([^:]+):/)[1]);
    calls.push(model);
    if (model === 'm1') return new Response('{}', { status: 503 });
    if (model === 'm2') return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
  };
  const out = await generate({ key: 'TEST_KEY_PLACEHOLDER', models: ['m1', 'm2', 'm3'], request: {}, fetchImpl, pauseMs: 1 });
  assert.equal(out.model, 'm3');
  assert.deepEqual(calls, ['m1', 'm1', 'm2', 'm3']); // an overloaded model gets one more try
  // Busy first, then a retired fallback: the user hears "busy", not "model not available".
  const busyThenGone = async (url) => (String(url).includes('/a:') ? new Response('{}', { status: 429 }) : new Response('{}', { status: 404 }));
  await assert.rejects(generate({ key: 'k', models: ['a', 'b'], request: {}, fetchImpl: busyThenGone, pauseMs: 1 }), (e) => e.status === 429 && e.reason === 'busy');
  const stop = async () => new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 });
  await assert.rejects(generate({ key: 'k', models: ['a', 'b'], request: {}, fetchImpl: stop }), (e) => e.status === 503 && e.reason === 'not_configured');
  assert.deepEqual(chatModels({ models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }] }),
    [{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }]);
});
