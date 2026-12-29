import { nextProgress, startProgress, visibleSteps } from '../refreshSteps';
import { heldCodes } from '@/lib/phoneManagers';

const holdings = (psx: string[], funds: string[]) => ({ type: 'holdings', psx, funds } as never);

test('Funds only: no Stocks row and no MCB row; the AI row only when it runs', () => {
  let p = startProgress('funds');
  expect(visibleSteps(p)).toEqual(['holdings', 'funds', 'save']);
  p = nextProgress(p, holdings([], ['A', 'B']));
  expect(visibleSteps(p)).toEqual(['holdings', 'funds', 'save']);
  p = nextProgress(p, { type: 'ai_start' } as never);
  expect(visibleSteps(p)).toEqual(['holdings', 'funds', 'official', 'save']);
});

test('PSX only: no Funds row; Both with no funds held drops Funds once holdings are known', () => {
  expect(visibleSteps(startProgress('psx'))).toEqual(['holdings', 'stocks', 'save']);
  const p = nextProgress(startProgress('all'), holdings(['FFC'], []));
  expect(visibleSteps(p)).toEqual(['holdings', 'stocks', 'save']);
  expect(visibleSteps(nextProgress(p, { type: 'saving', psx: 1, funds: 0 } as never))).toEqual(['holdings', 'stocks', 'save']);
});

test('the phone reads the pages of managers held now: some position above 0.01 units', () => {
  const r = (account_id: string, unit_delta: number, unit_class: string | null = '', code = 'mcb') => ({ account_id, fund_id: `f-${code}`, unit_class, unit_delta, mf_funds: { mf_amcs: { code } } });
  expect(heldCodes([])).toEqual([]);
  expect(heldCodes([r('a', 100), r('a', -100)])).toEqual([]);
  expect(heldCodes([r('a', 100), r('a', -99.995)])).toEqual([]);
  expect(heldCodes([r('a', 50), r('b', 30), r('a', -50)])).toEqual(['mcb']);
  expect(heldCodes([r('a', 5, 'Growth'), r('a', -5, '')])).toEqual(['mcb']);
  expect(heldCodes([r('a', 5, '', 'ubl'), r('a', 5), r('a', -5)])).toEqual(['ubl']);
});
