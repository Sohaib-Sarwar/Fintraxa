import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuthStore } from '../../store/authStore';
import { DOC_SELECT } from './client';

/** The signed-in user's official invoices (metadata only; files are fetched by signed link on demand). */
export function useInvoices() {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ['invoices', user?.id],
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('transaction_documents').select(DOC_SELECT)
        .eq('user_id', user.id).order('due_on', { ascending: false }).limit(1000);
      // Before the table exists (older database) there are simply no invoices.
      if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return []; throw error; }
      return data ?? [];
    },
  });
}

/** The invoice linked to one transaction, if any. */
export function useTransactionInvoice(transactionId) {
  const q = useInvoices();
  return { ...q, data: (q.data ?? []).find((d) => d.transaction_id === transactionId) ?? null };
}

/** After saving or deleting: invoices and (a new expense may have been recorded) the finance views. */
export function useInvoicesRefresh() {
  const qc = useQueryClient();
  return () => ['invoices', 'ie-all-transactions', 'ie-transactions', 'ie-free-cash', 'mf-free-cash', 'home-ie-txns', 'home-ie-txns-all', 'categories']
    .forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}
