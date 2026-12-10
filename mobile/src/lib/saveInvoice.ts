/**
 * Save an official invoice PDF on the phone (owner, 2026-12-10), under its formal name ("Mess Bill – October 2025.pdf").
 *   Android: the system folder picker (Storage Access Framework) — opens at the folder chosen last time, so it is one
 *            tap after the first; no storage permission is needed and nothing else on the phone is readable.
 *   Web (/m): a 60-second signed link that the browser downloads under the same name.
 * The file comes from the private bucket through a 60-second signed link; nothing is cached by the app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory } from 'expo-file-system';
import { Platform } from 'react-native';
import { invoiceFileName, invoiceLink, type InvoiceDoc } from '@/features/invoices/invoices';
import { holdSession } from './activity';

const FOLDER_KEY = 'invoice-folder-uri';

export type InvoiceSaveResult = 'saved' | 'cancelled';

export async function saveInvoicePdf(doc: InvoiceDoc): Promise<InvoiceSaveResult> {
  if (Platform.OS === 'web') {
    const url = await invoiceLink(doc, true);
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return 'saved';
  }
  const last = await AsyncStorage.getItem(FOLDER_KEY).catch(() => null);
  let dir: Directory;
  try {
    // The picker is a system screen, not "leaving the app" (auto-lock): held while it is open.
    dir = await holdSession(() => Directory.pickDirectoryAsync(last ?? undefined));
  } catch {
    return 'cancelled';                                    // the user backed out of the picker
  }
  await AsyncStorage.setItem(FOLDER_KEY, dir.uri).catch(() => {});
  const res = await fetch(await invoiceLink(doc, false));
  if (!res.ok) throw new Error(`download ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const file = dir.createFile(invoiceFileName(doc).replace(/\.pdf$/i, ''), 'application/pdf');
  await file.write(bytes);
  return 'saved';
}
