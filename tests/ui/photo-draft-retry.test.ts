import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PhotoIntakeModal from '../../packages/ui/src/components/PhotoIntakeModal.vue';
import { request } from '../../packages/ui/src/utils/api';

vi.mock('../../packages/ui/src/utils/api', async importOriginal => ({
  ...await importOriginal<typeof import('../../packages/ui/src/utils/api')>(),
  request: vi.fn()
}));

it('keeps confirmation visible before recognition and enables it when the draft is ready', async () => {
  const wrapper = mount(PhotoIntakeModal, {
    props:{open:false, family:null, categories:[], selectedLocationId:'', intakeId:''},
    global:{stubs:{Teleport:true}}
  });
  try {
    await wrapper.setProps({open:true});
    expect(wrapper.get('.modal-footer .primary-button').attributes('disabled')).toBeDefined();
    await wrapper.setProps({open:false});
    vi.mocked(request).mockResolvedValueOnce({id:'review',version:1,status:'needs_review',processingStage:'needs_review',locationId:'home',categoryId:'food',userValues:{name:'演示商品'},media:[],jobs:[],ocrResults:[],candidates:[]});
    await wrapper.setProps({open:true,intakeId:'review'});
    await flushPromises();
    expect(wrapper.get('.modal-footer .primary-button').attributes('disabled')).toBeUndefined();
  } finally { wrapper.unmount(); }
});

it('keeps the current draft after failed next and close, and retries the same values', async () => {
  const api = vi.mocked(request);
  api.mockResolvedValueOnce({id:'draft',status:'draft',userValues:{quantity:7},media:[],jobs:[],ocrResults:[],candidates:[]});
  const wrapper = mount(PhotoIntakeModal, {
    props:{open:false, family:null, categories:[], selectedLocationId:'', intakeId:'draft'},
    global:{stubs:{Teleport:true}}
  });
  try {
    await wrapper.setProps({open:true});
    await flushPromises();
    const click = async (label:string) => {
      await wrapper.findAll('button').find(button => button.text() === label)!.trigger('click');
      await flushPromises();
    };
    api.mockRejectedValueOnce(new Error('网络中断'));
    await click('保存并拍下一件');
    expect(wrapper.emitted('next-saved')).toBeUndefined();
    expect(wrapper.get('[role="alert"]').text()).toContain('本次修改尚未保存');
    api.mockRejectedValueOnce(new Error('网络中断'));
    await click('关闭');
    expect(wrapper.emitted('close')).toBeUndefined();
    api.mockResolvedValue({});
    await click('重试保存');
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(JSON.parse(String(api.mock.lastCall?.[1]?.body)).values.quantity).toBe(7);
    await click('保存并拍下一件');
    expect(wrapper.emitted('next-saved')).toHaveLength(1);
  } finally { wrapper.unmount(); }
});
