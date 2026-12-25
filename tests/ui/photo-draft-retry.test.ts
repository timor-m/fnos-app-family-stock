import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PhotoIntakeModal from '../../packages/ui/src/components/PhotoIntakeModal.vue';
import { defineComponent } from 'vue';
import ConfirmDialog from '../../packages/ui/src/components/ConfirmDialog.vue';
import { useConfirm } from '../../packages/ui/src/composables/useConfirm';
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

it.each(['iPhone', 'Android FNAppVer/1.38.5'])('uploads multipart images with progress and correct roles on %s', async ua => {
  vi.spyOn(navigator,'userAgent','get').mockReturnValue(ua);
  const draft = {id:'upload-draft',version:1,status:'needs_review',processingStage:'needs_review',locationId:'home',categoryId:'food',userValues:{},media:[],jobs:[],ocrResults:[],candidates:[]};
  const api = vi.mocked(request);
  api.mockReset();
  const candidates=[{id:'old-name',fieldKey:'name',value:'旧药',source:'ocr_rule',confidence:0.9,basedOnVersion:1,evidence:{}},{id:'old-brand',fieldKey:'brand',value:'识别品牌',source:'ocr_rule',confidence:0.9,basedOnVersion:1,evidence:{}}];
  api.mockResolvedValueOnce({...draft,userValues:{name:'旧药',brand:'用户手改品牌'},candidates,media:[{id:'old-photo',imageRole:'product',mimeType:'image/png'}]})
    .mockResolvedValueOnce({}).mockResolvedValueOnce({...draft,candidates:[{...candidates[0],id:'new-name',value:'新药'}],media:[{id:'photo',imageRole:'product',mimeType:'image/png'}]});
  class UploadRequest {
    static sent: UploadRequest;
    headers: Record<string,string> = {};
    method = ''; url = ''; status = 0; responseText = ''; body: FormData | null = null;
    upload = {onprogress: null as ((event: {lengthComputable:boolean;loaded:number;total:number}) => void) | null};
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    open(method:string,url:string) { this.method=method;this.url=url; }
    setRequestHeader(name:string,value:string) { this.headers[name.toLowerCase()]=value; }
    send(body:FormData) {
      this.body=body;UploadRequest.sent=this;
      // Match the Docker middleware's required marker when the XHR actually sends.
      this.status=this.headers['x-family-stock-request']==='1'?202:403;
      this.responseText=JSON.stringify(this.status===202?{ok:true,data:{imageId:'photo'}}:{ok:false,error:{message:'请从家藏页面提交操作'}});
    }
  }
  vi.stubGlobal('XMLHttpRequest', UploadRequest);
  // Thumbnail creation is optional; keep this test focused on the upload transport.
  vi.stubGlobal('Image', class {
    onerror: (() => void) | null = null;
    set src(_value:string) { queueMicrotask(() => this.onerror?.()); }
  });
  vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:upload-photo');
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(() => {});
  const wrapper = mount(PhotoIntakeModal, {
    props:{open:false,family:null,categories:[],selectedLocationId:'home',intakeId:'upload-draft'},
    global:{stubs:{Teleport:true}}
  });
  try {
    await wrapper.setProps({open:true});await flushPromises();
    const input=wrapper.get<HTMLInputElement>('input[type=file]');
    const file=new File(['photo bytes'],'label.png',{type:'image/png'});
    Object.defineProperty(input.element,'files',{value:[file],configurable:true});
    if (ua.startsWith('Android')) {
      await input.trigger('click');
      const gallery=wrapper.get('.quick-camera input');
      Object.defineProperty(gallery.element,'files',{value:[file]});
      await gallery.trigger('change');
      await wrapper.get('.quick-camera .confirm').trigger('click');
    } else await input.trigger('change');
    await flushPromises();
    const xhr=UploadRequest.sent;
    expect(xhr.method).toBe('POST');expect(xhr.url).toContain('/api/intakes/upload-draft/images');
    expect(xhr.body?.get('imageRole')).toBe('product');expect(xhr.body?.get('image')).toBe(file);
    expect(xhr.headers['content-type']).toBeUndefined(); // The browser supplies the multipart boundary.
    xhr.upload.onprogress?.({lengthComputable:true,loaded:1,total:4});await flushPromises();
    expect(wrapper.get('.upload-progress').text()).toContain('上传中 25%');
    xhr.onload?.();await flushPromises();
    expect(wrapper.find('.upload-error').exists()).toBe(false);
    expect(wrapper.find('.upload-progress').exists()).toBe(false);
    expect(wrapper.get('.image-action').text()).toContain('重拍当前物品');
    expect(input.attributes('disabled')).toBeUndefined();
    expect(api).toHaveBeenLastCalledWith('intakes/upload-draft');
    expect(wrapper.get<HTMLInputElement>('input[placeholder="请输入或确认商品名称"]').element.value).toBe('新药');
    const brand=wrapper.findAll('label').find(label=>label.text()==='品牌')!;
    expect(brand.get<HTMLInputElement>('input').element.value).toBe('用户手改品牌');

    // A failed second shot must not drop the previously saved image or submit a partial draft.
    await wrapper.findAll('[aria-label="拍照模式"] button')[1].trigger('click');
    const label=wrapper.findAll<HTMLInputElement>('.image-picker input')[1];
    const labelFile=new File(['label'],'ingredients.png',{type:'image/png'});
    Object.defineProperty(label.element,'files',{value:[labelFile],configurable:true});
    api.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({
      ...draft,media:[{id:'photo',imageRole:'product'},{id:'label',imageRole:'label'}]
    });
    if (ua.startsWith('Android')) {
      await label.trigger('click');
      const gallery=wrapper.get('.quick-camera input');
      Object.defineProperty(gallery.element,'files',{value:[labelFile]});
      await gallery.trigger('change');
      await wrapper.get('.quick-camera .confirm').trigger('click');
    } else await label.trigger('change');
    await flushPromises();
    const failed=UploadRequest.sent;
    failed.onerror?.();await flushPromises();
    expect(wrapper.get('.modal-footer .primary-button').attributes('disabled')).toBeDefined();
    expect(wrapper.get('.image-picker img').attributes('src')).toBe('blob:upload-photo');
    await wrapper.get('.upload-retry').trigger('click');await flushPromises();
    const retry=UploadRequest.sent;
    expect(retry).not.toBe(failed);
    expect(retry.body?.get('imageRole')).toBe('label');
    expect(retry.body?.get('image')).toBe(labelFile);
    retry.onload?.();await flushPromises();
    expect(wrapper.findAll('.image-picker img')).toHaveLength(2);
    expect(wrapper.find('.upload-error').exists()).toBe(false);
    expect(wrapper.get('.modal-footer .primary-button').attributes('disabled')).toBeUndefined();
  } finally { wrapper.unmount();vi.unstubAllGlobals(); }
});


it('cancels the old item and clears recognition when switching items', async () => {
  const api=vi.mocked(request);api.mockReset();
  api.mockResolvedValueOnce({id:'old-item',version:1,status:'needs_review',processingStage:'needs_review',locationId:'home',userValues:{name:'旧药',quantity:3,locationId:'home'},media:[{id:'old-photo',imageRole:'product',mimeType:'image/png'}],jobs:[],ocrResults:[],candidates:[]}).mockResolvedValue({});
  const Host=defineComponent({components:{PhotoIntakeModal,ConfirmDialog},props:{open:Boolean},setup(){return useConfirm();},template:`<PhotoIntakeModal :open="open" :family="null" :categories="[]" selected-location-id="home" intake-id="old-item"/><ConfirmDialog :open="!!confirmState" :title="confirmState?.title||''" :message="confirmState?.message||''" @confirm="resolveConfirm(true)" @cancel="resolveConfirm(false)"/>`});
  const wrapper=mount(Host,{props:{open:false},global:{stubs:{Teleport:true}}});
  try {
    await wrapper.setProps({open:true});await flushPromises();
    await wrapper.findAll('button').find(b=>b.text()==='换一件物品')!.trigger('click');
    expect(api.mock.calls.some(call=>call[0]==='intakes/old-item/cancel')).toBe(false);
    expect(wrapper.findAll('[role=alertdialog]')).toHaveLength(1);
    await wrapper.get('.confirm-dialog button.confirm').trigger('click');await flushPromises();
    expect(api).toHaveBeenCalledWith('intakes/old-item/cancel',{method:'POST'});
    expect(wrapper.text()).not.toContain('旧药');
    expect(wrapper.find('.image-preview').exists()).toBe(false);
    expect(wrapper.find('.photo-replace-item').exists()).toBe(false);
    expect(wrapper.getComponent(PhotoIntakeModal).emitted('updated')).toBeDefined();
  } finally {wrapper.unmount();}
});

it.each(['draft','queued','ocr_processing','ai_processing','failed'])('allows immediate manual confirmation during %s',async status=>{
 const api=vi.mocked(request);api.mockReset();
 api.mockResolvedValueOnce({id:'early',version:1,status,processingStage:status==='draft'?'waiting_runtime':status,locationId:'home',categoryId:'food',userValues:{},media:[],jobs:[],ocrResults:[],candidates:[]}).mockResolvedValue({});
 const wrapper=mount(PhotoIntakeModal,{props:{open:false,family:null,categories:[],selectedLocationId:'home',intakeId:'early'},global:{stubs:{Teleport:true}}});
 try{
  await wrapper.setProps({open:true});await flushPromises();
  await wrapper.get('input[placeholder="请输入或确认商品名称"]').setValue('牛奶');
  await wrapper.get('form').trigger('submit');await flushPromises();
  expect(api).toHaveBeenCalledWith('intakes/early/complete',expect.objectContaining({body:expect.stringContaining('牛奶')}));
  expect(wrapper.emitted('completed')).toHaveLength(1);
 }finally{wrapper.unmount();}
});

it('carries manual values into photo intake and drops only unchanged lookup values on rescan', async () => {
  const wrapper = mount(PhotoIntakeModal, {
    props: {
      open:false, family:{id:'f',name:'家',role:'owner',memberCount:1,locations:[]},
      categories:[], selectedLocationId:'home', intakeId:'', preset:{name:'手填商品'}
    },
    global:{stubs:{Teleport:true}}
  });
  try {
    await wrapper.setProps({open:true});
    const name = () => wrapper.get<HTMLInputElement>('input[placeholder="请输入或确认商品名称"]');
    expect(name().element.value).toBe('手填商品');
    const lookup = wrapper.getComponent({name:'BarcodeLookup'});
    lookup.vm.$emit('update:modelValue','00123450');
    lookup.vm.$emit('select',{name:'牛奶',brand:'原品牌',productId:'milk'});
    await flushPromises();
    expect(name().element.value).toBe('牛奶');
    const brand = wrapper.get<HTMLInputElement>('input[maxlength="50"]');
    expect(brand.element.value).toBe('原品牌');
    await brand.setValue('手动修改');
    wrapper.getComponent({name:"BarcodeLookup"}).vm.$emit('update:modelValue','00123457');
    await flushPromises();
    expect(name().element.value).toBe('');
    expect(wrapper.get<HTMLInputElement>('input[maxlength="50"]').element.value).toBe('手动修改');
    expect(wrapper.get('.modal-footer .primary-button').attributes('disabled')).toBeDefined();
  } finally { wrapper.unmount(); }
});
