import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ReceiptIntake from '../../packages/ui/src/components/ReceiptIntake.vue';
import { request } from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));

it('keeps the receipt sheet open on cancel, enforces 8 MB and reads once after confirmation',async()=>{
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android 14; wv)');
  vi.mocked(request).mockResolvedValue({lines:[],rows:[],digest:'',warning:''});
  const wrapper=mount(ReceiptIntake,{props:{family:{id:'family',locations:[]} as any,categories:[]},global:{stubs:{Teleport:true}}});
  try {
    const button=wrapper.get('input[capture]');
    await button.trigger('click');
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    await flushPromises();
    expect(wrapper.find('.quick-camera').exists()).toBe(false);
    expect(wrapper.emitted('close')).toBeUndefined();
    await button.trigger('click');
    const gallery=wrapper.get('.quick-camera input');
    const image=new File(['pixels'],'receipt.jpg',{type:'image/jpeg'});
    Object.defineProperty(gallery.element,'files',{configurable:true,value:[{size:8*1024*1024+1}]});
    await gallery.trigger('change');
    expect(wrapper.get('.quick-camera [role=alert]').text()).toContain('8 MB');
    Object.defineProperty(gallery.element,'files',{value:[image]});
    await gallery.trigger('change');
    expect(request).not.toHaveBeenCalled();
    await wrapper.get('.quick-camera .confirm').trigger('click');
    await flushPromises();
    expect(request).toHaveBeenCalledTimes(1);
    const [path,options]=vi.mocked(request).mock.calls[0];
    expect(path).toBe('inventory/receipt-read');
    expect((options!.body as FormData).get('image')).toBe(image);
  }finally{wrapper.unmount();}
});

it('offers both camera and gallery on the Android receipt image picker',async()=>{
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android FNAppType/mobile');
  const w=mount(ReceiptIntake,{props:{family:{id:'family',locations:[]} as any,categories:[]},global:{stubs:{Teleport:true}}});
  try{
    await w.get('[aria-label="拍摄或上传小票"]').trigger('click');
    expect(w.get('.image-sources').text()).toContain('从相册选择');
    await w.get('.image-sources button').trigger('click');
    expect(w.get('.quick-camera input').attributes('accept')).toContain('image/webp');
    await w.setProps({family:{id:'other',locations:[]} as any});
    expect(w.find('.quick-camera').exists()).toBe(false);
  }finally{w.unmount();}
});
