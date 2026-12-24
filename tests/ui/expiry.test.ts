import { expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import ExpiryPage from '../../packages/ui/src/components/ExpiryPage.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import type { AssetPage, InventoryItem } from '../../packages/ui/src/types/api';
const page=(items:InventoryItem[]):AssetPage=>({items:items.map(item=>({kind:'physical',key:item.batchId,item})),page:1,pageSize:20,total:items.length,physicalCount:items.length,subscriptionCount:0});

it('distinguishes an empty expiry queue from having no inventory', () => {
  const wrapper = mount(ExpiryPage, { props: { pageData: page([]), filtered: false } });
  expect(wrapper.get('[role="status"]').text()).toContain('暂无到期或续费事项');
  expect(wrapper.text()).not.toContain('暂无库存记录');
  expect(wrapper.findComponent(StockCard).exists()).toBe(false);
  wrapper.unmount();
});

it('offers a reset action when expiry filters have no matches', async () => {
  const wrapper = mount(ExpiryPage, { props: { pageData: page([]), filtered: true } });
  expect(wrapper.get('[role="status"]').text()).toContain('没有匹配的到期事项');
  const clear=wrapper.get('.empty-state button');
  expect(clear.text()).toBe('清除筛选');
  await clear.trigger('click');
  expect(wrapper.emitted('clear-filters')).toHaveLength(1);
  wrapper.unmount();
});

it('keeps expiry-first rows and forwards the original batch for inventory actions', async () => {
  const item = { batchId: 'milk', name: '牛奶', categoryKey: 'food', categoryName: '食品', quantity: 2, unit: '盒', expirationDate: '2026-12-03', daysRemaining: 1 } as InventoryItem;
  const wrapper = mount(ExpiryPage, { props: { pageData: page([item]), filtered: false } });
  expect(wrapper.findComponent(StockCard).props('item')).toEqual(item);expect(wrapper.get('.stock-date').text()).toContain('到期日期');expect(wrapper.get('time').attributes('datetime')).toBe('2026-12-03');
  await wrapper.get('.more-trigger').trigger('click');
  expect(wrapper.emitted('operate')).toBeUndefined();
  expect(wrapper.get('.card-popover').isVisible()).toBe(true);
  await wrapper.get('[aria-label="物品详情 牛奶"]').trigger('click');
  expect(wrapper.emitted('operate')?.[0]).toEqual([item]);
  await wrapper.get('[title="快捷消耗 1 盒"]').trigger('click');
  expect(wrapper.emitted('quick-consume')?.[0]).toEqual([item, 'one']);
  await wrapper.get('.more-trigger').trigger('click');
  await wrapper.get('[aria-label="标记 牛奶 已用完"]').trigger('click');
  expect(wrapper.emitted('quick-consume')?.[1]).toEqual([item, 'all']);
  expect(wrapper.emitted('operate')).toHaveLength(1);
  expect(wrapper.get('.card-popover').isVisible()).toBe(false);
  wrapper.unmount();
});
