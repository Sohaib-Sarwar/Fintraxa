/**
 * Official invoices on the phone (owner, 2026-12-10): NUST semester fee, hostel rent and mess bills, stored privately
 * and linked to the transaction they paid. Same server flow as the web (`invoices` Edge Function); the shared client
 * and reader come from the web app (`@core/invoices/*`), typed here once.
 */
import { useQuery } from '@tanstack/react-query';
import * as Client from '@core/invoices/client.js';
import * as Nust from '@core/invoices/nust.js';
import { useUid } from '@/data/queries';
import { queryClient } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';

export type InvoiceKind = 'nust_fee' | 'hostel_rent' | 'mess_bill';
export type InvoiceDoc = {
  id: string; transaction_id: string | null; kind: InvoiceKind; invoice_no: string; term: string | null; bill_month: string | null;
  issued_on: string | null; due_on: string | null; amount: string | number; instalment_no: number | null; instalment_count: number | null;
  title: string; storage_path: string; bytes: number; source: string; created_at: string;
};
export type Candidate = { id: string; date: string; amount: number | string; notes: string | null; category: string | null; has_document: boolean; reason: 'invoice_no' | 'amount_date' };
export type InvoiceRead =
  | {
    kind: 'invoice'; title: string; file_name: string; note: string; bytes: number; storage_path: string;
    invoice: { kind: InvoiceKind; invoice_no: string; term: string | null; bill_month: string | null; issued_on: string; due_on: string; amount: string; hostel: string | null };
    duplicate: { document_id: string; transaction_id: string | null; title: string; same_file: boolean } | null;
    candidates: Candidate[]; category: { id: string; name: string } | null; suggested_transaction_id: string | null;
  }
  | { kind: 'unknown'; reason: string; message: string };
export type InvoiceSaved = { saved: true; document_id: string; transaction_id: string; created: boolean; title: string; file_name: string };

export const INVOICE_KINDS = Nust.INVOICE_KINDS as Record<InvoiceKind, string>;
export const KIND_ORDER = Nust.KIND_ORDER as readonly InvoiceKind[];
/** Category icon names (MUI names, as categories store them) per kind. */
export const KIND_ICON: Record<InvoiceKind, string> = { nust_fee: 'School', hostel_rent: 'Home', mess_bill: 'Restaurant' };
export const InvoiceUploadError = Client.InvoiceUploadError as unknown as new (message: string, code?: string) => Error & { code: string };
export const fileSize = Nust.fileSize as (bytes: number) => string;
export const searchInvoices = Nust.searchInvoices as (docs: InvoiceDoc[], q?: string, kind?: string) => InvoiceDoc[];
export const invoiceFileName = Nust.invoiceFileName as (doc: Partial<InvoiceDoc>) => string;
export const invoiceKindOfCategory = Client.invoiceKindOfCategory as (name: string | null | undefined) => InvoiceKind | null;
export const checkInvoiceFile = Client.checkInvoiceFile as (bytes: Uint8Array) => void;
export const missingInvoices = Client.missingInvoices as <T extends { id: string; type: string; date: string; categories?: { name?: string | null } | null }>(txns: T[], docs: InvoiceDoc[]) => { txn: T; kind: InvoiceKind }[];
export const numberLabel = (d: { kind: InvoiceKind; invoice_no: string }) => `${d.kind === 'mess_bill' ? 'Challan' : 'Invoice'} ${d.invoice_no}`;

export const readInvoice = (path: string) => Client.readInvoice(supabase, path) as Promise<InvoiceRead>;
type SaveArgs = { storagePath: string; transactionId?: string | null; paidOn?: string | null };
export const saveInvoice = (a: SaveArgs) => (Client.saveInvoice as unknown as (sb: typeof supabase, a: SaveArgs) => Promise<InvoiceSaved>)(supabase, a);
export const deleteInvoice = (id: string) => Client.deleteInvoice(supabase, id) as Promise<{ deleted: true }>;
export const discardStaged = (path: string | null) => Client.discardStaged(supabase, path) as Promise<void>;
export const invoiceLink = (doc: InvoiceDoc, download = true) => Client.invoiceLink(supabase, doc, { download }) as Promise<string>;

export function useInvoices() {
  const uid = useUid();
  return useQuery({
    queryKey: ['invoices', uid],
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('transaction_documents').select(Client.DOC_SELECT)
        .eq('user_id', uid!).order('due_on', { ascending: false }).limit(1000);
      if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return [] as InvoiceDoc[]; throw error; }
      return (data ?? []) as unknown as InvoiceDoc[];
    },
  });
}

export function useTransactionInvoice(transactionId: string | undefined) {
  const q = useInvoices();
  return (q.data ?? []).find((d) => d.transaction_id === transactionId) ?? null;
}

/** After a save or delete: invoices, and the finance views (a new expense may have been recorded). */
export function refreshAfterInvoice() {
  ['invoices', 'ie-all-transactions', 'ie-transactions', 'ie-free-cash', 'mf-free-cash', 'home-ie-txns', 'home-ie-txns-all', 'categories', 'snapshots']
    .forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
}
