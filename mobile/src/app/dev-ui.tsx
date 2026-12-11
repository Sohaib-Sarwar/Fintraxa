/**
 * Component gallery (plan M1-T2): every UI building block with SAMPLE figures (not anyone's data), for
 * checking dark/light, font scaling and TalkBack labels. Development builds only — release builds redirect.
 * Open: fintraxa://dev-ui, or /dev-ui on the web dev server. `?light` forces the light palette.
 * `?receipt=buy|sell|dividend|fund|redeem|bank|expense` shows a sample receipt screen (with its working Download);
 * add `&saved=1` for the image Download saves (the branded twin); trade samples show their broker chip.
 * `?perf=mm|equity|own` shows the fund-performance pill and its sheet, from made-up NAVs through the real engine.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AlertTriangle, Landmark } from '@/ui/icons';
import { pressKey } from '@/lib/amount';
import { addDays, todayIso } from '@/lib/dates';
import { useApp } from '@/lib/store';
import { AreaChart, ShareBar, type Point } from '@/ui/charts';
import { EmptyState, Skeleton } from '@/ui/feedback';
import { Delta, HeroFigure, Money, StatRow } from '@/ui/Figures';
import { Keypad } from '@/ui/Keypad';
import { ListRow } from '@/ui/ListRow';
import { AmcLogo, BankLogo, BrokerLogo, brokerShort, CategoryIcon, StockLogo } from '@/ui/Logos';
import { LOGO_SIZE, ReceiptCard, ReceiptLogo, ReceiptScreen, type ReceiptProps } from '@/ui/Receipt';
import { dividendSections, fundSections, tradeSections, type Fmt } from '@/features/receipts/sections';
import { useReceiptFmt } from '@/features/receipts/useReceiptFmt';
import { fundPerformance } from '@/data/engines';
import { FundPerformancePill, FundPerformanceSheet } from '@/features/invest/FundPerformance';
import { BlackGlass } from '@/ui/BlackGlass';
import { Button, Card, Chip, Divider, Gap, Pill, SectionHeader } from '@/ui/primitives';
import { Screen } from '@/ui/Screen';
import { Segmented } from '@/ui/Segmented';
import { Text } from '@/ui/Text';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

// Deterministic sample series: a gentle climb with noise.
const SAMPLE: Point[] = Array.from({ length: 90 }, (_, i) => ({
  date: addDays(todayIso(), i - 89),
  value: Math.round(1_150_000 + i * 1100 + Math.sin(i / 4) * 9000),
  cost: 1_080_000 + Math.floor(i / 30) * 20_000,
}));

// Sample receipts (made-up figures, never anyone's data) built by the real section builders, for checking the
// receipt and its download on each kind of logo. `&saved=1` shows the branded twin that Download saves.
function sampleReceipt(kind: string, f: Fmt): ReceiptProps {
  const logo = (node: ReactNode) => <ReceiptLogo>{node}</ReceiptLogo>;
  switch (kind) {
    case 'sell': {
      const t = tradeSections({ type: 'sell', quantity: 500, price: '412.35', fee: '612.30', date: '2026-11-14' }, f);
      return { icon: logo(<StockLogo symbol="MCB" size={LOGO_SIZE} shape="square" />), title: 'MCB', subtitle: 'MCB Bank Limited', amount: `+${f.money(t.net.toFixed(2), 2)}`, positive: true, sections: t.sections };
    }
    case 'dividend':
      return { icon: logo(<StockLogo symbol="MEBL" size={LOGO_SIZE} shape="square" />), title: 'MEBL', subtitle: 'Meezan Bank Limited', amount: '+Rs 1,190.00', positive: true, status: 'Interim dividend',
        sections: dividendSections({ shares: '200', dps: '7', gross: '1400', tax: '210', zakat: '0', net: '1190', paymentDate: '2026-10-02', warrantNo: '000123', account: '1234-56789' }, f) };
    case 'fund':
      return { icon: logo(<AmcLogo code="meezan" name="Al Meezan Investments" size={LOGO_SIZE} shape="square" />), title: 'Meezan Cash Fund', subtitle: 'Al Meezan Investments', amount: 'Rs 50,000.00', status: 'Purchase',
        sections: fundSections({ units: '943.1234', nav: '53.0158', gross: '50000', net: '50000', date: '2026-11-10' }, f) };
    case 'redeem':
      return { icon: logo(<AmcLogo code="ubl" name="UBL Funds" size={LOGO_SIZE} shape="square" />), title: 'Al-Ameen Islamic Cash Fund', subtitle: 'UBL Fund Managers', amount: 'Rs 99,262.40', status: 'Redemption',
        sections: fundSections({ units: '-1250.5', nav: '80.1234', gross: '100194.31', net: '99262.40', cgt: '931.91', date: '2026-11-21' }, f) };
    case 'bank':
      return { icon: logo(<BankLogo symbol="UBL" size={LOGO_SIZE} shape="square" />), title: 'Savings account', subtitle: 'UBL Ameen', amount: '+Rs 4,250.00', positive: true, status: 'Savings profit',
        sections: [{ rows: [{ label: 'Date', value: '1 Nov 2026' }, { label: 'Gross profit', value: 'Rs 5,000.00' }, { label: 'Tax withheld (15%)', value: '−Rs 750.00' },
          { label: 'Net credited', value: 'Rs 4,250.00', strong: true }] }] };
    case 'expense':
      return { icon: logo(<CategoryIcon icon="Restaurant" size={LOGO_SIZE} tone="glass" shape="square" />), title: 'Food & Dining', amount: '−Rs 1,850.00', negative: true, status: 'Expense',
        sections: [{ rows: [{ label: 'Date', value: '27 Nov 2026' }, { label: 'Note', value: 'Dinner with friends' }] }] };
    default: {
      const t = tradeSections({ type: 'buy', quantity: 100, price: '252.5', fee: '62.45', date: '2026-11-14' }, f);
      return { icon: logo(<StockLogo symbol="HBL" size={LOGO_SIZE} shape="square" />), title: 'HBL', subtitle: 'Habib Bank Limited', amount: `−${f.money(t.net.toFixed(2), 2)}`, sections: t.sections };
    }
  }
}

/** The trade samples carry their broker as the chip beside Buy / Sell (AKD on the buy, KTrade on the sell). */
const brokerTag = (code: string) => ({ icon: <BrokerLogo code={code} size={18} />, text: brokerShort(code) });

function ReceiptSample({ kind, saved }: { kind: string; saved: boolean }) {
  const f = useReceiptFmt();
  const p = useTheme();
  const base = sampleReceipt(kind, f);
  const r: ReceiptProps = kind === 'buy' ? { ...base, tag: brokerTag('akd') } : kind === 'sell' ? { ...base, tag: brokerTag('ktrade') } : base;
  if (!saved) return <ReceiptScreen receipt={r} file={`sample-${kind}.png`} />;
  return <View style={{ flex: 1, backgroundColor: p.bg, padding: space.md }}><ReceiptCard {...r} brand /></View>;
}

// Fund performance samples (made-up NAVs; MUFAP figures made up to show the comparison).
const PERF_SAMPLES = {
  mm: {
    name: 'Sample Islamic Cash Management Optimizer Fund – Plan II', category: 'Shariah Compliant Money Market', amc: 'ubl',
    prices: [['2026-06-30', 100], ['2026-10-31', 103.4], ['2026-11-26', 104], ['2026-11-27', 104.0284]],
    quote: { return_basis: 'annualized', returns_as_of: '2026-11-27', returns: { d1: 9.98, mtd: 8.24, ytd: 9.80 } },
  },
  // MUFAP unreachable: the app's own figures (Mon → Tue is one day; Fri → Mon would not be).
  own: {
    name: 'Sample Cash Fund', category: 'Money Market', amc: 'ubl',
    prices: [['2026-06-30', 100], ['2026-10-31', 103.4], ['2026-11-26', 104], ['2026-11-27', 104.0284], ['2026-11-30', 104.1124], ['2026-12-01', 104.1394]],
    quote: null,
  },
  equity: {
    name: 'Sample Stock Fund', category: 'Equity', amc: 'meezan',
    prices: [['2026-06-30', 250], ['2026-10-31', 240.5], ['2026-11-26', 256.2], ['2026-11-27', 255.27]],
    quote: { return_basis: 'absolute', returns_as_of: '2026-11-26', returns: { d1: -0.02, mtd: 6.53, ytd: 2.48 } },
  },
} as const;

function PerfSample({ kind }: { kind: keyof typeof PERF_SAMPLES }) {
  const s = PERF_SAMPLES[kind] ?? PERF_SAMPLES.mm;
  const perf = fundPerformance({ prices: s.prices.map(([date, price]) => ({ fund_id: 'F', date, price: String(price), source: 'mufap' })), fundId: 'F', category: s.category, quote: s.quote, today: kind === 'own' ? '2026-12-01' : '2026-11-27' });   // the samples' own dates: fixed prices never go stale
  const [open, setOpen] = useState(true);
  return (
    <Screen back title="Mutual fund">
      <BlackGlass style={{ paddingVertical: space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <AmcLogo code={s.amc} name={s.name} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">{s.name}</Text>
            <Text variant="caption" tone="muted">Sample AMC</Text>
            {perf ? <FundPerformancePill perf={perf} onPress={() => setOpen(true)} /> : null}
          </View>
        </View>
      </BlackGlass>
      <FundPerformanceSheet perf={perf} open={open} onClose={() => setOpen(false)} name={s.name} category={s.category} logo={<AmcLogo code={s.amc} name={s.name} size={40} />} />
    </Screen>
  );
}

export default function DevUi() {
  const p = useTheme();
  const { light, receipt, perf, saved } = useLocalSearchParams<{ light?: string; receipt?: string; perf?: string; saved?: string }>();
  const [seg, setSeg] = useState<'overview' | 'funds' | 'stocks'>('overview');
  const [amount, setAmount] = useState('1250');
  const [scrub, setScrub] = useState<Point | null>(null);
  useEffect(() => { if (light !== undefined) useApp.getState().set({ themePref: 'light' }); }, [light]);
  if (!__DEV__) return <Redirect href="/" />;
  if (perf) return <PerfSample kind={perf as keyof typeof PERF_SAMPLES} />;
  if (receipt) return <ReceiptSample kind={receipt} saved={saved !== undefined} />;
  const last = SAMPLE[SAMPLE.length - 1];

  return (
    <Screen title="UI samples" right={<Pill text="Sample data" tone="accent" />}>
      <HeroFigure label={scrub ? scrub.date : 'Net worth'} value={scrub ? scrub.value : last.value} caption="As of PSX close 13 Nov · NAV 13 Nov">
        {!scrub ? <Delta amount={3420} percent={0.27} suffix="today" /> : null}
      </HeroFigure>
      <AreaChart points={SAMPLE} onScrub={setScrub} format={(v) => `Rs ${(v / 1e6).toFixed(2)}M`} />
      <View style={styles.row}>{['1M', '3M', '1Y', 'All'].map((x) => <Chip key={x} label={x} selected={x === '3M'} />)}</View>
      <Gap h={space.lg} />
      <StatRow stats={[{ label: 'Saved this month', value: 18400, tone: 'auto' }, { label: 'Invested', value: 842100, sub: 'Cost of what you hold' }]} />

      <SectionHeader title="Needs you" />
      <Card padded={false}>
        <View style={styles.need}>
          <View style={[styles.needIcon, { backgroundColor: p.warnSoft }]}><AlertTriangle size={18} color={p.warn} /></View>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">PSX prices are 2 working days behind</Text>
            <Text variant="caption" tone="ink2">Figures use the last published prices.</Text>
          </View>
        </View>
      </Card>

      <SectionHeader title="Holdings" action="See all" onAction={() => {}} />
      <Segmented options={[{ value: 'overview', label: 'Overview' }, { value: 'funds', label: 'Funds' }, { value: 'stocks', label: 'Stocks' }]} value={seg} onChange={setSeg} accessibilityLabel="Sample segments" />
      <Gap h={space.md} />
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <ListRow leading={<StockLogo symbol="OGDC" />} title="OGDC" subtitle="500 shares · avg 268.40" trailing={<Money value={157935} />} trailingSub={<Pill tone="pos" text="+0.79%" />} onPress={() => {}} />
        <Divider inset={52} />
        <ListRow leading={<StockLogo symbol="HUBC" />} title="HUBC" subtitle="300 shares · avg 141.10" trailing={<Money value={46230} />} trailingSub={<Pill tone="neg" text="-1.12%" />} onPress={() => {}} />
        <Divider inset={52} />
        <ListRow leading={<AmcLogo code="meezan" name="Al Meezan" />} title="Meezan Rozana Amdani Fund" subtitle="10,412.3 units · NAV 13 Nov" trailing={<Money value={520615} />}
          trailingSub={<Text variant="caption" tone="pos">+Rs 20.6K · +4.12%</Text>} onPress={() => {}} />
      </Card>

      <SectionHeader title="Where it went" />
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {[['Restaurant', 'Food', 8200, 44.6], ['DirectionsCar', 'Transport', 4100, 22.3], ['Receipt', 'Bills', 3050, 16.6]].map(([icon, name, amt, share], i) => (
          <View key={String(name)}>
            {i > 0 ? <Divider inset={52} /> : null}
            <ListRow leading={<CategoryIcon icon={String(icon)} />} title={String(name)} subtitle={`${share}% of spending`} trailing={<Money value={Number(amt)} />}
              trailingSub={<View style={{ width: 72 }}><ShareBar share={Number(share)} /></View>} onPress={() => {}} />
          </View>
        ))}
      </Card>

      <SectionHeader title="Keypad" />
      <Card>
        <Text variant="display" align="center">Rs {amount || '0'}</Text>
        <Keypad onKey={(k) => setAmount((a) => pressKey(a, k))} />
      </Card>

      <SectionHeader title="States" />
      <Card><EmptyState icon={<Landmark size={32} color={p.muted} />} title="No shares yet" body="Add a trade on the web app." action="Learn more" onAction={() => {}} /></Card>
      <Gap />
      <Card style={{ gap: 10 }}><Skeleton height={14} width={90} /><Skeleton height={40} width="70%" /><Skeleton height={60} /></Card>
      <Gap h={space.lg} />
      <Button label="Primary action" onPress={() => {}} />
      <Gap h={space.sm} />
      <Button label="Secondary" kind="secondary" onPress={() => {}} />
      <Gap h={space.sm} />
      <Button label="Delete" kind="danger" onPress={() => {}} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  need: { flexDirection: 'row', gap: space.md, padding: space.lg },
  needIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
