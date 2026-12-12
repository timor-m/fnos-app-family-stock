import {mount} from '@vue/test-utils';
import {expect,it,vi} from 'vitest';
import OverviewAnalysis from '../../packages/ui/src/components/OverviewAnalysis.vue';
import HomeSettings from '../../packages/ui/src/components/HomeSettings.vue';
import {defaultHome,parseHome} from '../../packages/shared/home';
import {request} from '../../packages/ui/src/utils/api';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));

it('estimates active costs separately by currency and lets members switch charts',async()=>{
  const wrapper=mount(OverviewAnalysis,{props:{initial:'category',subscriptions:[
    {currency:'CNY',cycle:'monthly',amountCents:1200},
    {currency:'CNY',cycle:'quarterly',amountCents:300},
    {currency:'USD',cycle:'yearly',amountCents:1200},
    {currency:'USD',cycle:'weekly',amountCents:300}
  ] as any}});
  await wrapper.findAll('button')[3].trigger('click');
  expect(wrapper.findAll('.cost').map(row=>row.text())).toEqual(['CNY月均 13.00年计 156.00','USD月均 14.00年计 168.00']);
  await wrapper.setProps({initial:'location'});
  expect(wrapper.text()).toContain('暂无在库批次');
});

it('keeps edits local until save, submits the visible order and retains it after failure',async()=>{
  const wrapper=mount(HomeSettings,{props:{familyId:'f',familyName:'家',preferences:defaultHome},
    global:{stubs:{ModalFrame:{template:'<div><slot/></div>'}}}});
  await wrapper.findAll('.choices button')[2].trigger('click');
  await wrapper.get('[aria-label="上移库存概况"]').trigger('click');
  expect(request).not.toHaveBeenCalled();
  vi.mocked(request).mockRejectedValueOnce(new Error('保存失败'));
  await wrapper.get('form').trigger('submit');
  expect(wrapper.text()).toContain('保存失败');
  expect(wrapper.emitted('saved')).toBeUndefined();
  const payload=JSON.parse(String(vi.mocked(request).mock.calls[0][1]?.body));
  expect(payload.familyId).toBe('f');
  expect(payload.preferences.modules).toEqual(['metrics','shortcuts','expiry']);
  expect(defaultHome.modules).toHaveLength(9);
  expect(parseHome(payload.preferences)).toEqual(payload.preferences);
  expect(parseHome({...defaultHome,actions:['scan','scan']})).toBeNull();
  expect(parseHome({...defaultHome,limit:999})).toBeNull();
  expect(parseHome({...defaultHome,chart:'unknown'})).toBeNull();
});
