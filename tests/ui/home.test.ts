import {mount} from '@vue/test-utils';
import {expect,it,vi} from 'vitest';
import OverviewAnalysis from '../../packages/ui/src/components/OverviewAnalysis.vue';
import HomeSettings from '../../packages/ui/src/components/HomeSettings.vue';
import {defaultHome,parseHome} from '../../packages/shared/home';
import {request} from '../../packages/ui/src/utils/api';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));

it('switches charts and opens the unified expense statistics',async()=>{
  const wrapper=mount(OverviewAnalysis,{props:{initial:'category',subscriptions:[],stats:{category:[],location:[],expiry:[]}}});
  await wrapper.get('.expense-link').trigger('click');
  expect(wrapper.emitted('open-expenses')).toEqual([[]]);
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
  expect(defaultHome.modules).toHaveLength(10);expect(defaultHome.modules).toContain('documents');
  expect(parseHome(payload.preferences)).toEqual(payload.preferences);
  expect(parseHome({...defaultHome,modules:['documents']})).not.toBeNull();
  expect(parseHome({...defaultHome,actions:['scan','scan']})).toBeNull();
  expect(parseHome({...defaultHome,limit:999})).toBeNull();
  expect(parseHome({...defaultHome,chart:'unknown'})).toBeNull();
});
