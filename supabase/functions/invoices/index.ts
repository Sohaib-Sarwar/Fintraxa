// Edge Function entry for invoices: CORS, auth, storage, database and pdf.js wiring. Logic lives in handler.js
// (plain JS shared with the Node test suite). Deployed with verify_jwt ON; the user is also checked here, and every
// query below is scoped to that user id (the service role bypasses RLS, so the scoping is explicit).
import { createClient } from '@supabase/supabase-js';
import { getDocumentProxy } from 'unpdf';
import { handle, HttpError } from './handler.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    return keys.default ?? Object.values(keys)[0] as string;
  } catch {
    return '';
  }
}

Deno.serve(async (req) => {
  const headers = { ...CORS, 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !auth?.user) throw new HttpError(401, 'unauthorized', 'Sign in again to manage invoices.');
    const userId = auth.user.id;
    const body = await req.json().catch(() => ({}));

    const out = await handle({
      body,
      userId,
      download: async (bucket: string, path: string) => {
        const { data, error } = await admin.storage.from(bucket).download(path);
        if (error || !data) return null;
        return new Uint8Array(await data.arrayBuffer());
      },
      upload: async (bucket: string, path: string, bytes: Uint8Array) =>
        admin.storage.from(bucket).upload(path, bytes, { contentType: 'application/pdf', upsert: false }),
      remove: async (bucket: string, paths: string[]) => { await admin.storage.from(bucket).remove(paths); },
      rpc: (fn: string, args: Record<string, unknown>) => admin.rpc(fn, args),
      getTransaction: async (id: string) => {
        const { data } = await admin.from('income_expense_transactions').select('id, type, notes')
          .eq('id', id).eq('user_id', userId).maybeSingle();
        return data ?? null;
      },
      openPdf: (bytes: Uint8Array) => getDocumentProxy(bytes, { isEvalSupported: false }),
      newId: () => crypto.randomUUID(),
      today: () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10),   // Pakistan time (UTC+5)
      log: (o: object) => console.log(JSON.stringify(o)),
    });
    return new Response(JSON.stringify(out), { status: 200, headers });
  } catch (err) {
    const e = err instanceof HttpError ? err : new HttpError(500, 'internal', 'Something went wrong with the invoice. Please try again.');
    if (!(err instanceof HttpError)) console.error(JSON.stringify({ fn: 'invoices', stage: 'unhandled', name: (err as Error)?.name }));
    return new Response(JSON.stringify({ error: e.message, code: e.code }), { status: e.status, headers });
  }
});
