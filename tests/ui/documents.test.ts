import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import DocumentImageViewer from '../../packages/ui/src/components/DocumentImageViewer.vue';
import DocumentsPage from '../../packages/ui/src/components/DocumentsPage.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>`http://localhost/api/${path}`}));
vi.mock('../../packages/ui/src/utils/document-pdf',()=>({openDocumentPdf:vi.fn().mockResolvedValue({pageCount:2,render:async()=>new Blob(['page']),destroy:vi.fn()})}));
vi.mock('../../packages/ui/src/components/DocumentCover.vue',()=>({default:{props:['file','page'],template:'<span class="document-cover-stub"/>'}}));
vi.mock('../../packages/ui/src/components/DocumentPdfPreview.vue',()=>({default:{props:['fileId','name','staged'],template:'<div class="pdf-preview-stub">PDF 分页图片</div>'}}));
vi.mock('../../packages/ui/src/composables/useToast',()=>({useToast:()=>({showToast:vi.fn()})}));
const person={id:'person',name:'孩子',sortOrder:0,version:1,documentCount:1};
const file={id:'file',name:'身份证.png',pageName:'正面',mimeType:'image/png',size:1200};
const pdf={id:'pdf',name:'户口本.pdf',pageName:'扫描件',mimeType:'application/pdf',size:4000};
const documentRow=()=>({id:'doc',profileId:'person',profileName:'孩子',ownerName:'我',name:'孩子身份证',type:'identity',expiresOn:'2035-01-01',longTerm:false,storageNote:'书房',notes:'办事使用',version:1,canEdit:true,fileCount:2,createdAt:'2026-12-24',coverFileId:file.id,coverPage:1,cover:{...file},files:[{...file},{...pdf}],shares:[]});
let record:any,wrappers:ReturnType<typeof mount>[]=[];
const page=()=>({items:[record],people:[{id:person.id,name:person.name}],total:1,page:1,pageSize:20});
beforeEach(()=>{
 record=documentRow();
 vi.mocked(request).mockImplementation(async(path,init)=>{
  if(path==='documents/profiles')return [person];
  if(String(path).startsWith('documents?'))return page();
  if(path==='documents/sharing')return [{id:'family',name:'我的家庭',members:[{userId:'mom',name:'妈妈'},{userId:'dad',name:'爸爸'}]}];
  if(path==='documents/doc/shares'){record={...record,version:record.version+1,shares:JSON.parse(String(init?.body)).shares};return record;}
  if(path==='documents/doc'&&init?.method==='PUT'){const body=JSON.parse(String(init.body));record={...record,...body,version:record.version+1,files:body.files.map((f:any)=>({...record.files.find((old:any)=>old.id===f.id),...f}))};return record;}
  if(path==='documents'&&init?.method==='POST'){record={...record,...JSON.parse(String(init.body))};return record;}
  if(path==='documents/doc'&&init?.method==='DELETE')return {deleted:true};
  if(path==='documents/doc')return {...record,files:record.files.map((f:any)=>({...f}))};
  if(String(path).startsWith('documents/uploads?')&&init?.method==='POST')return {id:'staged',name:'新页.png',pageName:'',mimeType:'image/png',size:100};
  if(String(path).startsWith('documents/uploads?')&&init?.method==='DELETE')return {deleted:true};
  throw new Error('Unexpected request '+path);
 });
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer,blob:async()=>new Blob(['private'],{type:'image/png'})}));
 Object.defineProperty(URL,'createObjectURL',{value:vi.fn(()=> 'blob:private-document'),configurable:true});
 Object.defineProperty(URL,'revokeObjectURL',{value:vi.fn(),configurable:true});
});
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers=[];vi.mocked(request).mockReset();vi.unstubAllGlobals();vi.useRealTimers();});
async function setup(){const w=mount(DocumentsPage,{props:{ownerId:'me'},global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();return w;}
const button=(w:ReturnType<typeof mount>,name:string)=>w.findAll('button').find(b=>b.text()===name)!;
it('lists metadata without preloading originals, filters shared people and opens individual details',async()=>{
 const w=await setup();expect(w.text()).toContain('孩子身份证');expect(w.findAll('img')).toHaveLength(0);expect(fetch).not.toHaveBeenCalled();
 const scopes=w.findAllComponents(FormSelect);scopes.find(s=>s.props('ariaLabel')==='证照范围')!.vm.$emit('update:modelValue','shared');await flushPromises();
 expect(String(vi.mocked(request).mock.calls.find(([p])=>String(p).includes('scope=shared'))?.[0])).toContain('scope=shared');
 await w.get('.document-card').trigger('click');await flushPromises();expect(w.text()).toContain('书房');expect(w.findAll('a[download]')).toHaveLength(2);expect(fetch).not.toHaveBeenCalled();
});
it('opens a full-screen viewer from details and leaves details open when it is closed',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();
 await w.findAll('.document-detail-thumb')[0].trigger('click');await flushPromises();
 expect(w.find('.document-preview').exists()).toBe(false);expect(w.findComponent(DocumentImageViewer).props('initialFileId')).toBe(file.id);
 expect(w.get('.document-image-viewer').attributes('role')).toBe('dialog');expect(fetch).toHaveBeenCalledWith('http://localhost/api/documents/files/file',expect.objectContaining({cache:'no-store'}));
 await w.get('[aria-label="关闭大图预览"]').trigger('click');await flushPromises();expect(w.findComponent(DocumentImageViewer).exists()).toBe(false);expect(w.find('[role="dialog"]').exists()).toBe(true);
 await w.findAll('.document-file-main')[1].trigger('click');await flushPromises();expect(w.findComponent(DocumentImageViewer).props('initialFileId')).toBe(pdf.id);
 Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();expect(w.find('[role="dialog"]').exists()).toBe(false);expect(w.find('img').exists()).toBe(false);Object.defineProperty(document,'hidden',{configurable:true,value:false});
});
it('edits file order and page names without reuploading existing originals',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 await w.get('[aria-label="下移附件 1"]').trigger('click');await w.get('[aria-label="第 1 个附件页面名称"]').setValue('整本扫描');
 await button(w,'保存证照').trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([p,i])=>p==='documents/doc'&&i?.method==='PUT')!;expect(JSON.parse(String(call[1]?.body)).files).toEqual([{id:'pdf',pageName:'整本扫描'},{id:'file',pageName:'正面'}]);
 expect(vi.mocked(request).mock.calls.filter(([p])=>String(p).startsWith('documents/uploads'))).toHaveLength(0);
});
it('keeps failed edits for retry and cancels only newly staged uploads',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 const input=w.get('[aria-label="添加证照附件"]');Object.defineProperty(input.element,'files',{value:[new File(['png'],'新页.png',{type:'image/png'})],configurable:true});await input.trigger('change');await flushPromises();expect(w.text()).toContain('新页.png');
 await button(w,'取消').trigger('click');await flushPromises();expect(vi.mocked(request).mock.calls.some(([p,i])=>p==='documents/uploads?id=staged'&&i?.method==='DELETE')).toBe(true);expect(vi.mocked(request).mock.calls.some(([p,i])=>p==='documents/uploads?id=file'&&i?.method==='DELETE')).toBe(false);
 await button(w,'编辑资料').trigger('click');await w.get('[aria-label="证照标题"]').setValue('保留的编辑');
 vi.mocked(request).mockRejectedValueOnce(new Error('记录已更新，请重新打开后重试'));await button(w,'保存证照').trigger('submit');await flushPromises();expect(w.text()).toContain('记录已更新');expect((w.get('[aria-label="证照标题"]').element as HTMLInputElement).value).toBe('保留的编辑');
});
it('shares only the selected members and lets the owner revoke all access',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'共享').trigger('click');await flushPromises();
 await w.findAll('.document-share-family input')[0].setValue(true);await button(w,'保存共享').trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([p])=>p==='documents/doc/shares')!;expect(JSON.parse(String(call[1]?.body))).toEqual({version:1,shares:[{userId:'mom',familyId:'family'}]});
 await button(w,'共享').trigger('click');await flushPromises();await button(w,'全部取消').trigger('click');await button(w,'保存共享').trigger('submit');await flushPromises();expect(JSON.parse(String(vi.mocked(request).mock.calls.filter(([p])=>p==='documents/doc/shares').at(-1)![1]?.body)).shares).toEqual([]);
});
it('keeps shared documents read only and discards stale details after an account change',async()=>{
 record.canEdit=false;const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();expect(w.text()).not.toContain('编辑资料');expect(w.text()).not.toContain('已授权');expect(w.find('[aria-label="删除证照"]').exists()).toBe(false);
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r));const pending=(w.vm as any).openDocument('old');window.dispatchEvent(new Event('family-stock-session-changing'));resolve({...documentRow(),name:'旧账号私密资料'});await pending;await flushPromises();expect(w.text()).not.toContain('旧账号私密资料');expect(w.find('[role="dialog"]').exists()).toBe(false);
});

it('offers a multi-file picker for photos and PDF without opening the camera',async()=>{
 const w=await setup();await button(w,'添加证照').trigger('click');
 const input=w.get('[aria-label="添加证照附件"]');expect(input.attributes('multiple')).toBeDefined();expect(input.attributes('capture')).toBeUndefined();expect(input.attributes('accept')).toBe('image/jpeg,image/png,application/pdf');
 const photo=new File(['pixels'],'证件正面.jpg',{type:'image/jpeg'}),scan=new File(['%PDF-1.4'],'证件扫描.pdf',{type:'application/pdf'});
 vi.mocked(request).mockResolvedValueOnce({id:'new-photo',name:photo.name,pageName:'',mimeType:photo.type,size:photo.size}).mockResolvedValueOnce({id:'new-pdf',name:scan.name,pageName:'',mimeType:scan.type,size:scan.size});
 Object.defineProperty(input.element,'files',{value:[photo,scan],configurable:true});await input.trigger('change');await flushPromises();
 const uploads=vi.mocked(request).mock.calls.filter(([path,init])=>String(path).startsWith('documents/uploads?')&&init?.method==='POST');
 expect(uploads.map(([,init])=>init?.body)).toEqual([photo,scan]);expect(uploads.map(([,init])=>init?.headers)).toEqual([{'content-type':'image/jpeg'},{'content-type':'application/pdf'}]);
 expect(w.text()).toContain(photo.name);expect(w.text()).toContain(scan.name);expect(w.find('.quick-camera').exists()).toBe(false);
});

it('uses the shared camera, uploads only after confirmation and keeps the editor when cancelled',async()=>{
 const {default:QuickCamera}=await import('../../packages/ui/src/components/QuickCamera.vue');
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');await w.get('[aria-label="证照标题"]').setValue('拍照时保留的标题');
 await button(w,'拍照上传').trigger('click');await flushPromises();expect(w.findComponent(QuickCamera).props('limit')).toBe(12);expect(w.findComponent(QuickCamera).props('accept')).toBe('image/jpeg,image/png');
 const gallery=w.get('.quick-camera input');Object.defineProperty(gallery.element,'files',{value:[{size:12*1024**2+1}],configurable:true});await gallery.trigger('change');expect(w.get('.quick-camera [role=alert]').text()).toContain('12 MB');
 const photo=new File(['pixels'],'拍照.jpg',{type:'image/jpeg'});Object.defineProperty(gallery.element,'files',{value:[photo],configurable:true});await gallery.trigger('change');
 expect(vi.mocked(request).mock.calls.filter(([path,init])=>String(path).startsWith('documents/uploads?')&&init?.method==='POST')).toHaveLength(0);
 await w.get('.quick-camera .confirm').trigger('click');await flushPromises();expect(w.find('.quick-camera').exists()).toBe(false);
 const upload=vi.mocked(request).mock.calls.find(([path,init])=>String(path).startsWith('documents/uploads?')&&init?.method==='POST')!;expect(upload[1]?.body).toBe(photo);expect(upload[1]?.headers).toEqual({'content-type':'image/jpeg'});expect(w.findAll('.document-edit-files>li')).toHaveLength(3);
 await button(w,'拍照上传').trigger('click');await flushPromises();await w.get('.quick-camera .close').trigger('click');await flushPromises();
 expect(w.find('.quick-camera').exists()).toBe(false);expect((w.get('[aria-label="证照标题"]').element as HTMLInputElement).value).toBe('拍照时保留的标题');expect(w.findAll('.document-edit-files>li')).toHaveLength(3);
 expect(vi.mocked(request).mock.calls.filter(([path,init])=>String(path).startsWith('documents/uploads?')&&init?.method==='POST')).toHaveLength(1);
});

it('uses the shared date control and keeps long-term validity exclusive with an expiry date',async()=>{
 const {default:DateField}=await import('../../packages/ui/src/components/form/DateField.vue');
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 const date=()=>w.findComponent(DateField);
 expect(date().props('modelValue')).toBe('2035-01-01');date().vm.$emit('update:modelValue','2036-06-30');await flushPromises();
 await w.get('[aria-label="长期有效"]').setValue(true);expect(date().props('disabled')).toBe(true);expect(date().props('modelValue')).toBe('');expect(date().props('placeholder')).toBe('长期有效');
 await button(w,'保存证照').trigger('submit');await flushPromises();
 let call=vi.mocked(request).mock.calls.filter(([path,init])=>path==='documents/doc'&&init?.method==='PUT').at(-1)!;expect(JSON.parse(String(call[1]?.body))).toMatchObject({longTerm:true,expiresOn:''});
 await button(w,'编辑资料').trigger('click');await w.get('[aria-label="长期有效"]').setValue(false);expect(date().props('disabled')).toBe(false);date().vm.$emit('update:modelValue','2038-02-28');await flushPromises();
 await button(w,'保存证照').trigger('submit');await flushPromises();call=vi.mocked(request).mock.calls.filter(([path,init])=>path==='documents/doc'&&init?.method==='PUT').at(-1)!;expect(JSON.parse(String(call[1]?.body))).toMatchObject({longTerm:false,expiresOn:'2038-02-28'});
});

it('collapses optional fields for new records and preserves existing values when folded during editing',async()=>{
 const w=await setup();await button(w,'添加证照').trigger('click');expect((w.get('.document-extra-fields').element as HTMLDetailsElement).open).toBe(false);
 await button(w,'取消').trigger('click');await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 const details=w.get('.document-extra-fields');expect((details.element as HTMLDetailsElement).open).toBe(true);expect((w.get('[aria-label="原件存放位置"]').element as HTMLInputElement).value).toBe('书房');
 (details.element as HTMLDetailsElement).open=false;await details.trigger('toggle');await button(w,'保存证照').trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([path,init])=>path==='documents/doc'&&init?.method==='PUT')!;expect(JSON.parse(String(call[1]?.body))).toMatchObject({storageNote:'书房',notes:'办事使用'});
});


it('previews staged PDFs before saving and closes the nested preview when backgrounded',async()=>{
 const w=await setup();await button(w,'添加证照').trigger('click');
 const input=w.get('[aria-label="添加证照附件"]'),scan=new File(['%PDF'],'整本.pdf',{type:'application/pdf'});
 vi.mocked(request).mockResolvedValueOnce({id:'new-pdf',name:scan.name,pageName:'',mimeType:scan.type,size:scan.size});
 Object.defineProperty(input.element,'files',{value:[scan],configurable:true});await input.trigger('change');await flushPromises();
 await w.get('[aria-label="预览 PDF 附件 1"]').trigger('click');await flushPromises();
 const {default:Preview}=await import('../../packages/ui/src/components/DocumentPdfPreview.vue');
 expect(w.findComponent(Preview).props()).toMatchObject({fileId:'new-pdf',staged:true});expect(w.findAll('[role="dialog"]')).toHaveLength(2);
 Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();
 expect(w.findComponent(Preview).exists()).toBe(false);expect(w.get('[aria-label="证照标题"]').exists()).toBe(true);
 Object.defineProperty(document,'hidden',{configurable:true,value:false});
});


it('saves an independent cover without changing file order and falls back when it is removed',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 await w.get('[aria-label="将附件 2 设为封面"]').trigger('click');expect(w.get('[aria-label="将附件 2 设为封面"]').attributes('aria-pressed')).toBe('true');
 await button(w,'保存证照').trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([p,i])=>p==='documents/doc'&&i?.method==='PUT')!,body=JSON.parse(String(call[1]?.body));
 expect(body).toMatchObject({coverFileId:'pdf',coverPage:1});expect(body.files.map((f:any)=>f.id)).toEqual(['file','pdf']);
 await button(w,'编辑资料').trigger('click');await w.get('[aria-label="移除附件 2"]').trigger('click');await button(w,'保存证照').trigger('submit');await flushPromises();
 const last=vi.mocked(request).mock.calls.filter(([p,i])=>p==='documents/doc'&&i?.method==='PUT').at(-1)!;expect(JSON.parse(String(last[1]?.body))).toMatchObject({coverFileId:null,coverPage:1});
});

it('allows cover updates from details only for owners and refreshes the visible card',async()=>{
 const w=await setup();await w.get('.document-card').trigger('click');await flushPromises();await w.get('[aria-label="将附件 2 设为封面"]').trigger('click');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([p,i])=>p==='documents/doc'&&i?.method==='PUT')!;expect(JSON.parse(String(call[1]?.body))).toMatchObject({coverFileId:'pdf',coverPage:1});
 expect(w.get('[aria-label="将附件 2 设为封面"]').attributes('aria-pressed')).toBe('true');
});

it('removes revoked document cards during background permission revalidation',async()=>{
 vi.useFakeTimers();const w=await setup();
 const original=vi.mocked(request).getMockImplementation()!;vi.mocked(request).mockImplementation(async(path,init)=>String(path).startsWith('documents?ids=')?{items:[],total:0,page:1,pageSize:50}:original(path,init));
 await vi.advanceTimersByTimeAsync(15000);await flushPromises();expect(w.find('.document-card').exists()).toBe(false);
});


it('filters categories and credential subtypes without retaining a stale subtype',async()=>{
 const w=await setup(),select=(name:string)=>w.findAllComponents(FormSelect).find(control=>control.props('ariaLabel')===name)!;
 expect(select('资料分类').props('options').map((option:any)=>option.label)).toEqual(['全部分类','证件','合同','票据','照片','证书','保险','房屋资料']);
 expect(select('证照类型')).toBeUndefined();
 select('资料分类').vm.$emit('update:modelValue','credential');await flushPromises();
 expect(select('证照类型').props('options').map((option:any)=>option.label)).toEqual(['全部证件','身份证','银行卡','社保卡','户口本','结婚证','护照','驾驶证','出生证明','其他证件']);
 select('证照类型').vm.$emit('update:modelValue','birth');await flushPromises();
 let params=new URLSearchParams(String(vi.mocked(request).mock.calls.filter(([path])=>String(path).startsWith('documents?')).at(-1)![0]).split('?')[1]);
 expect(params.get('category')).toBe('credential');expect(params.get('type')).toBe('birth');expect(params.get('page')).toBe('1');
 select('资料分类').vm.$emit('update:modelValue','insurance');await flushPromises();
 params=new URLSearchParams(String(vi.mocked(request).mock.calls.filter(([path])=>String(path).startsWith('documents?')).at(-1)![0]).split('?')[1]);
 expect(params.get('category')).toBe('insurance');expect(params.get('type')).toBe('');expect(select('证照类型')).toBeUndefined();
 await button(w,'添加证照').trigger('click');expect(select('选择资料分类').props('modelValue')).toBe('insurance');expect(select('选择证照类型')).toBeUndefined();
});
it('edits and saves new categories and credential types while preserving attachments',async()=>{
 record.type='social_security';const w=await setup(),select=(name:string)=>w.findAllComponents(FormSelect).find(control=>control.props('ariaLabel')===name)!;
 await w.get('.document-card').trigger('click');await flushPromises();await button(w,'编辑资料').trigger('click');
 expect(select('选择资料分类').props('modelValue')).toBe('credential');expect(select('选择证照类型').props('modelValue')).toBe('social_security');
 select('选择资料分类').vm.$emit('update:modelValue','property');await flushPromises();expect(select('选择证照类型')).toBeUndefined();
 await button(w,'保存证照').trigger('submit');await flushPromises();
 let body=JSON.parse(String(vi.mocked(request).mock.calls.filter(([path,init])=>path==='documents/doc'&&init?.method==='PUT').at(-1)![1]?.body));expect(body.type).toBe('property');expect(body.files.map((file:any)=>file.id)).toEqual(['file','pdf']);
 await button(w,'编辑资料').trigger('click');expect(select('选择资料分类').props('modelValue')).toBe('property');
 select('选择资料分类').vm.$emit('update:modelValue','credential');await flushPromises();select('选择证照类型').vm.$emit('update:modelValue','marriage');await flushPromises();
 await button(w,'保存证照').trigger('submit');await flushPromises();body=JSON.parse(String(vi.mocked(request).mock.calls.filter(([path,init])=>path==='documents/doc'&&init?.method==='PUT').at(-1)![1]?.body));expect(body.type).toBe('marriage');
 expect(w.get('.document-detail-heading').text()).toContain('结婚证');
});
