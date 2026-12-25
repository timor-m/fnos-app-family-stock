<script setup lang="ts">
import ImageSourcePicker from "./ImageSourcePicker.vue";
import ListTools from './ListTools.vue';
import {allowedSorts} from '../composables/useSortPreference';
import CardActions from './CardActions.vue';
import {useRecycleBin} from '../composables/useRecycleBin';
import type {TrashReceipt} from '../../../shared/trash';
import {computed,nextTick,onActivated,onBeforeUnmount,onMounted,ref,shallowRef,toRef,watch} from 'vue';
import {Shirt,Plus,Pencil,Trash2,Tag,Layers,Camera,Check,SlidersHorizontal,Settings2,X} from '@lucide/vue';
import {wardrobeCategories,wardrobeCategory,wardrobeSeasons,wardrobeGenders,currentWardrobeSeason,type WardrobeSharing,type WardrobeProfile,type WardrobeEntry,type WardrobeItem,type WardrobeBrand,type WardrobeOutfit,type WardrobeGender,type WardrobeSeason} from '../../../shared/wardrobe';
import type {Location,PageResult} from '../types/api';
import {request} from '../utils/api';
import {readListPage} from '../utils/list-loading';
import {wardrobeImageUrl,wardrobeMoney} from '../utils/wardrobe';
import {useConfirm} from '../composables/useConfirm';
import {filterPreferenceKey,readFilterPreference,writeFilterPreference} from '../utils/filter-preferences';
import {useSortPreference} from '../composables/useSortPreference';
import {useToast} from '../composables/useToast';
import {useUnsavedChanges} from '../composables/useUnsavedChanges';
import FormSelect from './form/FormSelect.vue';
import LocationTreePicker from './form/LocationTreePicker.vue';
import ModalFrame from './form/ModalFrame.vue';
import SortControl from './SortControl.vue';
import ListPagination from './ListPagination.vue';
import ListLoadingOverlay from './ListLoadingOverlay.vue';
import WardrobePicker from './WardrobePicker.vue';

type Tab='items'|'outfits'|'brands';type Editor='items'|'outfits'|'brands'|'profiles';
type WardrobeViewCache={profiles:WardrobeProfile[];profileId:string;entries:WardrobeEntry[];page:number;total:number};
const wardrobeCacheKey=(ownerId:string)=>`family-stock:wardrobe-view:${encodeURIComponent(ownerId)}`;
const props=withDefaults(defineProps<{resume?:{filters:string;page:number;top:number};ownerId?:string;selectedFamilyId?:string;families?:Array<{id:string;name:string;locations?:Location[]}>}>(),{ownerId:'local-owner',selectedFamilyId:'',families:()=>[]});
let cachedView:WardrobeViewCache|undefined;
try{cachedView=JSON.parse(sessionStorage.getItem(wardrobeCacheKey(props.ownerId))||'null') as WardrobeViewCache|undefined;}catch{}
const profiles=ref<WardrobeProfile[]>(cachedView?.profiles||[]),profileId=ref(cachedView?.profileId||''),tab=ref<Tab>('items'),season=ref('auto'),category=ref(''),gender=ref('all'),brandFilter=ref<{id:string;name:string}|null>(null),locationFilter=ref(''),filterLocationFamilyId=ref(''),editorLocationFamilyId=ref('');
const sort=useSortPreference('wardrobe',toRef(props,'ownerId'));
const managingProfiles=ref(false),filtersOpen=ref(false);
const desktopFilterQuery=window.matchMedia('(min-width: 761px)');
const desktopFilters=ref(desktopFilterQuery.matches);
function updateDesktopFilters(){desktopFilters.value=desktopFilterQuery.matches;}
onMounted(()=>desktopFilterQuery.addEventListener('change',updateDesktopFilters));
onBeforeUnmount(()=>desktopFilterQuery.removeEventListener('change',updateDesktopFilters));

const extraFilterCount=computed(()=>Number(season.value!=='auto')+Number(gender.value!=='all'&&tab.value==='items')+Number(Boolean(locationFilter.value)&&tab.value==='items'));
const categoryStrip=ref<HTMLElement|null>(null),moreCategories=ref(false),previousCategories=ref(false);
let categoryResize:ResizeObserver|undefined;
function updateCategoryOverflow(){const el=categoryStrip.value;previousCategories.value=Boolean(el&&el.scrollLeft>1);moreCategories.value=Boolean(el&&el.scrollWidth-el.clientWidth-el.scrollLeft>1);}
function revealSelectedCategory(){
 const el=categoryStrip.value;
 if(el&&window.matchMedia('(max-width: 760px)').matches){
  const selected=el.querySelector<HTMLElement>('[aria-pressed="true"]');
  if(selected){
   const strip=el.getBoundingClientRect(),button=selected.getBoundingClientRect();
   // Keep the selected category clear of both edge hints without moving the page.
   if(button.left<strip.left+22)el.scrollLeft+=button.left-strip.left-22;
   else if(button.right>strip.right-22)el.scrollLeft+=button.right-strip.right+22;
  }
 }
 updateCategoryOverflow();
}
watch(categoryStrip,el=>{categoryResize?.disconnect();if(el&&typeof ResizeObserver!=='undefined'){categoryResize=new ResizeObserver(()=>{if(!pending.value&&!loadingProfiles.value)revealSelectedCategory();});categoryResize.observe(el);}revealSelectedCategory();},{flush:'post'});
watch(category,revealSelectedCategory,{flush:'post'});
onMounted(()=>{if(typeof ResizeObserver==='undefined')window.addEventListener('resize',revealSelectedCategory);});
onBeforeUnmount(()=>{categoryResize?.disconnect();window.removeEventListener('resize',revealSelectedCategory);});
const entries=ref<WardrobeEntry[]>(cachedView?.entries||[]),page=ref(cachedView?.page||1),total=ref(cachedView?.total||0),pending=ref(false),loadingProfiles=ref(false),error=ref(''),busy=ref(false),nowSeason=ref(currentWardrobeSeason());
const profile=computed(()=>profiles.value.find(item=>item.id===profileId.value));
const defaultLocationFamilyId=computed(()=>props.families.some(family=>family.id===props.selectedFamilyId)?props.selectedFamilyId:profile.value?.sharing?.familyId&&props.families.some(family=>family.id===profile.value?.sharing?.familyId)?profile.value.sharing.familyId:props.families[0]?.id||'');
const familyLocations=(id:string)=>props.families.find(family=>family.id===id)?.locations||[];
const filterLocations=computed(()=>familyLocations(filterLocationFamilyId.value||defaultLocationFamilyId.value));
const editorLocations=computed(()=>familyLocations(editorLocationFamilyId.value||defaultLocationFamilyId.value));
const locationFilterName=computed(()=>props.families.flatMap(family=>family.locations||[]).find(location=>location.id===locationFilter.value)?.name||'');
function changeFilterLocationFamily(id:string){filterLocationFamilyId.value=id;if(!familyLocations(id).some(location=>location.id===locationFilter.value))locationFilter.value='';}
function changeEditorLocationFamily(id:string){editorLocationFamilyId.value=id;if(!familyLocations(id).some(location=>location.id===form.value.locationId))form.value.locationId='';}
const isOwner=computed(()=>!!profile.value&&(!profile.value.access||profile.value.access==='owner'));
const canEdit=computed(()=>!!profile.value&&profile.value.access!=='view');
const readOnlyEditor=computed(()=>editor.value!=='profiles'&&!canEdit.value);
const sharingMode=ref<WardrobeSharing['mode']>('private'),sharingFamilyId=ref('');
const sharingOptions=[{value:'private',label:'仅自己可见',description:'默认私有，家人无法查看'},{value:'view',label:'家人可查看',description:'查看衣物、搭配、品牌和存放位置'},{value:'collaborate',label:'家人可协作',description:'共同新增、编辑和删除衣物、搭配与品牌'}] as const;
const accessLabel=computed(()=>isOwner.value&&profile.value?.sharing&&profile.value.sharing.mode!=='private'&&!props.families.some(family=>family.id===profile.value?.sharing?.familyId)?'共享已暂停 · 已退出家庭':profile.value?.access==='view'?'家人共享 · 可查看':profile.value?.access==='collaborate'?'家人共享 · 可协作':profile.value?.sharing?.mode==='view'?'已共享 · 家人可查看':profile.value?.sharing?.mode==='collaborate'?'已共享 · 家人可协作':'仅自己可见');
const editor=ref<Editor|null>(null),editing=ref<WardrobeEntry|WardrobeProfile|null>(null),editorError=ref('');
const emptyForm=()=>({name:'',gender:'unisex' as WardrobeGender,categoryKey:'tshirt',seasons:wardrobeSeasons.map(item=>item.value) as WardrobeSeason[],price:'',size:'',locationId:'',storageNote:'',notes:'',tags:''});
const form=ref(emptyForm()),selectedBrand=ref<{id:string;name:string}|null>(null),selectedItems=ref<WardrobeItem[]>([]),imageFile=shallowRef<File|null>(null),removeImage=ref(false),imagePreview=ref('');
const picker=ref<'items'|'brands'|null>(null),imageView=ref<{url:string;name:string}|null>(null),imageError=ref(false);
const {askConfirm}=useConfirm(),{showToast}=useToast();let sequence=0,profileSequence=0,generation=0,controller:AbortController|undefined,seasonTimer:ReturnType<typeof setInterval>|undefined;
const {markSaved,canLeave}=useUnsavedChanges(()=>editor.value?{editor:editor.value,form:form.value,sharing:editor.value==='profiles'?{mode:sharingMode.value,familyId:sharingFamilyId.value}:null,brand:selectedBrand.value?.id,items:selectedItems.value.map(item=>item.id),file:imageFile.value?{name:imageFile.value.name,size:imageFile.value.size,lastModified:imageFile.value.lastModified}:null,remove:removeImage.value}:null,busy);
const currentParent=computed(()=>wardrobeCategory(form.value.categoryKey)?.parentKey||'tops');
const childCategories=computed(()=>wardrobeCategories.find(item=>item.key===currentParent.value)?.children||[]);
const existingImage=computed(()=>editing.value&&'kind' in editing.value&&editing.value.kind!=='outfit'&&editing.value.hasImage&&!removeImage.value?wardrobeImageUrl(editor.value==='brands'?'brands':'items',editing.value.id,editing.value.version):'');
const editorImage=computed(()=>imagePreview.value||existingImage.value);
const seasonOptions=computed(()=>[{value:'auto',label:`自动 · ${wardrobeSeasons.find(item=>item.value===nowSeason.value)?.label}`},{value:'all',label:'全部季节'},...wardrobeSeasons]);
const appliedLabels=computed(()=>[
  season.value!=='auto' && seasonOptions.value.find(item=>item.value===season.value)?.label,
  tab.value==='items' && gender.value!=='all' && wardrobeGenders.find(item=>item.value===gender.value)?.label,
  tab.value==='items' && locationFilterName.value
].filter(Boolean).join(' · '));
const activeFilters=computed(()=>Boolean(category.value||gender.value!=='all'||brandFilter.value||locationFilter.value||season.value!=='all'));
const tabLabels={items:'衣物',outfits:'搭配',brands:'品牌'};
const tabCount=computed(()=>tab.value==='items'?profile.value?.itemCount||0:tab.value==='outfits'?profile.value?.outfitCount||0:profile.value?.brandCount||0);
const seasonText=(values:WardrobeSeason[])=>values.length===4?'四季':wardrobeSeasons.filter(item=>values.includes(item.value)).map(item=>item.label.replace('季','')).join(' · ');
const itemImage=(item:WardrobeItem)=>wardrobeImageUrl('items',item.id,item.version);
let wardrobeFiltersReady=false,restoringWardrobeFilters=false;
function saveWardrobeFilters(){
 if(!wardrobeFiltersReady||restoringWardrobeFilters||!profiles.value.some(profile=>profile.id===profileId.value))return;
 writeFilterPreference(filterPreferenceKey(props.ownerId,'wardrobe'),{profileId:profileId.value,tab:tab.value,season:season.value,category:category.value,gender:gender.value,brandId:brandFilter.value?.id||'',locationId:locationFilter.value,locationFamilyId:filterLocationFamilyId.value||defaultLocationFamilyId.value,filtersOpen:filtersOpen.value});
}
watch([profileId,tab,season,category,gender,brandFilter,locationFilter,filterLocationFamilyId,filtersOpen],saveWardrobeFilters,{flush:'post'});
async function loadProfiles(){
 const seq=++profileSequence;loadingProfiles.value=true;
 try{
  const rows=await request<WardrobeProfile[]>('wardrobe/profiles');if(seq!==profileSequence)return;profiles.value=rows;
  if(!wardrobeFiltersReady){
   restoringWardrobeFilters=true;
   const saved=readFilterPreference(filterPreferenceKey(props.ownerId,'wardrobe')),savedProfile=rows.find(row=>row.id===saved.profileId);
   profileId.value=savedProfile?.id||rows[0]?.id||'';
   tab.value=['items','outfits','brands'].includes(String(saved.tab))?saved.tab as Tab:'items';
   season.value=['auto','all',...wardrobeSeasons.map(item=>item.value)].includes(String(saved.season))?String(saved.season):'auto';
   category.value=savedProfile&&wardrobeCategories.some(item=>item.key===saved.category)?String(saved.category):'';
   gender.value=savedProfile&&['all',...wardrobeGenders.map(item=>item.value)].includes(String(saved.gender))?String(saved.gender):'all';
   filterLocationFamilyId.value=props.families.some(family=>family.id===saved.locationFamilyId)?String(saved.locationFamilyId):defaultLocationFamilyId.value;
   locationFilter.value=savedProfile&&familyLocations(filterLocationFamilyId.value).some(location=>location.id===saved.locationId)?String(saved.locationId):'';
   filtersOpen.value=saved.filtersOpen===true;brandFilter.value=null;
   if(savedProfile&&typeof saved.brandId==='string'&&saved.brandId){
    try{const brand=await request<WardrobeBrand>(`wardrobe/brands/${encodeURIComponent(saved.brandId)}`);if(seq!==profileSequence)return;if(brand.profileId===profileId.value)brandFilter.value={id:brand.id,name:brand.name};}
    catch(e){if(!/不存在|404/.test(e instanceof Error?e.message:''))throw e;}
   }
   await nextTick();if(seq!==profileSequence)return;
   restoringWardrobeFilters=false;wardrobeFiltersReady=true;saveWardrobeFilters();
   const resume=props.resume;
   if(resume && resume.filters===listFilters()) void load(resume.page,false,resume.top);
   else resetList();
  }else if(!rows.some(row=>row.id===profileId.value))profileId.value=rows[0]?.id||'';
 }
 catch(e){if(seq===profileSequence){restoringWardrobeFilters=false;error.value=e instanceof Error?e.message:'衣橱读取失败';}throw e;}
 finally{if(seq===profileSequence)loadingProfiles.value=false;}
}
const dense=ref(false);
const wardrobePreset=computed(()=>({season:season.value,gender:gender.value,category:category.value,
 brandId:brandFilter.value?.id||'',locationId:locationFilter.value,locationFamilyId:filterLocationFamilyId.value||defaultLocationFamilyId.value,sort:sort.value}));
async function applyWardrobePreset(saved:Record<string,string>){
 const id=profileId.value,resource=tab.value;
 let brand=null;
 if(saved.brandId&&resource==='items'){
   try{
     const result=await request<WardrobeBrand>('wardrobe/brands/'+encodeURIComponent(saved.brandId));
     if(result.profileId!==id||profileId.value!==id||tab.value!==resource)return;
     brand={id:result.id,name:result.name};
   }catch{showToast('品牌不可用，未切换筛选方案','error');return;}
 }
 restoringWardrobeFilters=true;
 season.value=['auto','all',...wardrobeSeasons.map(s=>s.value)].includes(saved.season)?saved.season:'auto';
 gender.value=wardrobeGenders.some(g=>g.value===saved.gender)?saved.gender:'all';
 category.value=wardrobeCategories.some(c=>c.key===saved.category)?saved.category:'';
 filterLocationFamilyId.value=props.families.some(family=>family.id===saved.locationFamilyId)?saved.locationFamilyId:defaultLocationFamilyId.value;
 locationFilter.value=familyLocations(filterLocationFamilyId.value).some(location=>location.id===saved.locationId)?saved.locationId:'';
 brandFilter.value=brand;
 if(allowedSorts.wardrobe.includes(saved.sort))sort.value=saved.sort as typeof sort.value;
 await nextTick();
 restoringWardrobeFilters=false;
 saveWardrobeFilters();resetList();window.scrollTo({top:0});
}
async function reloadBulk(){
 try{await loadProfiles();await load();}catch{showToast('已保存，请刷新衣橱','error');}
}
function listFilters(){
 return JSON.stringify([props.ownerId,profileId.value,tab.value,season.value,category.value,gender.value,brandFilter.value?.id,locationFilter.value,sort.value]);
}
function position(){
 if(!entries.value.length||window.scrollY<=0)return;
 return {filters:listFilters(),page:page.value,top:window.scrollY};
}
async function load(target=page.value,append=false,restoreTop?:number){
 if(!profileId.value)return;const seq=++sequence,own=new AbortController(),id=profileId.value,resource=tab.value;controller?.abort();controller=own;pending.value=true;error.value='';
 const params=new URLSearchParams({profileId:id,pageSize:'20',sort:sort.value});
 if(resource!=='brands')params.set('season',season.value);
 if(resource==='items'){if(category.value)params.set('category',category.value);if(gender.value!=='all')params.set('gender',gender.value);if(brandFilter.value)params.set('brandId',brandFilter.value.id);if(locationFilter.value)params.set('locationId',locationFilter.value);}
 try{const result=await readListPage<WardrobeEntry,PageResult<WardrobeEntry>>(n=>{const q=new URLSearchParams(params);q.set('page',String(n));return request(`wardrobe/${resource}?${q}`,{signal:own.signal});},target,entries.value,item=>item.id,append);if(seq===sequence&&id===profileId.value&&resource===tab.value){entries.value=result.items;page.value=result.page;total.value=result.total;
  if(restoreTop!==undefined){
   await nextTick();
   if(seq===sequence)window.scrollTo({top:restoreTop});
  }
 }}
 catch(e){if(seq===sequence&&!own.signal.aborted)error.value=e instanceof Error?e.message:'衣橱列表加载失败';}
 finally{if(seq===sequence)pending.value=false;}
}
function resetList(){if(!wardrobeFiltersReady||restoringWardrobeFilters)return;sequence++;controller?.abort();page.value=1;error.value='';void load(1);}
watch([profileId,tab],()=>{if(!wardrobeFiltersReady||restoringWardrobeFilters)return;category.value='';gender.value='all';brandFilter.value=null;resetList();});
watch(profileId,()=>{if(categoryStrip.value&&window.matchMedia('(max-width: 760px)').matches)categoryStrip.value.scrollLeft=0;updateCategoryOverflow();},{flush:'post'});
onActivated(()=>{void nextTick(()=>{if(categoryStrip.value)updateCategoryOverflow();});});
watch([season,category,gender,brandFilter,locationFilter],resetList);
watch(sort,()=>{window.scrollTo({top:0});resetList();});
watch(imageFile,file=>{if(imagePreview.value)URL.revokeObjectURL(imagePreview.value);imagePreview.value=file?URL.createObjectURL(file):'';});
function openEditor(type:Editor,item:WardrobeEntry|WardrobeProfile|null=null){
 if(type==='profiles'&&item&&!isOwner.value)return;
 if(type!=='profiles'&&!item&&!canEdit.value){showToast('此衣橱仅可查看，请切换到自己的档案','error');return;}
 sharingMode.value=type==='profiles'&&item&&!('kind' in item)?item.sharing?.mode||'private':'private';
 sharingFamilyId.value=type==='profiles'&&item&&!('kind' in item)?item.sharing?.familyId||'':'';
 editor.value=type;editing.value=item;editorError.value='';form.value=emptyForm();selectedBrand.value=null;selectedItems.value=[];imageFile.value=null;removeImage.value=false;
 editorLocationFamilyId.value=item&&'kind' in item&&item.kind==='item'?props.families.find(family=>family.locations?.some(location=>location.id===item.locationId))?.id||defaultLocationFamilyId.value:defaultLocationFamilyId.value;
 if(type==='items'&&item&&'kind' in item&&item.kind==='item'){form.value={name:item.name,gender:item.gender,categoryKey:item.categoryKey,seasons:[...item.seasons],price:item.priceCents===null?'':(item.priceCents/100).toFixed(2),size:item.size,locationId:item.locationId||'',storageNote:item.storageNote,notes:item.notes,tags:item.tags.join('，')};if(item.brandId)selectedBrand.value={id:item.brandId,name:item.brandName||'品牌'};}
 else if(type==='outfits'&&item&&'kind' in item&&item.kind==='outfit'){form.value.name=item.name;form.value.notes=item.notes;form.value.seasons=[...item.seasons];selectedItems.value=[...item.items];}
 else{form.value.name=item?.name||'';if(type==='profiles'&&item&&!('kind' in item))form.value.gender=item.gender;}
 if(!item&&profile.value)form.value.gender=profile.value.gender;
 markSaved();
}
async function closeEditor(){if(busy.value||picker.value||!await canLeave())return;editor.value=null;imageFile.value=null;markSaved();}
function chooseImage(event:Event){
 const input=event.target as HTMLInputElement,file=input.files?.[0];
 input.value='';
 if(file)stageImage(file);
}
function stageImage(file:File){const limit=editor.value==='brands'?2:8;if(!['image/jpeg','image/png'].includes(file.type)||file.size>limit*1024**2){editorError.value=`请选择 ${limit} MB 以内的 JPG / PNG`;return;}editorError.value='';imageFile.value=file;removeImage.value=false;}
function toggleSeason(value:WardrobeSeason){const set=new Set(form.value.seasons);set.has(value)?set.delete(value):set.add(value);form.value.seasons=wardrobeSeasons.filter(item=>set.has(item.value)).map(item=>item.value);}
function pickEntry(item:WardrobeItem|WardrobeBrand){if(item.kind==='brand'){selectedBrand.value={id:item.id,name:item.name};picker.value=null;return;}const index=selectedItems.value.findIndex(row=>row.id===item.id);if(index>=0)selectedItems.value.splice(index,1);else if(selectedItems.value.length<20)selectedItems.value.push(item);else showToast('每套搭配最多选择 20 件衣物','error');}
async function save(){
 if(!editor.value||busy.value||readOnlyEditor.value)return;const kind=editor.value,current=generation;busy.value=true;editorError.value='';
 try{
  if(['items','outfits'].includes(kind)&&!form.value.seasons.length)throw Error('请至少选择一个季节');
  if(kind==='outfits'&&!selectedItems.value.length)throw Error('请先选择搭配衣物');
  if(kind==='profiles'&&sharingMode.value!=='private'&&!sharingFamilyId.value)throw Error('请选择要共享的家庭');
  const body={...(kind==='profiles'?{sharing:{mode:sharingMode.value,familyId:sharingFamilyId.value}}:{}),...form.value,profileId:profileId.value,version:editing.value?.version,brandId:selectedBrand.value?.id||'',tags:form.value.tags.split(/[，,]/).map(item=>item.trim()).filter(Boolean),itemIds:selectedItems.value.map(item=>item.id)};
  const result=await request<WardrobeEntry|WardrobeProfile>(`wardrobe/${kind}${editing.value?'/'+editing.value.id:''}`,{method:editing.value?'PUT':'POST',body:JSON.stringify(body)});if(current!==generation)return;
  // Record creation may have succeeded even if the optional image fails: retries update this same record.
  editing.value=result;
  if((kind==='items'||kind==='brands')&&(imageFile.value||removeImage.value)){
   const photo=await request<WardrobeEntry>(`wardrobe/${kind}/${result.id}/image?version=${result.version}`,imageFile.value?{method:'POST',headers:{'content-type':imageFile.value.type},body:imageFile.value}:{method:'DELETE'});if(current!==generation)return;editing.value=photo;imageFile.value=null;removeImage.value=false;
  }
  editor.value=null;imageFile.value=null;markSaved();if(kind==='profiles')profileId.value=result.id;await loadProfiles();await load();showToast('衣橱已保存');
 }catch(e){if(current===generation)editorError.value=e instanceof Error?e.message:'保存失败';}
 finally{if(current===generation)busy.value=false;}
}
const recycleBin=useRecycleBin();
async function remove(type:Editor,item:WardrobeEntry|WardrobeProfile){
 const message=type==='profiles'?'整个衣橱档案将移入回收站，其中的衣物、品牌、搭配和照片保留。':type==='items'?'衣物将移入回收站，并暂时从搭配中隐藏；恢复后保留原关联和照片。':type==='brands'?'品牌将移入回收站，衣物保留，恢复品牌后原关联可继续使用。':'搭配将移入回收站，关联衣物原记录保留。';
 if((type==='profiles'?!isOwner.value:!canEdit.value)||busy.value||!await askConfirm({title:`将“${item.name}”移入回收站？`,message,confirmText:'移入回收站',danger:true}))return;
 busy.value=true;error.value='';const current=generation;
 try{const result=await request<{trash:TrashReceipt}>(`wardrobe/${type}/${item.id}`,{method:'DELETE',body:JSON.stringify({version:item.version})});if(current!==generation)return;if(type==='profiles'&&editing.value?.id===item.id){editor.value=null;imageFile.value=null;markSaved();}await loadProfiles();await load();showToast('已移入回收站','success',{actionLabel:'撤销',durationMs:10000,onAction:async()=>{try{await recycleBin.restore(result.trash);showToast('衣橱记录已恢复');}catch(e){showToast(e instanceof Error?e.message:'恢复失败，请到回收站重试','error');}}});}
 catch(e){if(current===generation){const message=e instanceof Error?e.message:'删除失败';if(editor.value)editorError.value=message;else error.value=message;}}finally{if(current===generation)busy.value=false;}
}
function preview(url:string,name:string){imageError.value=false;imageView.value={url,name};}
async function browseBrand(item:WardrobeBrand){if(tab.value!=='items'){tab.value='items';await nextTick();}brandFilter.value={id:item.id,name:item.name};}
const canResetFilters=computed(()=>!busy.value&&!editor.value&&!loadingProfiles.value&&Boolean(tab.value!=='items'||season.value!=='auto'||category.value||gender.value!=='all'||brandFilter.value||locationFilter.value));
async function resetFilters(){
 if(!canResetFilters.value)return;
 restoringWardrobeFilters=true;tab.value='items';season.value='auto';category.value='';gender.value='all';brandFilter.value=null;locationFilter.value='';filterLocationFamilyId.value=defaultLocationFamilyId.value;filtersOpen.value=false;
 await nextTick();restoringWardrobeFilters=false;
 if(categoryStrip.value&&window.matchMedia('(max-width:760px)').matches)categoryStrip.value.scrollLeft=0;updateCategoryOverflow();
 saveWardrobeFilters();resetList();window.scrollTo({top:0});
}
function clearFilters(){if(tab.value==='brands')return;season.value='all';category.value='';gender.value='all';brandFilter.value=null;locationFilter.value='';}
async function refresh(){await loadProfiles();await load(1);}
function clearAccount(){try{sessionStorage.removeItem(wardrobeCacheKey(props.ownerId));}catch{}wardrobeFiltersReady=false;restoringWardrobeFilters=false;managingProfiles.value=false;filtersOpen.value=false;generation++;sequence++;profileSequence++;controller?.abort();profiles.value=[];profileId.value='';entries.value=[];editor.value=null;picker.value=null;imageView.value=null;imageFile.value=null;selectedItems.value=[];selectedBrand.value=null;locationFilter.value='';filterLocationFamilyId.value='';editorLocationFamilyId.value='';form.value=emptyForm();total.value=0;page.value=1;error.value='';pending.value=false;loadingProfiles.value=false;busy.value=false;markSaved();}
function checkSeason(){const value=currentWardrobeSeason();if(value!==nowSeason.value){nowSeason.value=value;if(season.value==='auto')resetList();}}
onMounted(()=>{markSaved();void loadProfiles().catch(()=>{});seasonTimer=setInterval(checkSeason,60000);window.addEventListener('family-stock-session-changing',clearAccount);document.addEventListener('visibilitychange',checkSeason);});
onBeforeUnmount(()=>{try{sessionStorage.setItem(wardrobeCacheKey(props.ownerId),JSON.stringify({profiles:profiles.value,profileId:profileId.value,entries:entries.value,page:page.value,total:total.value}));}catch{}generation++;sequence++;profileSequence++;controller?.abort();clearInterval(seasonTimer);window.removeEventListener('family-stock-session-changing',clearAccount);document.removeEventListener('visibilitychange',checkSeason);if(imagePreview.value)URL.revokeObjectURL(imagePreview.value);});
async function openSearchItem(item:WardrobeItem){await loadProfiles();if(!profiles.value.some(profile=>profile.id===item.profileId))return;profileId.value=item.profileId;tab.value='items';season.value='all';await nextTick();openEditor('items',item);}
defineExpose({position,refresh,openSearchItem,resetFilters,canResetFilters,canEdit,createCurrent:()=>{if(profileId.value)openEditor(tab.value);}});
</script>
<template>
 <section class="wardrobe-page settings-view" aria-label="个人衣橱">
  <header class="wardrobe-toolbar">
   <div class="wardrobe-person"><FormSelect v-model="profileId" aria-label="衣橱档案" panel-class="comfortable-selection-sheet" :disabled="busy||!!editor||loadingProfiles" :options="profiles.map(item=>({value:item.id,label:item.name+(item.access==='view'?' · 共享只读':item.access==='collaborate'?' · 共享协作':'')}))" placeholder="正在读取衣橱"/><button class="wardrobe-manage" type="button" :disabled="busy||!!editor" aria-label="管理衣橱档案" @click="managingProfiles=true"><Settings2 :size="14"/><span>管理</span></button></div>
  <div class="wardrobe-summary" :class="{'is-placeholder':!profile}"><template v-if="profile"><span>{{profile.itemCount}} 件衣物</span><span>{{profile.outfitCount}} 套搭配</span><span>合计 {{wardrobeMoney(profile.totalPriceCents)}}</span><span class="wardrobe-access-label">{{accessLabel}}</span></template></div>
   <button class="primary-button wardrobe-create" :class="{'is-placeholder':!canEdit}" type="button" :disabled="busy||!profileId||!canEdit" :aria-label="`新增${tabLabels[tab]}`" @click="openEditor(tab)"><Plus :size="15"/><span>新增<span class="wardrobe-create-kind">{{tabLabels[tab]}}</span></span></button>
  </header>
  <div class="wardrobe-control-group">
   <div class="wardrobe-controls">
    <div class="wardrobe-browse-row"><div class="wardrobe-tabs" role="tablist" aria-label="衣橱板块"><button v-for="(label,key) in tabLabels" :key="key" type="button" role="tab" :aria-selected="tab===key" :disabled="busy" @click="tab=key">{{label}}</button></div><div class="wardrobe-list-actions"><button v-if="tab!=='brands'" type="button" class="wardrobe-filter-toggle" :class="{'is-active':extraFilterCount}" :aria-expanded="filtersOpen" aria-label="展开或收起衣橱筛选" @click="filtersOpen=!filtersOpen"><SlidersHorizontal :size="14"/>筛选<span v-if="extraFilterCount">{{extraFilterCount}}</span></button><div v-if="(desktopFilters||filtersOpen)&&tab!=='brands'" class="wardrobe-filters" :class="`filters-${tab}`"><div class="field"><FormSelect v-model="season" aria-label="衣橱季节" title="自动模式按北半球月份换季" :options="seasonOptions"/></div><div v-if="tab==='items'" class="field"><FormSelect v-model="gender" aria-label="衣物风格筛选" :options="[{value:'all',label:'全部风格'},...wardrobeGenders]"/></div><div v-if="tab==='items'&&families.length>1" class="field"><FormSelect :model-value="filterLocationFamilyId||defaultLocationFamilyId" aria-label="筛选位置所属家庭" :options="families.map(family=>({value:family.id,label:family.name}))" @update:model-value="changeFilterLocationFamily"/></div><div v-if="tab==='items'&&families.length" class="field"><LocationTreePicker v-model="locationFilter" aria-label="衣物位置筛选" empty-label="全部位置" :locations="filterLocations"/></div></div><SortControl v-model="sort" class="wardrobe-sort" label="衣橱排序" :fields="['name','price','created']" created-label="录入"/></div></div>
   </div>
   <button v-if="!desktopFilters && !filtersOpen && tab!=='brands' && appliedLabels" type="button" class="wardrobe-applied" @click="filtersOpen=true">{{ appliedLabels }}</button>
   <div v-if="tab==='items'" class="wardrobe-category-scroll" :class="{'has-more':moreCategories,'has-previous':previousCategories}"><div ref="categoryStrip" class="wardrobe-category-filter" role="group" aria-label="衣物分类筛选" @scroll.passive="updateCategoryOverflow"><button type="button" :aria-pressed="!category" @click="category=''">全部分类</button><button v-for="item in wardrobeCategories" :key="item.key" type="button" :aria-pressed="category===item.key" @click="category=item.key">{{item.name}}</button></div></div>
   <div v-if="brandFilter&&tab==='items'" class="wardrobe-brand-filter"><span>品牌 · {{brandFilter.name}}</span><button type="button" aria-label="清除品牌筛选" @click="brandFilter=null"><X :size="13"/></button></div>
   <div class="wardrobe-tools-shell" :class="{'is-placeholder':!profile}"><ListTools v-model:dense="dense" :preference-key="filterPreferenceKey(ownerId,'wardrobe-'+tab,profileId)"
     :scope="profileId" :mode="canEdit&&tab==='items'?'clothes':'none'" :clothes="entries" :filters="wardrobePreset"
     :pending="pending||busy||loadingProfiles" @apply="applyWardrobePreset" @changed="reloadBulk"/></div>
  </div>
  <p v-if="error" class="form-error" role="alert">{{error}} <button type="button" class="secondary-action" @click="profiles.length?load():refresh()">重试</button></p>
  <div class="wardrobe-list-body" :class="{'is-empty':!entries.length&&(pending||loadingProfiles||!error)}" :aria-busy="pending||loadingProfiles">
  <div v-if="!pending&&!loadingProfiles&&!entries.length&&!error" class="wardrobe-empty"><Shirt v-if="tab==='items'" :size="32"/><Layers v-else-if="tab==='outfits'" :size="32"/><Tag v-else :size="32"/><strong>{{tabCount?`没有匹配的${tabLabels[tab]}`:tab==='items'?'还没有衣物':tab==='outfits'?'还没有搭配':'还没有品牌记录'}}</strong><span>{{tab==='items'?'记录照片、尺码和存放位置，换季时更好找':tab==='outfits'?'把现有衣物组合起来，提前准备喜欢的穿搭':'上传品牌 Logo，按品牌查看衣物与价格'}}</span><button v-if="tabCount&&tab!=='brands'&&activeFilters" class="secondary-action" type="button" @click="clearFilters">查看全部季节与分类</button><button v-else-if="canEdit" class="secondary-action" type="button" :disabled="!profileId" @click="openEditor(tab)">新增{{tabLabels[tab]}}</button></div>
  <div v-else-if="entries.length" class="wardrobe-grid" :class="{'brand-grid':tab==='brands','dense-wardrobe':dense}" :aria-busy="pending">
   <article v-for="entry in entries" :key="entry.id" class="wardrobe-card">
    <template v-if="entry.kind==='item'">
     <button v-if="entry.hasImage" class="wardrobe-cover" type="button" :aria-label="`查看 ${entry.name} 照片`" @click="preview(itemImage(entry),entry.name)"><img :src="itemImage(entry)" :alt="entry.name" loading="lazy" decoding="async"/></button><div v-else class="wardrobe-cover wardrobe-placeholder"><Shirt :size="34"/><small>还没有照片</small></div>
     <div class="wardrobe-card-copy"><div class="wardrobe-card-top"><small>{{wardrobeCategory(entry.categoryKey)?.name||'其他衣物'}}</small><span>{{seasonText(entry.seasons)}}</span></div><h3><button class="wardrobe-title" type="button" :disabled="busy" :title="entry.name" @click="openEditor('items',entry)">{{entry.name}}</button></h3><div class="wardrobe-item-meta"><span :title="entry.brandName||''">{{entry.brandName||(entry.size?'未指定品牌':'品牌、尺码可后补')}}</span><small v-if="entry.size" :title="`尺码 ${entry.size}`">{{entry.size}}</small></div><strong class="wardrobe-price" :class="{'is-missing':entry.priceCents===null}">{{wardrobeMoney(entry.priceCents)}}</strong><p v-if="entry.locationId||entry.storageNote" class="wardrobe-storage" :title="[entry.locationName||(entry.locationId?'位置暂不可访问':''),entry.storageNote].filter(Boolean).join(' · ')">{{entry.locationName||(entry.locationId?'位置暂不可访问':'')}}{{entry.locationId&&entry.storageNote?' · ':''}}{{entry.storageNote}}</p><div v-if="entry.tags.length" class="wardrobe-tags"><span v-for="tag in entry.tags.slice(0,2)" :key="tag" :title="tag">{{tag}}</span><small v-if="entry.tags.length>2">+{{entry.tags.length-2}}</small></div><footer><button v-if="!canEdit" class="secondary-action" type="button" :aria-label="`查看衣物 ${entry.name}`" @click="openEditor('items',entry)">查看详情</button><small>{{entry.outfitCount?`${entry.outfitCount} 套搭配`:'未加入搭配'}}</small><CardActions v-if="canEdit" :label="`更多衣物操作 ${entry.name}`" :busy="busy">
       <button type="button" :disabled="busy" :aria-label="`编辑衣物 ${entry.name}`" @click="openEditor('items',entry)"><Pencil :size="14"/>编辑</button>
       <button class="remove-record" type="button" :disabled="busy" :aria-label="`删除衣物 ${entry.name}`" @click="remove('items',entry)"><Trash2 :size="14"/>删除衣物</button>
      </CardActions></footer></div>
    </template>
    <template v-else-if="entry.kind==='outfit'">
     <button class="wardrobe-collage" type="button" :aria-label="`查看搭配 ${entry.name}`" @click="openEditor('outfits',entry)"><span v-for="item in entry.items.slice(0,4)" :key="item.id"><img v-if="item.hasImage" :src="itemImage(item)" :alt="item.name" loading="lazy"/><Shirt v-else :size="24"/></span><span v-if="!entry.items.length"><Layers :size="32"/></span></button>
     <div class="wardrobe-card-copy"><div class="wardrobe-card-top"><small>搭配</small><span>{{seasonText(entry.seasons)}}</span></div><h3><button class="wardrobe-title" type="button" :disabled="busy" :title="entry.name" @click="openEditor('outfits',entry)">{{entry.name}}</button></h3><p class="wardrobe-outfit-note">{{entry.notes||entry.items.map(item=>item.name).join(' · ')||'关联衣物已移除，可重新添加'}}</p><strong class="wardrobe-price">合计 {{wardrobeMoney(entry.totalPriceCents)}}</strong><footer><small>{{entry.items.length ? `共 ${entry.items.length} 件` : '待添加衣物'}}</small><CardActions v-if="canEdit" :label="`更多搭配操作 ${entry.name}`" :busy="busy">
       <button type="button" :disabled="busy" :aria-label="`编辑搭配 ${entry.name}`" @click="openEditor('outfits',entry)"><Pencil :size="14"/>编辑</button>
       <button class="remove-record" type="button" :disabled="busy" :aria-label="`删除搭配 ${entry.name}`" @click="remove('outfits',entry)"><Trash2 :size="14"/>删除搭配</button>
      </CardActions></footer></div>
    </template>
    <template v-else>
     <button v-if="entry.hasImage" class="wardrobe-brand-logo" type="button" :aria-label="`查看 ${entry.name} Logo`" @click="preview(wardrobeImageUrl('brands',entry.id,entry.version),entry.name)"><img :src="wardrobeImageUrl('brands',entry.id,entry.version)" :alt="entry.name" loading="lazy"/></button><div v-else class="wardrobe-brand-logo"><Tag :size="32"/></div><div class="wardrobe-card-copy"><button class="wardrobe-brand-name" type="button" :title="entry.name" @click="browseBrand(entry)">{{entry.name}}</button><p>{{entry.itemCount}} 件衣物 · {{wardrobeMoney(entry.totalPriceCents)}}</p><footer><button class="secondary-action" type="button" @click="browseBrand(entry)">查看衣物</button><CardActions v-if="canEdit" :label="`更多品牌操作 ${entry.name}`" :busy="busy">
       <button type="button" :disabled="busy" :aria-label="`编辑品牌 ${entry.name}`" @click="openEditor('brands',entry)"><Pencil :size="14"/>编辑</button>
       <button class="remove-record" type="button" :disabled="busy" :aria-label="`删除品牌 ${entry.name}`" @click="remove('brands',entry)"><Trash2 :size="14"/>删除品牌</button>
      </CardActions></footer></div>
    </template>
   </article>
  </div>
  <ListLoadingOverlay v-if="pending||loadingProfiles" :floating="entries.length>0" label="正在整理衣橱…" />
  </div>
  <ListPagination :page="page" :total="total" :pending="pending||busy" :error="error" hide-pending-text label="衣橱滚动加载" @update:page="next=>load(next,next===page+1)"/>

  <ModalFrame :open="managingProfiles" title="管理衣橱档案" description="默认私有，由档案所有者设置家庭共享权限" compact @close="managingProfiles=false">
   <div class="wardrobe-profile-actions"><p v-if="profile" class="wardrobe-sharing-note">{{accessLabel}}{{!isOwner&&profile.ownerName?` · 所有者：${profile.ownerName}`:''}}<br v-if="profile.sharing?.familyName"/>{{profile.sharing?.familyName?`共享家庭：${profile.sharing.familyName}`:''}}</p><button v-if="profile&&isOwner" class="secondary-action" type="button" aria-label="编辑衣橱档案" @click="managingProfiles=false;openEditor('profiles',profile)"><Pencil :size="15"/>编辑与共享 · {{profile.name}}</button><button class="secondary-action" type="button" aria-label="新增衣橱档案" @click="managingProfiles=false;openEditor('profiles')"><Plus :size="15"/>新增衣橱档案</button></div>
  </ModalFrame>

  <ModalFrame :open="!!editor" :busy="busy" :title="`${readOnlyEditor?'查看':editing?'编辑':'新增'}${editor==='profiles'?'衣橱档案':tabLabels[editor||'items']}`" :description="editor==='profiles'?'仅设置此档案的可见范围与协作权限':readOnlyEditor?'家人共享 · 仅可查看':'照片可稍后补充，资料保存在当前衣橱'" panel-class="settings-dialog wardrobe-editor" @close="closeEditor">
   <form class="wardrobe-editor-form" @submit.prevent="save"><div class="wardrobe-editor-body">
    <p v-if="editorError" role="alert" class="form-error">{{editorError}}</p>
    <div class="wardrobe-name-row" :class="{'with-style':editor==='items'}">
    <label class="field"><span>{{editor==='profiles'?'档案名称':editor==='brands'?'品牌名称':editor==='outfits'?'搭配名称':'衣物名称'}} <em>*</em></span><input v-model.trim="form.name" required maxlength="80" :disabled="busy||readOnlyEditor" :aria-label="editor==='profiles'?'衣橱档案名称':editor==='brands'?'衣橱品牌名称':editor==='outfits'?'搭配名称':'衣物名称'" :placeholder="editor==='profiles'?'例如：我的衣橱、孩子的衣橱':editor==='brands'?'例如：优衣库':editor==='outfits'?'例如：周末轻松出门':'例如：米色针织开衫'"/></label>
    <div v-if="editor==='profiles'||editor==='items'" class="field"><span>衣物风格</span><FormSelect v-model="form.gender" :disabled="busy||readOnlyEditor" aria-label="衣物风格" :options="wardrobeGenders.map(item=>({...item}))"/></div>
    </div>
    <section v-if="editor==='profiles'" class="wardrobe-sharing-settings" aria-label="档案共享设置">
     <strong>谁可以使用此档案</strong>
     <div class="wardrobe-sharing-modes" role="radiogroup" aria-label="衣橱共享方式"><label v-for="option in sharingOptions" :key="option.value"><input v-model="sharingMode" type="radio" :value="option.value" :disabled="busy"/><span><strong>{{option.label}}</strong><small>{{option.description}}</small></span></label></div>
     <div v-if="sharingMode!=='private'" class="field"><span>共享给家庭 <em>*</em></span><FormSelect v-model="sharingFamilyId" :disabled="busy" aria-label="共享家庭" :options="families.map(family=>({value:family.id,label:family.name}))" placeholder="选择一个已加入的家庭"/><small v-if="!families.length">请先加入家庭，再设置共享。</small><small>家庭现有及后续加入的成员均可使用；退出家庭后失去访问权限。仅所有者可修改共享、删除档案。</small></div>
    </section>
    <template v-if="editor==='items'">
     <div class="wardrobe-form-row"><div class="field"><span>主分类</span><FormSelect :model-value="currentParent" :disabled="busy||readOnlyEditor" aria-label="衣物主分类" :options="wardrobeCategories.map(item=>({value:item.key,label:item.name}))" @update:model-value="form.categoryKey=wardrobeCategories.find(item=>item.key===$event)?.children[0].key||'other-clothing'"/></div><div class="field"><span>子分类</span><FormSelect v-model="form.categoryKey" :disabled="busy||readOnlyEditor" aria-label="衣物子分类" :options="childCategories.map(item=>({value:item.key,label:item.name}))"/></div></div>
     <div class="field wardrobe-brand-field"><span>品牌 <small>可选</small></span><div class="wardrobe-brand-choice"><button type="button" class="secondary-action" :disabled="busy||readOnlyEditor" @click="picker='brands'">{{selectedBrand?.name||'选择已有品牌'}}</button><button v-if="selectedBrand" class="icon-button" type="button" :disabled="busy||readOnlyEditor" aria-label="清除衣物品牌" @click="selectedBrand=null"><X :size="14"/></button><small v-else>可在品牌页先添加品牌与 Logo</small></div></div>
     <div class="wardrobe-form-row"><label class="field"><span>价格（元） <small>可选</small></span><input v-model="form.price" inputmode="decimal" pattern="[0-9]{1,9}(\.[0-9]{1,2})?" aria-label="衣物价格" placeholder="0.00" :disabled="busy||readOnlyEditor"/></label><label class="field"><span>尺码 <small>可选</small></span><input v-model.trim="form.size" maxlength="40" aria-label="衣物尺码" placeholder="例如：M / 38" :disabled="busy||readOnlyEditor"/></label></div>
    </template>
    <div v-if="editor==='items'||editor==='outfits'" class="field"><span>适用季节 <em>*</em><small>可多选</small></span><div class="wardrobe-season-choices" role="group" aria-label="适用季节"><button v-for="item in wardrobeSeasons" :key="item.value" type="button" :aria-pressed="form.seasons.includes(item.value)" :disabled="busy||readOnlyEditor" @click="toggleSeason(item.value)"><Check v-if="form.seasons.includes(item.value)" :size="12"/>{{item.label}}</button><button type="button" :disabled="busy||readOnlyEditor" @click="form.seasons=wardrobeSeasons.map(item=>item.value)">四季</button></div></div>
    <template v-if="editor==='outfits'"><div class="field"><span>搭配衣物 <em>*</em></span><button type="button" class="secondary-action" :disabled="busy||readOnlyEditor" @click="picker='items'"><Plus :size="14"/>选择衣物（{{selectedItems.length}} / 20）</button></div><div class="wardrobe-selected-items"><article v-for="item in selectedItems" :key="item.id"><img v-if="item.hasImage" :src="itemImage(item)" alt=""/><Shirt v-else :size="22"/><div><strong>{{item.name}}</strong><small>{{[item.brandName,item.size].filter(Boolean).join(' · ')}} · {{wardrobeMoney(item.priceCents)}}</small></div><button class="icon-button" type="button" :disabled="busy||readOnlyEditor" :aria-label="`从搭配移除 ${item.name}`" @click="selectedItems=selectedItems.filter(row=>row.id!==item.id)"><X :size="14"/></button></article></div></template>
    <div v-if="editor==='brands'||editor==='items'" class="wardrobe-image-editor"><span class="wardrobe-editor-thumb"><img v-if="editorImage" :src="editorImage" alt="衣橱图片预览"/><Camera v-else :size="24"/></span><div><ImageSourcePicker :key="[ownerId,profileId,editor,editing?.id].join(':')" :disabled="busy||readOnlyEditor" :limit="editor==='brands'?2:8" accept="image/jpeg,image/png" @photo="stageImage" v-slot="{open: pickSource}"><label class="secondary-action"><Camera :size="14"/>{{editorImage?'更换图片':editor==='brands'?'上传品牌 Logo':'添加衣物照片'}}<input type="file" @click="pickSource" accept="image/jpeg,image/png" :aria-label="editor==='brands'?'选择品牌 Logo':'选择衣物照片'" :disabled="busy||readOnlyEditor" @change="chooseImage"/></label></ImageSourcePicker><button v-if="editorImage" type="button" class="wardrobe-inline-action" :disabled="busy||readOnlyEditor" @click="imageFile=null;removeImage=Boolean(editing&&'hasImage' in editing&&editing.hasImage)">移除图片</button><small>可选 · JPG / PNG · 最大 {{editor==='brands'?2:8}} MB<br/>保存时自动压缩</small></div></div>
    <template v-if="editor==='items'"><div v-if="families.length>1" class="field"><span>位置所属家庭 <small>可选</small></span><FormSelect :model-value="editorLocationFamilyId||defaultLocationFamilyId" aria-label="衣物位置所属家庭" :disabled="busy||readOnlyEditor" :options="families.map(family=>({value:family.id,label:family.name}))" @update:model-value="changeEditorLocationFamily"/></div><div v-if="families.length" class="field"><span>存放位置 <small>可选</small></span><LocationTreePicker v-model="form.locationId" aria-label="衣物存放位置" empty-label="不关联位置" :disabled="busy||readOnlyEditor" :locations="editorLocations"/><small v-if="form.locationId&&!editorLocations.some(location=>location.id===form.locationId)">当前关联位置不可访问，保存时保留原关联。</small></div><label class="field"><span>存放补充说明 <small>可选</small></span><input v-model.trim="form.storageNote" maxlength="200" placeholder="例如：第二层左侧" :disabled="busy||readOnlyEditor"/></label><label class="field"><span>自定义标签 <small>可选，用逗号分隔</small></span><input v-model="form.tags" maxlength="300" placeholder="例如：通勤，休闲，旅行" :disabled="busy||readOnlyEditor"/></label></template>
    <label v-if="editor==='items'||editor==='outfits'" class="field"><span>备注 <small>可选</small></span><textarea v-model.trim="form.notes" rows="2" maxlength="2000" :disabled="busy||readOnlyEditor"/></label>
    <button v-if="editor==='profiles'&&editing" type="button" class="wardrobe-delete-profile" :disabled="busy||readOnlyEditor" @click="remove('profiles',editing)"><Trash2 :size="14"/>删除此档案及其全部衣橱数据</button>
   </div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="closeEditor">{{readOnlyEditor?'关闭':'取消'}}</button><button v-if="!readOnlyEditor" class="primary-button" type="submit" :disabled="busy||!!picker">{{busy?'正在保存':'保存'}}</button></footer></form>
  </ModalFrame>
  <WardrobePicker :open="!!picker" :profile-id="profileId" :resource="picker||'items'" :selected-ids="picker==='brands'?(selectedBrand?[selectedBrand.id]:[]):selectedItems.map(item=>item.id)" @pick="pickEntry" @close="picker=null"/>
  <ModalFrame :open="!!imageView" :title="imageView?.name||'衣橱照片'" panel-class="storage-photo-viewer" nested @close="imageView=null"><div class="storage-photo-viewer-body"><p v-if="imageError" class="form-error" role="alert">图片暂时无法加载，请关闭后重试。</p><img v-else-if="imageView" :src="imageView.url" :alt="imageView.name" @error="imageError=true"/></div></ModalFrame>
 </section>
</template>
<style scoped>
.wardrobe-sharing-note{margin:0;font-size:12px;line-height:1.7;color:var(--muted);overflow-wrap:anywhere}
.wardrobe-page :is(.wardrobe-person>.form-select,.wardrobe-filters .form-select,.wardrobe-filters .location-tree-picker,.wardrobe-filter-toggle,.wardrobe-tabs button,.wardrobe-category-filter button,.wardrobe-sort){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}
.wardrobe-page :deep(.form-select-trigger){height:36px;min-height:36px;box-sizing:border-box}
@media(max-width:760px){.wardrobe-page :deep(.form-select-trigger){height:34px;min-height:34px}}
.wardrobe-page .wardrobe-filters .location-tree-picker :deep(.location-tree-trigger){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}
.wardrobe-page .wardrobe-sort :deep(.form-select-trigger){height:calc(var(--filter-control-height) - 2px);min-height:calc(var(--filter-control-height) - 2px)}
.wardrobe-page .wardrobe-sort :deep(.sort-direction){height:calc(var(--filter-control-height) - 2px)}
.wardrobe-page .wardrobe-tools-shell :deep(.list-tools){margin-bottom:6px}
.wardrobe-page .wardrobe-tools-shell :deep(button){height:30px;min-height:30px}
.wardrobe-summary{flex:1;min-width:0;min-height:18px}.wardrobe-tools-shell{display:contents}.is-placeholder{visibility:hidden;pointer-events:none}
.wardrobe-access-label{color:var(--green)}
.wardrobe-sharing-settings{display:grid;gap:10px;padding-top:12px;border-top:1px solid var(--line)}
.wardrobe-sharing-settings>strong{font-size:12px;font-weight:550}
.wardrobe-sharing-modes{display:grid;gap:7px}
.wardrobe-sharing-modes>label{display:flex;align-items:center;gap:9px;border:1px solid var(--line);border-radius:8px;padding:9px 10px;cursor:pointer}
.wardrobe-sharing-modes>label:has(input:checked){border-color:var(--green);background:var(--green-soft)}
.wardrobe-sharing-modes input{margin:0;accent-color:var(--green);width:15px;height:15px;flex:none}
.wardrobe-sharing-modes span{display:grid;gap:3px;min-width:0}
.wardrobe-sharing-modes strong{font-size:12px;font-weight:550}
.wardrobe-sharing-modes small,.wardrobe-sharing-settings .field>small{font-size:var(--type-caption);color:var(--muted);line-height:1.6}

.wardrobe-page{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}.wardrobe-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.wardrobe-person{display:flex;align-items:center;gap:7px;min-width:0;max-width:420px;flex:1}.wardrobe-person>.form-select{flex:0 1 auto;width:max-content;min-width:0;max-width:min(280px,100%)}.wardrobe-manage,.wardrobe-filter-toggle{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex-shrink:0;min-height:32px;border:0;padding:4px 8px;background:transparent;color:var(--muted);font:inherit;font-size:var(--type-caption);cursor:pointer;border-radius:6px}.wardrobe-manage:hover,.wardrobe-filter-toggle:hover{background:var(--surface-soft);color:var(--text)}.wardrobe-filter-toggle[aria-expanded=true],.wardrobe-filter-toggle.is-active{color:var(--green);background:var(--green-soft)}.wardrobe-filter-toggle>span{font-size:var(--type-caption)}.wardrobe-create{display:inline-flex;align-items:center;gap:5px;flex-shrink:0}.wardrobe-summary{display:flex;align-items:center;flex-wrap:wrap;gap:4px 0;font-size:var(--type-caption);line-height:1.6;color:var(--muted);margin-top:-6px}.wardrobe-summary>span+span::before{content:'·';margin-inline:8px;color:var(--line)}.wardrobe-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-items:center}.wardrobe-browse-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}.wardrobe-list-actions{display:flex;align-items:center;gap:6px}.wardrobe-tabs{display:flex;gap:18px;min-width:0}.wardrobe-tabs button{display:flex;align-items:center;justify-content:center;min-height:34px;border:0;border-bottom:2px solid transparent;border-radius:0;padding:4px 0;background:transparent;color:var(--muted);font-size:12px;cursor:pointer}.wardrobe-tabs button[aria-selected=true]{color:var(--green);border-bottom-color:var(--green);font-weight:600}.wardrobe-filters{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,215px));gap:10px;padding:10px 12px;background:var(--surface-soft);border-radius:8px}.wardrobe-filters .field{gap:4px}.wardrobe-filters .field>span{font-size:var(--type-caption)}.wardrobe-profile-actions{display:grid;gap:8px;padding:12px 16px 16px}.wardrobe-profile-actions>button{justify-content:flex-start;text-align:left;min-height:40px;overflow-wrap:anywhere}.wardrobe-category-scroll{position:relative;min-width:0}.wardrobe-category-filter{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.wardrobe-category-filter button{min-height:28px;padding:3px 9px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--muted);font-size:var(--type-caption);cursor:pointer}.wardrobe-category-filter button[aria-pressed=true]{border-color:var(--green);background:var(--green-soft);color:var(--green)}.wardrobe-brand-filter{display:flex;align-items:center;gap:6px;font-size:var(--type-caption);color:var(--green)}.wardrobe-brand-filter button{display:grid;place-items:center;border:0;border-radius:5px;padding:4px;background:var(--green-soft);color:var(--green);cursor:pointer}.wardrobe-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:12px;align-items:stretch}.wardrobe-card{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.wardrobe-cover{display:grid;place-items:center;width:100%;height:210px;padding:10px;border:0;background:var(--surface-soft);cursor:zoom-in}.wardrobe-cover,.wardrobe-brand-logo{grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr);overflow:hidden}.wardrobe-cover img{display:block;width:100%;height:100%;object-fit:contain}.wardrobe-placeholder{grid-template-rows:auto auto;cursor:default;align-content:center;gap:8px;color:var(--muted)}.wardrobe-placeholder small{font-size:var(--type-caption)}.wardrobe-card-copy{display:flex;flex:1;flex-direction:column;padding:12px;min-width:0}.wardrobe-card-top{display:flex;align-items:center;justify-content:space-between;gap:7px;color:var(--muted);font-size:var(--type-caption);line-height:1.7;flex-wrap:wrap}.wardrobe-card-top small{font-size:var(--type-caption)}.wardrobe-card-copy h3{font-size:14px;font-weight:600;line-height:1.6;margin:5px 0;overflow-wrap:anywhere}.wardrobe-card-copy p{font-size:var(--type-caption);line-height:1.7;color:var(--muted);margin:3px 0;overflow-wrap:anywhere}.wardrobe-item-meta{display:flex;align-items:center;gap:6px;min-width:0;margin:3px 0;font-size:var(--type-caption);color:var(--muted);line-height:1.7}.wardrobe-item-meta>span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wardrobe-item-meta>small{max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;font-size:var(--type-caption);line-height:1.5;padding:2px 6px;border-radius:5px;background:var(--surface-soft);color:var(--text)}.wardrobe-card-copy h3,.wardrobe-storage,.wardrobe-outfit-note{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.wardrobe-price.is-missing{color:var(--muted);font-weight:400}.wardrobe-price{display:block;font-size:13px;font-weight:550;margin:7px 0;color:var(--text)}.wardrobe-tags{display:flex;align-items:center;gap:4px;margin:5px 0 8px}.wardrobe-tags span{font-size:var(--type-caption);padding:2px 5px;border-radius:4px;background:var(--surface-soft);color:var(--muted);overflow-wrap:anywhere}.wardrobe-card footer{display:flex;align-items:center;gap:4px;margin-top:auto;border-top:1px solid var(--line);padding-top:7px;min-width:0}.wardrobe-card footer>small{font-size:var(--type-caption);color:var(--muted);flex:1;min-width:0}.wardrobe-card footer>.secondary-action{margin-right:auto;font-size:var(--type-caption)}.wardrobe-danger:hover{color:var(--red)}.wardrobe-collage{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:4px;width:100%;height:210px;border:0;background:var(--surface-soft);padding:8px;cursor:pointer}.wardrobe-collage>span{display:grid;place-items:center;min-height:0;background:var(--surface);border-radius:6px;overflow:hidden;color:var(--muted)}.wardrobe-collage img{width:100%;height:100%;object-fit:contain}.wardrobe-brand-logo{display:grid;place-items:center;width:100%;height:115px;border:0;padding:16px;background:var(--surface-soft);color:var(--muted)}button.wardrobe-brand-logo{cursor:zoom-in}.wardrobe-brand-logo img{display:block;min-height:0;min-width:0;width:100%;height:100%;object-fit:contain}.wardrobe-brand-name{display:block;width:100%;border:0;background:transparent;color:var(--text);font-size:14px;font-weight:600;text-align:left;padding:0;overflow-wrap:anywhere;cursor:pointer}.wardrobe-list-body{position:relative}.wardrobe-list-body.is-empty{min-height:240px}.wardrobe-empty{display:grid;align-content:center;justify-items:center;gap:9px;box-sizing:border-box;height:240px;margin:0;padding:40px 14px;border:1px dashed var(--line);border-radius:12px;background:var(--surface);text-align:center;color:var(--muted);font-size:12px}.wardrobe-empty strong{font-size:14px;font-weight:550;color:var(--text)}.wardrobe-empty>span{font-size:var(--type-caption);line-height:1.8}.wardrobe-editor-form{flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden}.wardrobe-editor-body{display:grid;gap:14px;overflow:auto;padding:18px;min-height:0}.wardrobe-name-row{display:contents}.wardrobe-form-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wardrobe-brand-choice{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.wardrobe-brand-choice small{font-size:var(--type-caption);color:var(--muted)}.wardrobe-season-choices{display:flex;flex-wrap:wrap;gap:6px}.wardrobe-season-choices button{display:flex;align-items:center;gap:4px;min-height:30px;padding:3px 9px;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:var(--muted);font:inherit;font-size:var(--type-caption);cursor:pointer}.wardrobe-season-choices button[aria-pressed=true]{background:var(--green-soft);border-color:var(--green);color:var(--green)}.wardrobe-image-editor{display:flex;gap:12px;align-items:center;padding:12px;background:var(--surface-soft);border-radius:9px}.wardrobe-editor-thumb{display:grid;place-items:center;width:80px;height:80px;flex-shrink:0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--surface);color:var(--muted)}.wardrobe-editor-thumb img{width:100%;height:100%;object-fit:contain}.wardrobe-image-editor>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.wardrobe-image-editor label{position:relative;display:inline-flex;align-items:center;gap:5px;cursor:pointer}.wardrobe-image-editor label:focus-within{outline:2px solid var(--green);outline-offset:2px}.wardrobe-image-editor input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip-path:inset(50%)}.wardrobe-image-editor small{flex-basis:100%;font-size:var(--type-caption);line-height:1.7;color:var(--muted)}.wardrobe-inline-action{border:0;padding:4px;background:transparent;color:var(--muted);font:inherit;font-size:var(--type-caption);cursor:pointer}.wardrobe-selected-items{display:grid;gap:6px}.wardrobe-selected-items>article{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:8px;padding:8px;color:var(--muted)}.wardrobe-selected-items>article>img{width:40px;height:40px;object-fit:contain;flex-shrink:0}.wardrobe-selected-items>article>div{display:grid;gap:4px;flex:1;min-width:0;overflow-wrap:anywhere}.wardrobe-selected-items strong{font-size:12px;color:var(--text);font-weight:550}.wardrobe-selected-items small{font-size:var(--type-caption)}.wardrobe-delete-profile{display:flex;align-items:center;gap:6px;border:0;background:var(--red-soft);color:var(--red);border-radius:8px;padding:10px;font-size:var(--type-caption);line-height:1.6;cursor:pointer}.wardrobe-editor-form .modal-footer{flex-shrink:0;margin-top:0;padding:8px 18px;gap:8px;border-top:1px solid var(--line);display:flex;justify-content:flex-end}
@media(max-width:760px){.wardrobe-page{--settings-control-height:32px;gap:8px}.wardrobe-toolbar{gap:10px;flex-wrap:nowrap}.wardrobe-person{max-width:calc(100% - 72px);flex:0 1 auto;gap:4px}.wardrobe-person>.form-select{max-width:200px}.wardrobe-create-kind{display:none}.wardrobe-toolbar .wardrobe-create{min-height:32px;padding:6px 10px;gap:3px;white-space:nowrap}.wardrobe-toolbar :deep(.form-select-trigger){padding-inline:8px}.wardrobe-manage{padding-inline:5px;gap:3px}.wardrobe-summary{font-size:var(--type-caption);margin-top:-3px}.wardrobe-summary>span+span::before{margin-inline:6px}.wardrobe-controls{gap:7px}.wardrobe-browse-row{gap:6px}.wardrobe-list-actions{gap:4px}.wardrobe-tabs{gap:14px}.wardrobe-tabs button{min-height:30px;font-size:12px}.wardrobe-filters{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:9px 10px}.wardrobe-filters :deep(.form-select-trigger){padding-inline:7px;gap:3px}.wardrobe-category-scroll::before,.wardrobe-category-scroll::after{content:'';position:absolute;inset:0 0 0 auto;width:22px;background:linear-gradient(to right,transparent,var(--bg));opacity:0;pointer-events:none;transition:opacity 120ms ease}.wardrobe-category-scroll::before{inset:0 auto 0 0;background:linear-gradient(to left,transparent,var(--bg))}.wardrobe-category-scroll.has-previous::before,.wardrobe-category-scroll.has-more::after{opacity:1}.wardrobe-category-filter{flex-wrap:nowrap;overflow:auto;scrollbar-width:none;max-width:100%;padding-bottom:0}.wardrobe-category-filter::-webkit-scrollbar{display:none}.wardrobe-category-filter button{flex-shrink:0;min-height:26px;font-size:var(--type-caption);padding:3px 8px}.wardrobe-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.wardrobe-cover,.wardrobe-collage{height:auto;aspect-ratio:4/3;padding:6px}.wardrobe-card{border-radius:10px}.wardrobe-card-copy{padding:9px}.wardrobe-card-top,.wardrobe-card-top small{font-size:var(--type-caption)}.wardrobe-card-copy p,.wardrobe-item-meta{font-size:var(--type-caption)}.wardrobe-card footer{gap:3px;flex-wrap:nowrap;padding-top:6px}.wardrobe-card footer>small{flex:1;font-size:var(--type-caption);line-height:1.5;overflow-wrap:anywhere}.wardrobe-card footer>.secondary-action{min-height:40px;padding:3px 5px;font-size:var(--type-caption)}.wardrobe-brand-logo{height:90px;padding:12px}.wardrobe-brand-name{font-size:13px}.wardrobe-editor-body{padding:12px;gap:10px}.wardrobe-editor-body .field{gap:4px}.wardrobe-editor-body .field>span{font-size:var(--type-caption)}.wardrobe-name-row.with-style{display:grid;grid-template-columns:minmax(0,1fr) 124px;gap:10px}.wardrobe-form-row{gap:10px}.wardrobe-editor-body .wardrobe-brand-field{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px}.wardrobe-brand-choice{flex-wrap:nowrap;min-width:0}.wardrobe-brand-choice>small{display:none}.wardrobe-brand-choice>.secondary-action{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;justify-content:flex-start}.wardrobe-editor-form .modal-footer{padding:6px 14px max(6px,var(--keyboard-bottom))}.wardrobe-editor-thumb{width:56px;height:56px}.wardrobe-image-editor{padding:8px;gap:10px}.wardrobe-season-choices{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}.wardrobe-season-choices button{min-width:0;justify-content:center;white-space:nowrap;padding:4px}.wardrobe-season-choices button>svg{display:none}}

@media(min-width:761px){
 .wardrobe-toolbar{display:grid;grid-template-columns:minmax(0,320px) minmax(0,1fr) max-content;gap:12px}
 .wardrobe-person{max-width:100%;min-width:0}
 .wardrobe-toolbar>.wardrobe-summary{margin:0;justify-content:flex-end;min-width:0}
 .wardrobe-toolbar>.wardrobe-create{grid-column:3}
}
@media(max-width:760px){
 .wardrobe-toolbar{flex-wrap:wrap;row-gap:8px}
 .wardrobe-toolbar>.wardrobe-summary{order:3;flex-basis:100%;margin-top:-3px}
 .wardrobe-toolbar>.wardrobe-create{margin-left:auto}
}

@media(min-width:761px){
 .wardrobe-control-group .wardrobe-controls{flex:1 1 auto}
 .wardrobe-control-group .wardrobe-category-scroll,.wardrobe-control-group .wardrobe-brand-filter{order:3;flex-basis:100%}
 .wardrobe-control-group .wardrobe-filters .field>.form-select{width:126px}
 .wardrobe-list-actions>.wardrobe-filter-toggle{display:none}
 .wardrobe-list-actions>.wardrobe-filters{display:flex;align-items:center;gap:12px;padding:0;background:transparent}
 .wardrobe-filters .field{display:flex;align-items:center;gap:6px}
 .wardrobe-filters .field>span{white-space:nowrap}
 .wardrobe-filters .field>.form-select{width:112px;min-width:0}
 .wardrobe-filters :deep(.form-select-trigger){height:30px;min-height:30px;font-size:12px;padding:3px 8px}
 .wardrobe-browse-row{flex-wrap:wrap}
 .wardrobe-list-actions{margin-left:auto;flex-wrap:wrap;justify-content:flex-end}
}
@media(max-width:760px){
 .wardrobe-browse-row{flex-wrap:wrap}
 .wardrobe-list-actions{display:contents}
 .wardrobe-filter-toggle{margin-left:auto;order:1}
 .wardrobe-list-actions>.sort-control{order:2;margin-left:0}
 .wardrobe-list-actions>.wardrobe-filters{order:3;flex-basis:100%}
 .wardrobe-browse-row:not(:has(.wardrobe-filter-toggle))>.wardrobe-tabs{margin-right:auto}
}

@media(min-width:761px) and (max-width:900px){
 .wardrobe-control-group .wardrobe-controls,.wardrobe-control-group .wardrobe-browse-row{display:contents}
 .wardrobe-control-group .wardrobe-list-actions{order:3;max-width:100%;margin-left:0}
 .wardrobe-control-group .wardrobe-tabs{margin-right:auto}
}
@media(min-width:761px) and (max-width:1100px){
 .wardrobe-toolbar{display:flex;flex-wrap:wrap;gap:6px}
 .wardrobe-filters .field>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .wardrobe-toolbar>.wardrobe-summary{order:3;flex-basis:100%;justify-content:flex-start;margin:0}
 .wardrobe-toolbar>.wardrobe-summary>span{white-space:nowrap}
 .wardrobe-page{gap:9px}
 .wardrobe-category-filter{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}
 .wardrobe-category-filter button{flex:none}
}
@media(max-width:760px){
 .wardrobe-page{gap:4px}
 .wardrobe-tabs{gap:2px}
 .wardrobe-tabs button{border:0;border-radius:7px;padding:0 8px;min-height:34px;font-size:var(--type-label)}
 .wardrobe-tabs button[aria-selected=true]{background:var(--green-soft)}
 .wardrobe-browse-row{gap:4px}
 .wardrobe-filter-toggle{padding-inline:4px;min-height:34px;gap:3px}
 .wardrobe-list-actions>.wardrobe-filters{padding:0;background:transparent;gap:6px}
 .wardrobe-filters .field>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .wardrobe-filters :deep(.form-select-trigger){min-height:36px}
 .wardrobe-applied{justify-self:start;border:0;background:var(--green-soft);color:var(--green);padding:6px 10px;border-radius:7px;font-size:var(--type-caption)}
 .wardrobe-category-filter button{min-height:30px;border-color:transparent;background:transparent}
 .wardrobe-category-filter button[aria-pressed=true]{border-color:var(--line-strong);background:var(--surface);color:var(--text);font-weight:600}
}
@media(max-width:360px){.wardrobe-tabs button{padding-inline:6px}}


.wardrobe-title {
 display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;
 width:100%;padding:0;border:0;background:none;text-align:left;color:inherit;
 font:inherit;line-height:1.4;overflow-wrap:anywhere;cursor:pointer;
}
.wardrobe-title:hover {color:var(--green)}
.wardrobe-title:focus-visible {outline:2px solid var(--green);outline-offset:-2px}
.wardrobe-tags span,.wardrobe-card-copy .wardrobe-storage {
 display:block;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;
}
.wardrobe-tags small {flex:none;color:var(--muted);font-size:var(--type-caption)}
.wardrobe-collage > span:only-child {grid-area:1 / 1 / 3 / 3}
.wardrobe-collage > span:first-child:nth-last-child(2),
.wardrobe-collage > span:nth-child(2):last-child,
.wardrobe-collage > span:first-child:nth-last-child(3) {grid-row:span 2}
.wardrobe-card-copy .wardrobe-price {font-variant-numeric:tabular-nums}
.wardrobe-card-copy .wardrobe-brand-name {
 display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;
 overflow:hidden;font-size:14px;line-height:1.4;overflow-wrap:anywhere;
}
</style>

<style>
.wardrobe-editor{display:flex;flex-direction:column;overflow:hidden}.wardrobe-editor>.modal-header{flex-shrink:0}
@media(max-width:760px){.modal.wardrobe-editor{--settings-control-height:34px}.wardrobe-editor>.modal-header{padding:10px 12px}.wardrobe-editor>.modal-header h2{font-size:16px}.wardrobe-editor>.modal-header p{font-size:var(--type-caption);line-height:1.5}}
</style>
