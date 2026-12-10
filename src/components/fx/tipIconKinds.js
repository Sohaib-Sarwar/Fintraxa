/** Which glyph each hover-row kind uses (see tipIcons.jsx); kept apart so components and helpers stay in separate files. */
import {
  AccountBalanceRounded, PieChartRounded, PaymentsRounded, SavingsRounded, WorkRounded, ShoppingBagRounded, SpaRounded,
  TrendingUpRounded, ReceiptLongRounded, AccountBalanceWalletRounded, CategoryRounded, BarChartRounded,
} from '@mui/icons-material';

export const GLYPH = {
  funds: PieChartRounded, mutual_funds: PieChartRounded,
  dividends: PaymentsRounded,
  savings: AccountBalanceRounded, kept: SavingsRounded,
  active: WorkRounded, income: WorkRounded,
  passive: SpaRounded, other: CategoryRounded,
  expenses: ShoppingBagRounded, spent: ShoppingBagRounded,
  value: AccountBalanceWalletRounded, invested: SavingsRounded,
  gain: TrendingUpRounded, realized: ReceiptLongRounded, tax: ReceiptLongRounded, gross: BarChartRounded,
  portfolio: AccountBalanceWalletRounded,
};

/** Does this kind have an icon? PSX shares and the KSE-100 use the exchange's mark. */
export const hasTipIcon = (kind) => kind === 'stocks' || kind === 'index' || !!GLYPH[kind];
