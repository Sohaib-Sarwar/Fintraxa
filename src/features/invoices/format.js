/** Small helpers shared by the invoice screens (kept out of component files for fast refresh). */

/** Category-style icon per invoice kind (MUI icon names, as categories store them). */
export const KIND_ICON = { nust_fee: 'School', hostel_rent: 'Home', mess_bill: 'Restaurant' };

export const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** "Invoice 0700101" / "Challan 300101". */
export const numberLabel = (doc) => `${doc.kind === 'mess_bill' ? 'Challan' : 'Invoice'} ${doc.invoice_no}`;

/** Start a download from a URL without leaving the page. */
export function saveFromUrl(url) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
