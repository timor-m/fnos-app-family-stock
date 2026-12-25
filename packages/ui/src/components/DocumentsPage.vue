<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {Plus,Users,LockKeyhole,Share2,Download,Trash2,Pencil,ArrowUp,ArrowDown,RefreshCw,FolderOpen,Camera,UploadCloud,ChevronDown,Eye,Image,Layers} from '@lucide/vue';
import {request,apiUrl} from '../utils/api';
import {useToast} from '../composables/useToast';
import ModalFrame from './form/ModalFrame.vue';
import FormField from './form/FormField.vue';
import FormSelect from './form/FormSelect.vue';
import DateField from './form/DateField.vue';
import ListPagination from './ListPagination.vue';
import QuickCamera from './QuickCamera.vue';
import DocumentPdfPreview from './DocumentPdfPreview.vue';
import DocumentCover from './DocumentCover.vue';
import DocumentImageViewer from './DocumentImageViewer.vue';
import {documentCategories,documentTypes,documentLimits,type DocumentProfile,type FamilyDocument,type DocumentDetail,type DocumentFile,type DocumentShare,type DocumentShareFamily} from '../../../shared/documents';
import type {PageResult} from '../types/api';
const props=defineProps<{ownerId:string}>();
const {showToast}=useToast();
const profiles=ref<DocumentProfile[]>([]),items=ref<FamilyDocument[]>([]),page=ref(1),total=ref(0),pending=ref(false),error=ref('');
const people=ref<{id:string;name:string}[]>([]);
const profileId=ref(''),category=ref(''),type=ref(''),scope=ref('all'),sort=ref('created');
const detail=ref<DocumentDetail|null>(null),editorOpen=ref(false),shareOpen=ref(false),profilesOpen=ref(false),busy=ref(false),formError=ref('');
const profileForm=reactive({id:'',name:'',sortOrder:0,version:0}),profileDelete=ref(''),profileError=ref('');
const deleting=ref(false),cameraOpen=ref(false),extraOpen=ref(false);
const draft=reactive({id:'',profileId:'',name:'',type:'identity',expiresOn:'',longTerm:false,storageNote:'',notes:'',coverFileId:null as string|null,coverPage:1,version:0});
const files=ref<(DocumentFile&{staged?:boolean})[]>([]);
const editorPdf=ref<(DocumentFile&{staged?:boolean})|null>(null),pdfPageCounts=ref<Record<string,number>>({});
const shareFamilies=ref<DocumentShareFamily[]>([]),shares=ref<DocumentShare[]>([]);
const previewFile=ref('');
let checkingCards=false;
let generation=0,listSequence=0,detailSequence=0,poll:ReturnType<typeof setInterval>|undefined;
const credentialTypes=documentTypes.filter(type=>type.category==='credential');
const draftCategory=computed({get:()=>documentTypes.find(type=>type.value===draft.type)?.category||'credential',set:(category:string)=>{draft.type=documentTypes.find(type=>type.category===category)?.value||'identity';}});
const typeName=(value:string)=>documentTypes.find(t=>t.value===value)?.label||'其他';
const size=(n:number)=>n<1024**2?`${Math.ceil(n/1024)} KB`:`${(n/1024**2).toFixed(1)} MB`;
const ownedOptions=computed(()=>[{value:'',label:'全部人员'},...people.value.map(p=>({value:p.id,label:p.name}))]);
const fileBytes=computed(()=>files.value.reduce((n,f)=>n+f.size,0));
const editorCoverId=computed(()=>draft.coverFileId||files.value.find(f=>f.mimeType!=='application/pdf')?.id||files.value[0]?.id||null);
function expiry(item:FamilyDocument){if(item.longTerm)return '长期有效';if(!item.expiresOn)return '未设置到期日';return item.expiresOn<new Date().toLocaleDateString('sv-SE')?`已到期 · ${item.expiresOn}`:`到期 ${item.expiresOn}`;}
function clearPreview(){previewFile.value='';}
async function load(target=1,append=false){
 const seq=++listSequence,epoch=generation;pending.value=true;error.value='';
 try{
  const params=new URLSearchParams({page:String(target),profileId:profileId.value,category:category.value,type:type.value,scope:scope.value,sort:sort.value});
  const [data,ownedPeople]=await Promise.all([request<PageResult<FamilyDocument>&{people?:{id:string;name:string}[]}>(`documents?${params}`),request<DocumentProfile[]>('documents/profiles')]);
  if(epoch!==generation||seq!==listSequence)return;
  profiles.value=ownedPeople;people.value=data.people||ownedPeople;items.value=append?[...items.value,...data.items.filter(row=>!items.value.some(old=>old.id===row.id))]:data.items;total.value=data.total;page.value=data.page;
 }catch(e){if(epoch===generation&&seq===listSequence)error.value=e instanceof Error?e.message:'读取证照失败';}
 finally{if(epoch===generation&&seq===listSequence)pending.value=false;}
}
async function openDocument(id:string){
 const seq=++detailSequence,epoch=generation;clearPreview();formError.value='';
 try{const data=await request<DocumentDetail>(`documents/${encodeURIComponent(id)}`);if(epoch===generation&&seq===detailSequence){detail.value=data;deleting.value=false;}}
 catch(e){if(epoch===generation&&seq===detailSequence){detail.value=null;error.value=e instanceof Error?e.message:'读取证照失败';}}
}
function closeDetail(){detailSequence++;detail.value=null;deleting.value=false;clearPreview();}
function create(){
 formError.value='';closeDetail();
 if(!profiles.value.length){openProfiles();profileError.value='先建立一个人员档案，再添加证照。';return;}
 Object.assign(draft,{id:'',profileId:profiles.value.some(p=>p.id===profileId.value)?profileId.value:profiles.value[0].id,name:'',type:type.value||documentTypes.find(type=>type.category===category.value)?.value||'identity',expiresOn:'',longTerm:false,storageNote:'',notes:'',coverFileId:null as string|null,coverPage:1,version:0});files.value=[];extraOpen.value=false;editorOpen.value=true;
}
function edit(){
 if(!detail.value?.canEdit)return;const data=detail.value;
 Object.assign(draft,{id:data.id,profileId:data.profileId,name:data.name,type:data.type,expiresOn:data.expiresOn||'',longTerm:data.longTerm,storageNote:data.storageNote,notes:data.notes,coverFileId:data.coverFileId,coverPage:data.coverPage,version:data.version});
 files.value=data.files.map(f=>({...f}));extraOpen.value=Boolean(data.storageNote||data.notes);clearPreview();formError.value='';editorOpen.value=true;
}
function toggleLongTerm(event:Event){
 draft.longTerm=(event.target as HTMLInputElement).checked;
 if(draft.longTerm)draft.expiresOn='';
}
function onExtraToggle(event:Event){extraOpen.value=(event.currentTarget as HTMLDetailsElement).open;}
function discardStaged(){const ids=files.value.filter(f=>f.staged).map(f=>f.id);files.value=[];for(const id of ids)void request(`documents/uploads?id=${encodeURIComponent(id)}`,{method:'DELETE'}).catch(()=>{});}
function closeEditor(){if(busy.value)return;editorPdf.value=null;cameraOpen.value=false;extraOpen.value=false;discardStaged();editorOpen.value=false;formError.value='';}
async function addFiles(incoming:File[]){
 if(busy.value)return;formError.value='';
 if(files.value.length+incoming.length>documentLimits.files){formError.value='每份证照最多 20 个附件';return;}
 if(fileBytes.value+incoming.reduce((sum,f)=>sum+f.size,0)>documentLimits.totalBytes){formError.value='附件合计最大 100 MB';return;}
 busy.value=true;const epoch=generation;
 try{for(const file of incoming){
  const mime=file.type||(/\.pdf$/i.test(file.name)?'application/pdf':/\.png$/i.test(file.name)?'image/png':/\.jpe?g$/i.test(file.name)?'image/jpeg':'');
  if(!['image/jpeg','image/png','application/pdf'].includes(mime))throw new Error('请选择 JPG、PNG 或 PDF 文件');
  if(file.size>(mime==='application/pdf'?documentLimits.pdfBytes:documentLimits.imageBytes))throw new Error(mime==='application/pdf'?'PDF 最大 20 MB':'图片最大 12 MB');
  const result=await request<DocumentFile>(`documents/uploads?name=${encodeURIComponent(file.name)}`,{method:'POST',headers:{'content-type':mime},body:file});
  if(epoch!==generation)return;files.value.push({...result,staged:true});
 }}catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'附件上传失败，可重试';}finally{if(epoch===generation)busy.value=false;}
}
function openCamera(){
 if(!editorOpen.value||busy.value||files.value.length>=documentLimits.files)return;
 formError.value='';cameraOpen.value=true;
}
function cameraConfirmed(file:File){
 if(!cameraOpen.value||!editorOpen.value||busy.value)return;
 cameraOpen.value=false;void addFiles([file]);
}
function picked(event:Event){const input=event.target as HTMLInputElement;const selected=Array.from(input.files||[]);input.value='';void addFiles(selected);}
function moveFile(index:number,offset:number){const next=index+offset;if(next<0||next>=files.value.length)return;[files.value[index],files.value[next]]=[files.value[next],files.value[index]];}
function removeFile(index:number){const [file]=files.value.splice(index,1);if(file?.id===draft.coverFileId){draft.coverFileId=null;draft.coverPage=1;}if(file?.staged)void request(`documents/uploads?id=${encodeURIComponent(file.id)}`,{method:'DELETE'}).catch(()=>{});}
function setEditorCover(fileId:string,page=1){draft.coverFileId=fileId;draft.coverPage=page;}
async function setDetailCover(fileId:string,page=1){
 if(!detail.value?.canEdit||busy.value)return;
 const epoch=generation,id=detail.value.id;busy.value=true;formError.value='';
 try{
  const result=await request<DocumentDetail>(`documents/${id}`,{method:'PUT',body:JSON.stringify({...detail.value,coverFileId:fileId,coverPage:page})});
  if(epoch!==generation)return;detail.value=result;items.value=items.value.map(item=>item.id===id?{...item,...result}:item);showToast('封面已更新');
 }catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'封面保存失败';}finally{if(epoch===generation)busy.value=false;}
}
async function save(){
 if(busy.value)return;busy.value=true;formError.value='';const epoch=generation;
 try{
  const result=await request<DocumentDetail>(draft.id?`documents/${draft.id}`:'documents',{method:draft.id?'PUT':'POST',body:JSON.stringify({...draft,expiresOn:draft.longTerm?'':draft.expiresOn,files:files.value.map(f=>({id:f.id,pageName:f.pageName}))})});
  if(epoch!==generation)return;files.value=[];editorOpen.value=false;detail.value=result;showToast('证照已保存');await load();
 }catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'保存失败';}finally{if(epoch===generation)busy.value=false;}
}
function showPreview(file:DocumentFile){previewFile.value=file.id;}
async function openSharing(){
 if(!detail.value?.canEdit)return;clearPreview();formError.value='';busy.value=true;const epoch=generation;
 try{const data=await request<DocumentShareFamily[]>('documents/sharing');if(epoch!==generation)return;shareFamilies.value=data;shares.value=detail.value.shares.map(s=>({...s}));shareOpen.value=true;}
 catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'读取家庭成员失败';}finally{if(epoch===generation)busy.value=false;}
}
function toggleShare(userId:string,name:string,familyId:string){const index=shares.value.findIndex(s=>s.userId===userId);if(index>=0)shares.value.splice(index,1);else shares.value.push({userId,name,familyId});}
async function saveSharing(){
 if(!detail.value||busy.value)return;busy.value=true;formError.value='';const epoch=generation,id=detail.value.id;
 try{const data=await request<DocumentDetail>(`documents/${id}/shares`,{method:'PUT',body:JSON.stringify({version:detail.value.version,shares:shares.value.map(({userId,familyId})=>({userId,familyId}))})});if(epoch===generation){detail.value=data;shareOpen.value=false;showToast('共享设置已保存');}}
 catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'保存共享失败';}finally{if(epoch===generation)busy.value=false;}
}
async function removeDocument(){
 if(!detail.value||busy.value)return;busy.value=true;formError.value='';const epoch=generation;
 try{await request(`documents/${detail.value.id}`,{method:'DELETE',body:JSON.stringify({version:detail.value.version})});if(epoch!==generation)return;closeDetail();showToast('已移入回收站，共享已撤销');await load();}
 catch(e){if(epoch===generation)formError.value=e instanceof Error?e.message:'删除失败';}finally{if(epoch===generation)busy.value=false;}
}
function openProfiles(){profilesOpen.value=true;profileError.value='';profileDelete.value='';Object.assign(profileForm,{id:'',name:'',version:0,sortOrder:profiles.value.length});}
function editProfile(person:DocumentProfile){Object.assign(profileForm,{id:person.id,name:person.name,version:person.version,sortOrder:person.sortOrder});profileError.value='';profileDelete.value='';}
async function saveProfile(){
 if(busy.value)return;busy.value=true;profileError.value='';const epoch=generation;
 try{await request(profileForm.id?`documents/profiles?id=${profileForm.id}`:'documents/profiles',{method:profileForm.id?'PUT':'POST',body:JSON.stringify(profileForm)});if(epoch!==generation)return;await load();Object.assign(profileForm,{id:'',name:'',version:0,sortOrder:profiles.value.length});}
 catch(e){if(epoch===generation)profileError.value=e instanceof Error?e.message:'保存人员失败';}finally{if(epoch===generation)busy.value=false;}
}
async function removeProfile(person:DocumentProfile){
 if(busy.value)return;busy.value=true;profileError.value='';const epoch=generation;
 try{await request(`documents/profiles?id=${person.id}`,{method:'DELETE',body:JSON.stringify({version:person.version})});if(epoch!==generation)return;if(profileId.value===person.id)profileId.value='';profileDelete.value='';if(profileForm.id===person.id)Object.assign(profileForm,{id:'',name:'',version:0,sortOrder:0});await load();}
 catch(e){if(epoch===generation)profileError.value=e instanceof Error?e.message:'删除人员失败';}finally{if(epoch===generation)busy.value=false;}
}
async function revalidateCards(){
 if(checkingCards||pending.value||busy.value||editorOpen.value||shareOpen.value||document.hidden||!items.value.length)return;
 checkingCards=true;const epoch=generation,seq=listSequence,ids=items.value.map(item=>item.id),fresh=new Map<string,FamilyDocument>();
 try{
  for(let start=0;start<ids.length;start+=50){
   const data=await request<PageResult<FamilyDocument>>(`documents?${new URLSearchParams({ids:ids.slice(start,start+50).join(','),pageSize:'50'})}`);
   if(epoch!==generation||seq!==listSequence)return;
   for(const item of data.items)fresh.set(item.id,item);
  }
  const oldLength=items.value.length;
  items.value=items.value.filter(item=>fresh.has(item.id)).map(item=>fresh.get(item.id)!.version>=item.version?fresh.get(item.id)!:item);
  total.value=Math.max(0,total.value-oldLength+items.value.length);
 }catch{if(epoch===generation&&seq===listSequence){items.value=[];error.value='无法确认封面访问权限，请刷新重试';}}
 finally{checkingCards=false;}
}
async function revalidate(){
 if(!detail.value||editorOpen.value||shareOpen.value||busy.value||document.hidden)return;
 const id=detail.value.id,seq=detailSequence,epoch=generation;
 try{const current=await request<DocumentDetail>(`documents/${id}`);if(epoch===generation&&seq===detailSequence&&detail.value?.id===id){if(current.version<detail.value.version)return;if(current.version!==detail.value.version)clearPreview();detail.value=current;}}
 catch{if(epoch===generation&&seq===detailSequence){closeDetail();error.value='证照已更新或访问权限已变化，请重新查找';void load();}}
}
function visibility(){editorPdf.value=null;clearPreview();if(document.hidden){if(!editorOpen.value&&!shareOpen.value)closeDetail();}else{void load();void revalidate();}}
function sessionChanged(){editorPdf.value=null;pdfPageCounts.value={};generation++;listSequence++;detailSequence++;clearPreview();items.value=[];profiles.value=[];people.value=[];detail.value=null;files.value=[];editorOpen.value=false;cameraOpen.value=false;extraOpen.value=false;shareOpen.value=false;profilesOpen.value=false;busy.value=false;formError.value='';total.value=0;page.value=1;Object.assign(draft,{id:'',profileId:'',name:'',type:'identity',expiresOn:'',longTerm:false,notes:'',storageNote:'',coverFileId:null as string|null,coverPage:1,version:0});}
watch(category,()=>{type.value='';},{flush:'sync'});
watch([profileId,category,type,scope,sort],()=>{items.value=[];void load();});
watch(()=>props.ownerId,(current,previous)=>{if(current!==previous){sessionChanged();void load();}});
onMounted(()=>{void load();document.addEventListener('visibilitychange',visibility);window.addEventListener('family-stock-session-changing',sessionChanged);poll=setInterval(()=>{void revalidate();void revalidateCards();},15000);});
onBeforeUnmount(()=>{discardStaged();sessionChanged();clearInterval(poll);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('family-stock-session-changing',sessionChanged);});
defineExpose({refresh:load,openDocument});
</script>

<template>
 <section class="documents-page" aria-label="家庭证照">
  <div class="documents-toolbar">
   <FormSelect v-model="scope" class="document-scope-filter" aria-label="证照范围" :options="[{value:'all',label:'全部可访问'},{value:'owned',label:'我管理的'},{value:'shared',label:'共享给我的'}]"/>
   <FormSelect v-model="profileId" class="document-person-filter" aria-label="证照所属人员" :options="ownedOptions"/>
   <FormSelect v-model="category" class="document-category-filter" aria-label="资料分类" :options="[{value:'',label:'全部分类'},...documentCategories]"/>
   <FormSelect v-if="category==='credential'" v-model="type" class="document-type-filter" aria-label="证照类型" :options="[{value:'',label:'全部证件'},...credentialTypes]"/>
   <FormSelect v-model="sort" class="document-sort-filter" aria-label="证照排序" :display-label="sort==='created'?'最新':sort==='name'?'名称':'到期日'" :options="[{value:'created',label:'最近添加'},{value:'name',label:'按名称'},{value:'expiry',label:'按到期日期'}]"/>
   <button class="document-icon" type="button" aria-label="刷新证照" :disabled="pending" @click="load()"><RefreshCw :size="17"/></button>
   <div class="document-actions">
    <button class="secondary-action" type="button" aria-label="人员管理" title="人员管理" @click="openProfiles"><Users :size="18"/><span class="document-action-label">人员管理</span></button>
    <button class="primary-button" type="button" aria-label="添加证照" title="添加证照" @click="create"><Plus :size="18"/><span class="document-action-label">添加证照</span></button>
   </div>
  </div>
  <p v-if="error" class="form-error" role="alert">{{error}} <button class="secondary-action" type="button" @click="load()">重试</button></p>
  <p v-if="pending&&!items.length" class="documents-empty" role="status">正在读取证照…</p>
  <div v-else-if="!items.length&&!error" class="documents-empty"><FolderOpen :size="34"/><h3>{{profiles.length?'这里还没有证照':'为重要证件留一个位置'}}</h3><p>{{scope==='shared'?'家人主动共享的证照会出现在这里。':'按人员整理证件、合同、保单等资料，支持照片与 PDF 原件。'}}</p><button v-if="scope!=='shared'" class="primary-button" type="button" @click="profiles.length?create():openProfiles()">{{profiles.length?'添加第一份证照':'建立人员档案'}}</button></div>
  <div v-else class="document-grid">
   <button v-for="item in items" :key="item.id" class="document-card" type="button" :aria-label="`查看证照 ${item.name}`" @click="openDocument(item.id)">
    <DocumentCover :file="item.cover||null" :page="item.coverPage" fit="contain"/>
    <span class="document-card-shade"></span>
    <span class="document-card-top"><span class="document-type-badge">{{typeName(item.type)}}</span><span class="document-access" :title="item.canEdit?'我管理的':'家人共享'"><LockKeyhole v-if="item.canEdit" :size="12"/><Share2 v-else :size="12"/><span>{{item.canEdit?'我管理':'共享'}}</span></span></span>
    <span class="document-card-info"><strong>{{item.name}}</strong><span class="document-person">{{item.profileName}}</span><span class="document-card-bottom"><span v-if="item.longTerm||item.expiresOn" class="document-expiry" :class="{'is-expired':item.expiresOn&&!item.longTerm&&item.expiresOn<new Date().toLocaleDateString('sv-SE')}">{{expiry(item)}}</span><span class="document-attachment-count"><Layers :size="12"/>{{item.fileCount}}</span></span></span>
   </button>
  </div>
  <ListPagination :page="page" :total="total" :pending="pending" :error="error" label="证照分页" @update:page="n=>load(n,n===page+1)"/>
  <ModalFrame :open="!!detail&&!editorOpen&&!shareOpen" :title="detail?.name||'证照详情'" :busy="busy" panel-class="document-modal" @close="closeDetail">
   <div v-if="detail" class="document-modal-body"><p v-if="formError" class="form-error" role="alert">{{formError}}</p><div class="document-detail-heading"><span>{{detail.profileName}} · {{typeName(detail.type)}}</span><span class="document-access">{{detail.canEdit?'仅你和已授权家人可访问':`由 ${detail.ownerName} 共享`}}</span></div><dl class="document-facts"><div><dt>有效期</dt><dd>{{expiry(detail)}}</dd></div><div v-if="detail.storageNote"><dt>纸质原件</dt><dd>{{detail.storageNote}}</dd></div><div v-if="detail.notes"><dt>备注</dt><dd class="document-notes">{{detail.notes}}</dd></div><div v-if="detail.canEdit"><dt>已授权</dt><dd>{{detail.shares.length?detail.shares.map(s=>s.name).join('、'):'仅自己可见'}}</dd></div></dl>
    <h3 class="document-section-title">附件原件 <small>{{detail.files.length}} 份</small></h3><ol class="document-file-list">
     <li v-for="(file,index) in detail.files" :key="file.id">
      <button type="button" class="document-file-main" :aria-label="`预览 ${file.pageName||file.name}`" :aria-pressed="previewFile===file.id" @click="showPreview(file)">
       <span class="document-detail-thumb"><DocumentCover :file="file" fit="contain"/><span class="document-attachment-index">{{index+1}}</span><span v-if="detail.coverFileId===file.id" class="document-attachment-cover">封面</span><span v-if="file.mimeType==='application/pdf'" class="document-attachment-type">PDF{{pdfPageCounts[file.id]?' · '+pdfPageCounts[file.id]+' 页':''}}</span></span>
       <span class="document-attachment-name"><strong :title="file.pageName||file.name">{{file.pageName||file.name}}</strong></span>
      </button>
      <div class="document-attachment-footer"><small>{{size(file.size)}}</small><div class="document-attachment-actions">
       <button v-if="detail.canEdit" class="document-icon document-cover-toggle" :class="{selected:detail.coverFileId===file.id}" type="button" :aria-label="`将附件 ${index+1} 设为封面`" :title="detail.coverFileId===file.id?`当前封面${file.mimeType==='application/pdf'?' · 第 '+detail.coverPage+' 页':''}`:'设为封面'" :aria-pressed="detail.coverFileId===file.id" :disabled="busy||detail.coverFileId===file.id" @click="setDetailCover(file.id)"><Image :size="15"/></button>
       <a class="document-icon" :href="apiUrl(`documents/files/${file.id}?download=1`)" :download="file.name" :aria-label="`下载 ${file.pageName||file.name}`"><Download :size="16"/></a>
      </div></div>
     </li>
    </ol>

    <div v-if="detail.canEdit&&deleting" class="document-confirm" role="alert"><p>移入回收站后，家人的访问权限立即撤销。恢复后需要重新授权。</p><button type="button" class="cancel-button" :disabled="busy" @click="deleting=false">取消</button><button type="button" class="danger-button" :disabled="busy" @click="removeDocument">确认移入回收站</button></div>
   </div><footer v-if="detail" class="modal-footer"><template v-if="detail.canEdit"><button class="document-icon" type="button" aria-label="删除证照" :disabled="busy" @click="deleting=true"><Trash2 :size="17"/></button><button class="secondary-action" type="button" :disabled="busy" @click="openSharing"><Share2 :size="15"/>共享</button><button class="primary-button" type="button" :disabled="busy" @click="edit"><Pencil :size="15"/>编辑资料</button></template><button v-else class="cancel-button" type="button" @click="closeDetail">关闭</button></footer>
  </ModalFrame>
  <DocumentImageViewer v-if="detail&&previewFile&&!editorOpen&&!shareOpen" :files="detail.files" :initial-file-id="previewFile" :page-counts="pdfPageCounts" :can-edit="detail.canEdit" :busy="busy" :cover-file-id="detail.coverFileId" :cover-page="detail.coverPage" @close="clearPreview" @select="previewFile=$event" @page-count="(id,count)=>pdfPageCounts[id]=count" @set-cover="setDetailCover"/>
  <ModalFrame :open="editorOpen" :title="draft.id?'编辑证照':'添加证照'" :busy="busy" panel-class="document-modal document-editor-modal" @close="closeEditor"><form class="document-form" autocomplete="off" @submit.prevent="save"><div class="document-modal-body"><p v-if="formError" class="form-error" role="alert">{{formError}}</p><div class="document-form-grid">
    <FormField class="span-2" label="证照标题" required><input v-model.trim="draft.name" aria-label="证照标题" maxlength="80" placeholder="如：孩子身份证" autocomplete="off" required :disabled="busy"/></FormField>
    <FormField label="所属人员" required><FormSelect v-model="draft.profileId" aria-label="选择证件所属人员" :options="profiles.map(p=>({value:p.id,label:p.name}))" :disabled="busy"/></FormField>
    <FormField label="资料分类" required><FormSelect v-model="draftCategory" aria-label="选择资料分类" :options="[...documentCategories]" :disabled="busy"/></FormField>
    <FormField v-if="draftCategory==='credential'" class="span-2" label="证件类型" required><FormSelect v-model="draft.type" aria-label="选择证照类型" :options="credentialTypes" :disabled="busy"/></FormField>
    <div class="field span-2 document-validity">
     <div class="document-field-heading"><span>有效期（选填）</span><label class="document-long-term"><input type="checkbox" aria-label="长期有效" :checked="draft.longTerm" :disabled="busy" @change="toggleLongTerm"/><span>长期有效</span></label></div>
     <DateField v-model="draft.expiresOn" aria-label="证照到期日期" :placeholder="draft.longTerm?'长期有效':'选择到期日期'" :disabled="busy||draft.longTerm"/>
    </div>
   </div>
   <details class="extra-fields document-extra-fields" :open="extraOpen" @toggle="onExtraToggle">
    <summary><span>补充信息</span><ChevronDown :size="15" aria-hidden="true"/></summary>
    <div class="document-form-grid">
    <FormField class="span-2" label="原件存放位置（选填）"><input v-model.trim="draft.storageNote" aria-label="原件存放位置" maxlength="200" placeholder="如：书房文件柜第二层" autocomplete="off" :disabled="busy"/></FormField>
    <FormField class="span-2" label="备注（选填）"><textarea v-model.trim="draft.notes" aria-label="证照备注" placeholder="填写补充信息" maxlength="1000" rows="2" :disabled="busy"/></FormField>
    </div>
   </details>
   <h3 class="document-section-title">证照附件 <small>{{files.length}} / 20 · {{size(fileBytes)}}</small></h3><ol class="document-edit-files"><li v-for="(file,index) in files" :key="file.id"><button class="document-edit-cover" :class="{selected:editorCoverId===file.id}" type="button" :aria-label="`将附件 ${index+1} 设为封面`" :title="editorCoverId===file.id?'当前封面':'设为封面'" :aria-pressed="editorCoverId===file.id" :disabled="busy||editorCoverId===file.id" @click="setEditorCover(file.id)"><DocumentCover :file="file" :staged="file.staged" :page="editorCoverId===file.id?draft.coverPage:1"/><span>{{editorCoverId===file.id?'封面':index+1}}</span></button><div><strong><button v-if="file.mimeType==='application/pdf'" class="document-pdf-open" type="button" :aria-label="`预览 PDF 附件 ${index+1}`" :disabled="busy" @click="editorPdf=file"><Eye :size="14"/>{{file.name}}</button><template v-else>{{file.name}}</template></strong><input v-model.trim="file.pageName" :aria-label="`第 ${index+1} 个附件页面名称`" maxlength="40" placeholder="页面名称，例如：正面" :disabled="busy"/></div><div class="document-file-tools"><button class="document-icon" type="button" :aria-label="`上移附件 ${index+1}`" :disabled="busy||index===0" @click="moveFile(index,-1)"><ArrowUp :size="15"/></button><button class="document-icon" type="button" :aria-label="`下移附件 ${index+1}`" :disabled="busy||index===files.length-1" @click="moveFile(index,1)"><ArrowDown :size="15"/></button><button class="document-icon" type="button" :aria-label="`移除附件 ${index+1}`" :disabled="busy" @click="removeFile(index)"><Trash2 :size="15"/></button></div></li></ol><div class="document-upload-actions">
    <label class="document-upload" :class="{disabled:busy||files.length>=documentLimits.files}"><UploadCloud :size="18"/>照片／文件<input type="file" accept="image/jpeg,image/png,application/pdf" multiple :disabled="busy||files.length>=documentLimits.files" aria-label="添加证照附件" @change="picked"/></label>
    <button class="document-upload" type="button" :disabled="busy||files.length>=documentLimits.files" @click="openCamera"><Camera :size="18"/>拍照上传</button>
   </div></div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="closeEditor">取消</button><button class="primary-button" type="submit" :disabled="busy||!draft.name||!draft.profileId||!files.length">{{busy?'正在保存…':'保存证照'}}</button></footer></form></ModalFrame>
  <ModalFrame :open="!!editorPdf" :title="editorPdf?.name||'PDF 分页预览'" nested panel-class="document-modal" @close="editorPdf=null"><div v-if="editorPdf" class="document-modal-body"><DocumentPdfPreview :key="editorPdf.id" :file-id="editorPdf.id" :name="editorPdf.name" :staged="editorPdf.staged" cover-selectable :cover-page="editorCoverId===editorPdf.id?draft.coverPage:0" @set-cover="setEditorCover(editorPdf.id,$event)" @page-count="pdfPageCounts[editorPdf.id]=$event"/></div></ModalFrame>
  <ModalFrame :open="shareOpen" title="共享证照" :busy="busy" compact @close="shareOpen=false"><form class="document-form" @submit.prevent="saveSharing"><div class="document-modal-body"><p v-if="formError" class="form-error" role="alert">{{formError}}</p><p v-if="!shareFamilies.some(f=>f.members.length)" class="document-share-empty">暂无可选家人</p><fieldset v-for="family in shareFamilies.filter(f=>f.members.length)" :key="family.id" class="document-share-family"><legend>{{family.name}}</legend><label v-for="member in family.members" :key="member.userId" class="document-check"><input type="checkbox" :checked="shares.some(s=>s.userId===member.userId)" :disabled="busy" @change="toggleShare(member.userId,member.name,family.id)"/>{{member.name}}</label></fieldset><div v-if="shares.length" class="document-share-actions"><button class="document-text-button" type="button" :disabled="busy" @click="shares=[]">全部取消</button></div></div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="shareOpen=false">取消</button><button class="primary-button" type="submit" :disabled="busy">保存共享</button></footer></form></ModalFrame>
  <ModalFrame :open="profilesOpen" title="人员管理" :busy="busy" compact @close="profilesOpen=false"><div class="document-modal-body"><p v-if="profileError" class="form-error" role="alert">{{profileError}}</p><ul class="document-people"><li v-for="person in profiles" :key="person.id"><div><strong>{{person.name}}</strong><small>{{person.documentCount}} 份资料（含回收站）</small></div><template v-if="profileDelete===person.id"><button class="document-text-button" type="button" :disabled="busy" @click="profileDelete=''">取消</button><button class="danger-button" type="button" :disabled="busy" @click="removeProfile(person)">确认删除</button></template><template v-else><button class="document-icon" type="button" :aria-label="`编辑人员 ${person.name}`" :disabled="busy" @click="editProfile(person)"><Pencil :size="16"/></button><button class="document-icon" type="button" :aria-label="`删除人员 ${person.name}`" :disabled="busy" @click="profileDelete=person.id"><Trash2 :size="16"/></button></template></li></ul><form class="document-person-form" @submit.prevent="saveProfile"><h3 class="document-section-title">{{profileForm.id?'编辑人员':'添加人员'}}</h3><FormField label="人员名称"><input v-model.trim="profileForm.name" aria-label="人员名称" maxlength="40" required placeholder="例如：妈妈、孩子、家庭共同资料" :disabled="busy"/></FormField><FormField label="排序"><input v-model.number="profileForm.sortOrder" aria-label="人员排序" type="number" min="0" max="10000" step="1" required :disabled="busy"/></FormField><div class="document-actions"><button v-if="profileForm.id" class="cancel-button" type="button" :disabled="busy" @click="Object.assign(profileForm,{id:'',name:'',sortOrder:profiles.length,version:0})">改为新增</button><button class="primary-button" type="submit" :disabled="busy||!profileForm.name">{{profileForm.id?'保存人员':'添加人员'}}</button></div></form></div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="profilesOpen=false">完成</button></footer></ModalFrame>
  <Teleport to="body"><QuickCamera v-if="cameraOpen&&editorOpen" :limit="documentLimits.imageBytes/1024**2" accept="image/jpeg,image/png" @close="cameraOpen=false" @confirm="cameraConfirmed"/></Teleport>
 </section>
</template>

<style scoped>
.document-card-shade{transition:opacity .22s ease}.document-card-info,.document-card .document-person,.document-card-bottom{transition:color .22s ease}.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-shade{opacity:0}.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-info{color:var(--text)}.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-info>strong{text-shadow:none}.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-info .document-person,.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-info .document-card-bottom{color:var(--muted)}.document-card > :deep(.document-cover:not(.has-image)) ~ .document-card-info .document-expiry.is-expired{color:var(--red)}
@media(prefers-reduced-motion:reduce){.document-card-shade,.document-card-info,.document-card .document-person,.document-card-bottom{transition:none}}

.document-file-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.document-detail-thumb{position:relative;isolation:isolate;display:block;width:100%;aspect-ratio:4/3;overflow:hidden;background:var(--surface-soft);border-bottom:1px solid var(--line)}.document-detail-thumb :deep(.document-cover>svg){width:34px;height:34px;margin:0}.document-attachment-index,.document-attachment-cover,.document-attachment-type{position:absolute;z-index:1;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;padding:3px 5px;font-size:10px;line-height:1.2;color:#fff;background:#10251b99}.document-attachment-index{top:7px;left:7px;min-width:20px}.document-attachment-cover{top:7px;right:7px;background:var(--green)}.document-attachment-type{bottom:7px;left:7px}.document-attachment-name{display:block;padding:9px 10px 0;min-width:0}.document-attachment-footer{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:3px 6px 6px 10px;margin-top:auto}.document-attachment-footer>small{min-width:0;color:var(--muted);font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.document-attachment-actions{display:flex;align-items:center;flex-shrink:0;gap:2px}.document-attachment-actions .document-icon{width:30px;min-width:30px;height:32px;border-radius:6px}
@media(max-width:760px){.document-file-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.document-detail-thumb{aspect-ratio:1}.document-attachment-name{padding:8px 8px 0}.document-attachment-footer{padding-left:8px}}

.document-edit-cover{position:relative;isolation:isolate;width:44px;min-width:44px;height:52px;border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--surface-soft);padding:0;cursor:pointer}.document-edit-cover.selected{border:2px solid var(--green)}.document-edit-cover>span:last-child{position:absolute;inset:auto 0 0;background:#06120b9c;color:#fff;font-size:9px;line-height:16px;text-align:center}.document-edit-cover.selected>span:last-child{background:var(--green)}.document-edit-cover:disabled{cursor:default}.document-edit-cover :deep(.document-cover>svg){width:22px;height:22px;margin:0 0 12px}

.document-pdf-open{display:inline-flex;align-items:center;gap:5px;border:0;background:none;padding:0;color:var(--green);text-align:left;font:inherit;overflow-wrap:anywhere;cursor:pointer}.document-pdf-open svg{flex-shrink:0}
.documents-page{min-width:0}.documents-toolbar .document-actions{flex-shrink:0;margin-left:auto;gap:4px}.documents-toolbar .document-actions>button{box-sizing:border-box;width:110px;height:38px;min-height:38px;justify-content:center;padding:0 12px;font-size:13px;border:0;background:transparent;box-shadow:none;color:var(--muted)}.documents-toolbar .document-actions>.primary-button,.documents-toolbar .document-actions>button:hover{color:var(--green)}.documents-toolbar .document-actions>button>svg{flex-shrink:0}.documents-toolbar .document-actions>.primary-button>svg{box-sizing:content-box;padding:5px;border:1px solid var(--green);border-radius:50%;background:var(--green-soft);color:var(--green)}.document-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px}.document-actions button{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.documents-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px}.documents-toolbar>.form-select{min-width:130px;flex:1;max-width:210px}.document-icon{border:0;background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;width:38px;min-width:38px;height:40px;border-radius:7px;cursor:pointer;text-decoration:none;padding:0}.document-icon:hover{color:var(--green);background:var(--green-soft)}.document-icon:disabled{opacity:.35;cursor:default}.document-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}.document-card{position:relative;isolation:isolate;display:block;min-width:0;aspect-ratio:8/5;padding:0;border:0;border-radius:14px;overflow:hidden;background:var(--surface-soft);color:#fff;text-align:left;cursor:pointer;box-shadow:0 3px 14px #1834260c;transition:box-shadow .2s,transform .2s}.document-card:hover{box-shadow:0 8px 22px #18342622;transform:translateY(-2px)}.document-card-shade{position:absolute;inset:0;background:linear-gradient(180deg,#06140e35 0%,transparent 30%,#07140b45 52%,#06120bb8 78%,#041109e6 100%);pointer-events:none}.document-card-top{position:absolute;inset:12px 12px auto;display:flex;align-items:center;justify-content:space-between;gap:6px}.document-type-badge,.document-card .document-access{display:inline-flex;align-items:center;gap:5px;padding:5px 8px;border:1px solid #ffffff24;border-radius:6px;background:#10251b66;backdrop-filter:blur(10px);color:#fff;font-size:10px;line-height:1.2}.document-access{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--muted);line-height:1.6}.document-card-info{position:absolute;inset:auto 16px 15px;display:grid;gap:5px}.document-card-info>strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;font-size:17px;font-weight:600;line-height:1.4;letter-spacing:.015em;text-shadow:0 1px 4px #0003}.document-person{font-size:12px;line-height:1.5;color:#ffffffe0}.document-card-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:5px;color:#ffffffbf;font-size:11px;line-height:1.4}.document-expiry{min-width:0;overflow-wrap:anywhere}.document-expiry.is-expired{color:#ffd4af}.document-attachment-count{margin-left:auto;display:inline-flex;align-items:center;gap:4px;flex-shrink:0;font-variant-numeric:tabular-nums}.document-cover-toggle.selected{color:var(--green);background:var(--green-soft);opacity:1}.document-cover-toggle.selected svg{fill:var(--green-soft)}.documents-empty{display:flex;flex-direction:column;align-items:center;gap:12px;padding:64px 16px;text-align:center;color:var(--muted)}.documents-empty>svg{color:var(--green)}.documents-empty h3{font-size:17px;color:var(--text);margin:0}.documents-empty p{font-size:13px;line-height:1.8;margin:0;max-width:320px}.documents-empty button{margin-top:10px}.document-modal-body{padding:20px;overflow:auto;min-height:0}.document-detail-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--muted)}.document-facts{font-size:13px;margin:22px 0;display:grid;gap:14px}.document-facts>div{display:grid;grid-template-columns:78px minmax(0,1fr);gap:12px}.document-facts dt{color:var(--muted)}.document-facts dd{margin:0;overflow-wrap:anywhere}.document-notes{white-space:pre-wrap}.document-section-title{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px;font-weight:600;margin:12px 0 8px}.document-section-title small{font-size:11px;color:var(--muted);font-weight:400}.document-file-list,.document-edit-files,.document-people{list-style:none;padding:0;margin:0}.document-file-list>li{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:9px;background:var(--surface)}.document-file-main{display:block;min-width:0;width:100%;text-align:left;border:0;background:none;color:var(--text);padding:0;cursor:pointer}.document-file-main:hover{color:var(--green)}.document-file-main strong{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;min-height:18px;line-height:18px;font-size:12px;font-weight:500;overflow-wrap:anywhere}.document-file-main[aria-pressed=true]{color:var(--green)}.document-page-number{display:grid;place-items:center;background:var(--surface-soft);color:var(--muted);border-radius:6px;min-width:28px;height:34px;font-size:12px;flex-shrink:0}.document-form{display:flex;flex-direction:column;overflow:hidden;min-height:0} .document-form>.document-modal-body{padding:16px 20px}.document-form>.modal-footer{padding:8px 20px max(8px,var(--keyboard-bottom,0px));flex-shrink:0}.document-extra-fields{margin:8px 0 0;padding:0;border:0}.document-extra-fields>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;padding:0;list-style:none;color:var(--muted);font-size:12px;cursor:pointer}.document-extra-fields>summary::-webkit-details-marker{display:none}.document-extra-fields>summary>svg{transition:transform .15s}.document-extra-fields[open]>summary>svg{transform:rotate(180deg)}.document-extra-fields>.document-form-grid{margin-top:8px}
.document-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.document-form-grid>.span-2{grid-column:1/-1}.document-form-grid>.field{display:grid;gap:6px;align-content:start;min-width:0}.document-form-grid :deep(.field>span){margin:0;font-size:12px;font-weight:500}.document-form input:not([type=checkbox]):not([type=file]),.document-form textarea,.document-person-form input{box-sizing:border-box;width:100%;height:38px;min-height:38px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--text);padding:0 12px;font:inherit;font-size:14px;line-height:1.45;transition:border-color .15s,box-shadow .15s}.document-form input:not([type=checkbox]):not([type=file]):focus,.document-form textarea:focus,.document-person-form input:focus{border-color:var(--green);outline:0;box-shadow:0 0 0 3px var(--green-soft)}.document-form input::placeholder,.document-form textarea::placeholder,.document-person-form input::placeholder{color:var(--muted);opacity:.7}.document-form input:not([type=checkbox]):not([type=file]):disabled,.document-form textarea:disabled,.document-person-form input:disabled{background:var(--surface-soft);color:var(--muted);cursor:not-allowed}.document-form textarea{height:auto;min-height:56px;padding:8px 12px;resize:vertical}.document-form-grid :deep(.form-select-trigger),.document-form-grid :deep(.date-field-trigger){box-sizing:border-box;height:38px;min-height:38px;border:1px solid var(--line);border-radius:8px;font-size:14px;font-weight:400;line-height:1.45;transition:border-color .15s,box-shadow .15s}.document-form-grid :deep(.form-select-trigger){padding-inline:12px}.document-form-grid :deep(.date-field-trigger){padding-left:12px}.document-form-grid :deep(.date-field-trigger:disabled),.document-form-grid :deep(.form-select-trigger:disabled){background:var(--surface-soft);color:var(--muted);cursor:not-allowed}.document-form-grid :deep(.form-select.open .form-select-trigger),.document-form-grid :deep(.date-field.open .date-field-trigger),.document-form-grid :deep(.form-select-trigger:focus-visible),.document-form-grid :deep(.date-field-trigger:focus-visible){border-color:var(--green);box-shadow:0 0 0 3px var(--green-soft);outline:0}.document-form-grid :deep(.date-field-clear){top:50%;transform:translateY(-50%)}.document-form-grid>.document-validity{gap:4px}.document-field-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:24px}.document-field-heading>span{font-size:12px;font-weight:500;color:var(--muted)}.document-long-term{display:inline-flex;align-items:center;gap:7px;min-height:24px;cursor:pointer;font-size:12px;color:var(--muted)}.document-long-term input{appearance:none;position:relative;flex-shrink:0;box-sizing:border-box;width:30px;height:18px;margin:0;border:1px solid var(--line-strong);border-radius:999px;background:var(--surface-soft);cursor:pointer;transition:background .15s,border-color .15s}.document-long-term input::before{content:'';position:absolute;width:12px;height:12px;left:2px;top:2px;border-radius:50%;background:var(--muted);transition:transform .15s,background .15s}.document-long-term input:checked{border-color:var(--green);background:var(--green)}.document-long-term input:checked::before{background:#fff;transform:translateX(12px)}.document-long-term input:focus-visible{outline:2px solid var(--green);outline-offset:3px}.document-long-term input:disabled{opacity:.5;cursor:not-allowed}.document-form>.modal-footer>button{min-height:40px;min-width:88px}.document-check{display:flex;align-items:center;gap:9px;min-height:44px;color:var(--text);font-size:13px}.document-check input{width:16px;height:16px;accent-color:var(--green)}.document-edit-files>li{display:flex;align-items:center;gap:9px;padding:8px 0;border-bottom:1px solid var(--line)}.document-edit-files>li>div:not(.document-file-tools){display:grid;gap:4px;flex:1;min-width:0}.document-edit-files strong{font-size:12px;overflow-wrap:anywhere;font-weight:500}.document-file-tools{display:flex;flex-wrap:nowrap;justify-content:flex-end;flex-shrink:0;width:auto}.document-file-tools .document-icon{width:32px;min-width:32px;height:32px}.document-upload-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.document-upload{box-sizing:border-box;width:100%;min-height:40px;background:transparent;font:inherit;display:flex;align-items:center;justify-content:center;gap:6px;padding:8px;white-space:nowrap;border:1px dashed var(--line);border-radius:8px;margin:0;color:var(--green);font-size:13px;cursor:pointer}.document-upload>svg{flex-shrink:0}.document-upload:focus-within{outline:2px solid var(--green);outline-offset:3px}.document-upload input{position:absolute;width:1px;height:1px;opacity:0}.document-upload.disabled,.document-upload:disabled{opacity:.5;cursor:default}.document-share-empty{margin:0;padding:20px 0;text-align:center;color:var(--muted);font-size:13px}.document-share-actions{display:flex;justify-content:flex-end}.document-share-family{padding:10px 14px;border:1px solid var(--line);border-radius:9px;margin:16px 0}.document-share-family legend{font-size:12px;color:var(--muted);padding:0 6px}.document-people>li{display:flex;align-items:center;gap:5px;padding:10px 0;border-bottom:1px solid var(--line)}.document-people>li>div{display:grid;gap:5px;min-width:0;flex:1;overflow-wrap:anywhere}.document-people strong{font-size:13px;font-weight:500}.document-people small{font-size:11px;color:var(--muted)}.document-person-form{display:grid;gap:12px}.document-text-button{background:none;border:0;color:var(--green);font:inherit;font-size:12px;cursor:pointer;min-height:36px;padding:0 6px}.document-confirm{padding:14px;background:var(--surface-soft);border:1px solid var(--line);border-radius:8px;margin-top:18px;font-size:12px;line-height:1.8}.document-confirm p{margin-top:0}.document-confirm button+button{margin-left:8px}.documents-page button:focus-visible,.document-upload:focus-within{outline:2px solid var(--green);outline-offset:3px}.modal-footer{display:flex;align-items:center;gap:8px;padding:14px 20px}.modal-footer .primary-button,.modal-footer .secondary-action{display:inline-flex;align-items:center;justify-content:center;gap:6px}
@media(max-width:760px){.document-form>.document-modal-body{padding:12px 14px}.document-form>.modal-footer{padding:6px 14px max(6px,var(--keyboard-bottom,0px))}.document-form input:not([type=checkbox]):not([type=file]),.document-person-form input{height:40px;min-height:40px}.document-form-grid :deep(.form-select-trigger),.document-form-grid :deep(.date-field-trigger){height:40px;min-height:40px}.documents-toolbar .document-actions>button{flex:0 0 44px;width:44px;height:44px;min-height:44px;padding:0}.documents-toolbar .document-action-label{display:none}.document-person-form .document-actions{width:100%}.document-person-form .document-actions>button{flex:1;justify-content:center;min-height:44px}.documents-toolbar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) 92px;gap:4px;position:relative}.documents-toolbar>.document-scope-filter{grid-column:1/3;grid-row:1}.documents-toolbar>.document-person-filter{grid-column:1;grid-row:2}.documents-toolbar>.document-category-filter{grid-column:2;grid-row:2}.documents-toolbar>.document-type-filter{grid-column:1/-1;grid-row:3}.documents-toolbar>.document-sort-filter{grid-column:3;grid-row:2}.documents-toolbar>.document-actions{grid-column:3;grid-row:1;margin:0}.documents-toolbar>.form-select{max-width:none;min-width:0}.documents-toolbar>.document-icon{position:absolute;right:0;top:-60px;display:none}.document-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.document-card{aspect-ratio:8/5;border-radius:11px}.document-card-top{inset:9px 9px auto;gap:4px}.document-type-badge,.document-card .document-access{padding:4px 6px;font-size:9px;gap:3px}.document-card-info{inset:auto 11px 12px;gap:4px}.document-card-info>strong{font-size:14px}.document-person{font-size:11px}.document-card-bottom{font-size:10px;gap:5px;margin-top:4px}.document-modal-body{padding:16px}.document-form-grid{gap:12px}.document-form-grid :deep(.form-select-trigger),.document-form-grid :deep(.date-field-trigger){font-size:var(--type-body)}.document-form>.modal-footer>button{flex:1}.document-form input:not([type=checkbox]):not([type=file]),.document-form textarea,.document-person-form input{font-size:var(--type-body)}.modal-footer{padding:12px 16px;flex-wrap:wrap}.document-file-tools{width:auto}.document-file-tools .document-icon{width:28px;min-width:28px}.document-edit-files>li{gap:7px}.document-edit-files .document-page-number{min-width:22px}.documents-empty{padding:44px 12px}}
@media(max-width:559px){.document-grid{grid-template-columns:minmax(0,1fr)}.document-card-info>strong{font-size:16px}}
</style>
<style>
.document-modal{width:min(680px,calc(100vw - 32px));max-height:90dvh;display:flex;flex-direction:column;overflow:hidden}
@media(max-width:760px){.document-modal{width:100%;max-height:94dvh}.document-editor-modal{max-height:calc(100dvh - 12px)}}
</style>
