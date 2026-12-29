import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import ReplenishmentModal from '../../packages/ui/src/components/ReplenishmentModal.vue';
import { request } from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api', () => ({ request: vi.fn(), apiUrl: (s: string) => s }));

it('counts a low group even when no individual item needs stock', async () => {
  const w = mount(InventoryPage, {
    props: {
      filtered: true,
      lowStockOnly: true,
      lowGroups: [{ groupId: 'g', name: '大米', unit: 'kg', quantity: 4, threshold: 5 }],
      pageData: { items: [], page: 1, pageSize: 20, total: 0, physicalCount: 0, subscriptionCount: 0 },
    },
  });
  expect(w.get('[aria-label="全部"] small').text()).toBe('1');
  expect(w.text()).not.toContain('没有匹配的物品');
  await w.get('.depleted-stock-row button').trigger('click');
  expect(w.emitted('open-group')).toEqual([['g']]);
  w.unmount();
});

it('recalculates a suggested conversion, accepts manual overrides and clears ambiguous values', async () => {
  vi.mocked(request).mockResolvedValueOnce({
    groups: [],
    products: [
      {
        productId: 'p',
        unit: '袋',
        specification: '500g/袋',
        name: '大米',
        quantity: 2,
      },
    ],
  });
  const w = mount(ReplenishmentModal, {
    props: { familyId: 'f', initialId: '' },
    global: { stubs: { Teleport: true } },
  });
  await flushPromises();
  await w.get('.primary-button').trigger('click');
  await w.get('[placeholder="例如：大米"]').setValue('米');
  const unit = w.get('[placeholder="kg、升、包"]');
  await unit.setValue('kg');
  await w.get('[placeholder="例如：5"]').setValue(0);
  await w.get('.row').trigger('click');
  expect(w.text()).toContain('合计 1 kg');
  await w.get('.conversion input').setValue(1.5);
  expect(w.text()).toContain('合计 3 kg');
  await unit.setValue('升');
  expect(w.get('.primary-button').attributes('disabled')).toBeDefined();
  await unit.setValue('g');
  expect(w.text()).toContain('合计 1000 g');
  expect(w.get('.primary-button').attributes('disabled')).toBeUndefined();
  w.unmount();
});

import GroupPicker from '../../packages/ui/src/components/GroupPicker.vue';
import ListTools from '../../packages/ui/src/components/ListTools.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import type { AssetEntry } from '../../packages/ui/src/types/api';

const rice = { productId: 'rice', unit: '袋', name: '大米', specification: '5kg/袋', quantity: 1 };
const beans = { ...rice, productId: 'beans', name: '大豆', specification: '500g/袋' };
const saved = {
  id: 'food',
  name: '粮食',
  unit: 'kg',
  threshold: 3,
  version: 2,
  members: [{ ...rice, factor: 4 }],
};

it('keeps selected items on switching to group membership, deduplicating batches and excluding records', async () => {
  const assets = [rice, rice, beans, { ...beans, productId: 'record', trackingMode: 'record' }].map((p, i) => ({
    kind: 'physical',
    key: String(i),
    item: { ...p, batchId: String(i), locationId: 'a' },
  })) as AssetEntry[];
  const w = mount(ListTools, {
    props: {
      scope: 'f',
      mode: 'transfer',
      preferenceKey: 'test:groups',
      filters: {},
      replenishment: true,
      assets,
      locations: [
        { id: 'a', name: '家' },
        { id: 'b', name: '店' },
      ] as any,
    },
    global: { stubs: { Teleport: true, LocationTreePicker: true } },
  });
  await w.get('[title="批量管理"]').trigger('click');
  for (const input of w.findAll('.bulk-row input').slice(0, 2)) await input.setValue(true);
  w.getComponent(FormSelect).vm.$emit('update:modelValue', 'join');
  await flushPromises();
  expect(w.findAll('.bulk-row')).toHaveLength(2);
  expect(w.get('.bulk-count').text()).toContain('已选 1 / 2');
  expect(w.get('.primary-button').text()).toContain('加入补货分组（1）');
  w.unmount();
});

it('bulk add keeps existing conversion and posts exactly one new member', async () => {
  vi.mocked(request)
    .mockReset()
    .mockResolvedValueOnce({ products: [rice, beans], groups: [saved] })
    .mockResolvedValueOnce({});
  const w = mount(GroupPicker, {
    props: { mode: 'bulk', familyId: 'f', items: [rice, beans] },
    global: { stubs: { Teleport: true } },
  });
  await flushPromises();
  await w.get('[type="radio"]').setValue(true);
  expect(w.findAll('.conversion')).toHaveLength(1);
  await w.get('form').trigger('submit');
  await flushPromises();
  const payload = JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body));
  expect(payload.members.map((m: any) => m.factor)).toEqual([4, 0.5]);
  expect(payload.version).toBe(2);
  expect(w.emitted('changed')).toHaveLength(1);
  w.unmount();
});

it('intake stages a choice without writing before the enclosing form commits', async () => {
  vi.mocked(request)
    .mockReset()
    .mockResolvedValueOnce({ products: [rice], groups: [saved] });
  const w = mount(GroupPicker, {
    props: { mode: 'intake', familyId: 'f', items: [{ ...beans, productId: '' }] },
    global: { stubs: { Teleport: true } },
  });
  await flushPromises();
  await w.get('[type="radio"]').setValue(true);
  await w.get('form').trigger('submit');
  expect(request).toHaveBeenCalledTimes(1);
  expect(w.emitted('selected')?.[0][0]).toMatchObject({ id: 'food', version: 2, factor: 0.5, sourceUnit: '袋' });
  w.unmount();
});
