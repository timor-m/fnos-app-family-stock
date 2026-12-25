import {beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import FeedbackAttachmentPicker from '../../packages/ui/src/components/FeedbackAttachmentPicker.vue';
import ManagementModal from '../../packages/ui/src/components/ManagementModal.vue';
const global={stubs:{Teleport:true}};
const photo=new File(['pixels'],'photo.jpg',{type:'image/jpeg'});
beforeEach(()=>{vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android FNAppVer/1.38.5');});
it('keeps multi-file and PDF selection separate from camera capture',async()=>{
 const w=mount(FeedbackAttachmentPicker,{props:{modelValue:[]},global});
 try{
  await w.get('.attachment-add').trigger('click');
  const input=w.get<HTMLInputElement>('input[multiple]');
  expect(input.attributes('accept')).toContain('application/pdf');
  const click=vi.spyOn(input.element,'click');
  await w.get('.image-sources button:last-child').trigger('click');
  expect(click).toHaveBeenCalledOnce();
  expect(w.find('.image-sources').exists()).toBe(false);
  const pdf=new File(['test'],'test.pdf',{type:'application/pdf'});
  Object.defineProperty(input.element,'files',{value:[pdf,photo]});
  await input.trigger('change');
  expect(w.emitted('update:modelValue')![0][0]).toEqual([pdf,photo]);
  await w.setProps({modelValue:[pdf,photo]});
  await w.get('.attachment-add').trigger('click');
  await w.get('.image-sources button').trigger('click');
  const gallery=w.get('.quick-camera input');
  expect(gallery.attributes('accept')).not.toContain('pdf');
  Object.defineProperty(gallery.element,'files',{value:[photo]});
  await gallery.trigger('change');
  await w.get('.quick-camera .confirm').trigger('click');
  expect(w.emitted('update:modelValue')![1][0]).toEqual([pdf,photo,photo]);
 }finally{w.unmount();}
});
it('stages a location photo only on confirmation and closes when disabled',async()=>{
 const w=mount(ManagementModal,{props:{open:true,mode:'create-storage-place',name:'',kind:'',submitting:false,error:''},global});
 try{
  await flushPromises();
  const input=w.get('[aria-label="选择存放位置照片"]');
  await input.trigger('click');
  await w.get('.image-sources button').trigger('click');
  const gallery=w.get('.quick-camera input');
  Object.defineProperty(gallery.element,'files',{value:[photo]});
  await gallery.trigger('change');
  expect(w.emitted('update:photoFile')).toBeUndefined();
  await w.get('.quick-camera .confirm').trigger('click');
  expect(w.emitted('update:photoFile')![0][0]).toBe(photo);
  expect(w.emitted('submit')).toBeUndefined();
  await input.trigger('click');
  await w.setProps({submitting:true});
  expect(w.find('.image-sources').exists()).toBe(false);
 }finally{w.unmount();}
});
