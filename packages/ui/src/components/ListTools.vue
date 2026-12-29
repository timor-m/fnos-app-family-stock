<script setup lang="ts">
import { computed,ref,watch } from 'vue';
import { Layers, Bookmark, ListChecks, Rows3, LayoutGrid, Trash2 } from '@lucide/vue';
import {readFilterPreference} from '../utils/filter-preferences';
import {useConfirm} from '../composables/useConfirm';
import {useToast} from '../composables/useToast';
import {request} from '../utils/api';
import {wardrobeCategories,wardrobeCategory,type WardrobeEntry} from '../../../shared/wardrobe';
import type {AssetEntry,Location} from '../types/api';
import GroupPicker from './GroupPicker.vue';
import {sourceKey,type PickerItem} from '../../../shared/replenishment';
import ModalFrame from './form/ModalFrame.vue';
import FormSelect from './form/FormSelect.vue';
import LocationTreePicker from './form/LocationTreePicker.vue';

type Filters=Record<string,string>;
type Preset={name:string;filters:Filters};
type Row={product?:PickerItem & {productId:string};id:string;name:string;detail:string;version?:number;unit?:string;quantity?:number;locationId?:string;batchCount?:number};
const props=defineProps<{
  replenishment?:boolean;
  preferenceKey:string;scope:string;filters:Filters;
  mode:'summary'|'transfer'|'clothes'|'none';
  assets?:AssetEntry[];clothes?:WardrobeEntry[];locations?:Location[];pending?:boolean;
}>();
const emit=defineEmits<{replenishment:[];apply:[filters:Filters];changed:[];batches:[]}>();
const dense=defineModel<boolean>('dense',{default:false});
const {askConfirm}=useConfirm(),{showToast}=useToast();
const presets=ref<Preset[]>([]),name=ref(''),panel=ref<'save'|'bulk'|''>('');
const selected=ref<string[]>([]),target=ref(''),place=ref(''),category=ref(''),busy=ref(false),error=ref('');
const storageKey=computed(()=>props.preferenceKey+':tools');
const picking=ref<PickerItem[]>([]);
function close(){if(!busy.value){picking.value=[];panel.value='';error.value='';}}
watch(storageKey,key=>{
  close();
  const saved=readFilterPreference(key);
  dense.value=saved.dense===true;
  presets.value=Array.isArray(saved.presets)?saved.presets.filter(p=>p&&typeof p.name==='string'&&p.filters&&typeof p.filters==='object'&&Object.values(p.filters).every(v=>typeof v==='string')):[];
},{immediate:true});
function persist(next:Preset[],compact=dense.value){
  try{
    localStorage.setItem(storageKey.value,JSON.stringify({dense:compact,presets:next}));
    presets.value=next;
    return true;
  }catch{showToast('浏览器无法保存列表偏好','error');return false;}
}
function toggleDensity(){
  const next=!dense.value;
  dense.value=next;
  persist(presets.value,next);
}
async function save(){
  const title=name.value.trim();
  if(!title)return;
  if(presets.value.some(p=>p.name===title)&&!await askConfirm({title:'覆盖同名方案？',message:title,confirmText:'覆盖'}))return;
  if(persist([{name:title,filters:{...props.filters}},...presets.value.filter(p=>p.name!==title)])){
    close();showToast('筛选方案已保存');
  }
}
async function remove(p:Preset){
  if(await askConfirm({title:'删除筛选方案？',message:p.name,confirmText:'删除',danger:true}))persist(presets.value.filter(item=>item.name!==p.name));
}
const rows=computed<Row[]>(()=>{
  if(action.value==='join'){
    const products=new Map<string,Row>();
    for(const entry of props.assets??[]){
      if(entry.kind==='subscription'||entry.kind==='physical'&&entry.item.trackingMode==='record')continue;
      const item=entry.item,id=sourceKey(item);
      products.set(id,{id,name:item.name,product:item,detail:[item.brand,item.specification,'按'+item.unit+'统计'].filter(Boolean).join(' · ')});
    }
    return [...products.values()];
  }
  const result:Row[]=[];
  if(props.mode==='clothes'){
    for(const item of props.clothes??[])if(item.kind==='item')result.push({id:item.id,name:item.name,version:item.version,
      detail:[wardrobeCategory(item.categoryKey)?.name,item.brandName,item.size,item.storageNote].filter(Boolean).join(' · ')});
  }
  for(const entry of props.assets??[]){
    if(entry.kind!=='physical')continue;
    const item=entry.item;
    if('batchId' in item){
      if(props.mode!=='transfer'||item.categoryKey==='medicine'||item.asset?.managed)continue;
      result.push({id:item.batchId,product:item,name:item.name,quantity:item.quantity,unit:item.unit,locationId:item.locationId,
        detail:[item.locationName,item.storagePlaceName,item.quantity+item.unit,item.expirationDate||item.purchasedAt].filter(Boolean).join(' · ')});
    }else if(props.mode==='summary'&&!item.medicine&&!item.deviceCount&&item.completeProduct){
      result.push({id:item.productId,product:item,name:item.name,unit:item.unit,quantity:item.quantity,batchCount:item.batchCount,
        detail:[item.specification,item.quantity+item.unit,item.batchCount+' 个批次',item.locations.join('、')].filter(Boolean).join(' · ')});
    }
  }
  return result;
});
const snapshot=ref<Row[]>([]);
const choices=computed(()=>snapshot.value.filter(r=>!target.value||r.locationId!==target.value));
const destination=computed(()=>props.locations?.find(l=>l.id===target.value));
const categoryOptions=wardrobeCategories.flatMap(parent=>parent.children.map(c=>({value:c.key,label:parent.name+' · '+c.name})));
const action=ref<'join'|'transfer'|'archive-products'|'archive-clothes'|'classify'>('transfer');
const danger=computed(()=>action.value.startsWith('archive'));
const actionLabel=computed(()=>action.value==='join'?'加入补货分组':danger.value?'移入回收站':action.value==='classify'?'修改分类':'整批转移');
function resetChoices(){
  error.value='';snapshot.value=rows.value;selected.value=[];target.value='';place.value='';category.value='';
}
watch(action,next=>{
  if(panel.value!=='bulk'||props.mode==='clothes')return;
  const keep=new Set(snapshot.value.filter(r=>selected.value.includes(r.id)&&r.product)
    .map(r=>sourceKey(r.product!)));
  resetChoices();
  if(next==='join')selected.value=snapshot.value.filter(r=>keep.has(r.id)).map(r=>r.id);
},{flush:'sync'});
function start(){
  action.value=props.mode==='transfer'?'transfer':props.mode==='clothes'?'classify':'archive-products';
  resetChoices();
  panel.value='bulk';
}
watch(target,()=>{
  place.value='';
  selected.value=selected.value.filter(id=>choices.value.some(row=>row.id===id));
});
watch(()=>props.mode,()=>{if(panel.value==='bulk')close();});
const ready=computed(()=>selected.value.length&&!busy.value&&(action.value==='join'||danger.value||action.value==='transfer'&&target.value||action.value==='classify'&&category.value));
async function commit(){
  if(!ready.value)return;
  const chosen=choices.value.filter(row=>selected.value.includes(row.id));
  const count=chosen.length;
  if(!count)return;
  if(action.value==='join'){picking.value=chosen.map(r=>r.product!);return;}
  const detail=action.value==='transfer'?'全部余量将转移到'+[destination.value?.name,destination.value?.storagePlaces.find(p=>p.id===place.value)?.name].filter(Boolean).join(' · ')
    :action.value==='classify'?'分类将改为'+wardrobeCategory(category.value)?.name
    :action.value==='archive-products'?'所选商品在所有地点的全部批次都会隐藏，可在回收站恢复':'衣物会暂时从搭配中隐藏，可在回收站恢复';
  if(!await askConfirm({title:actionLabel.value+'？',message:'已选 '+count+' 项（'+chosen.slice(0,3).map(r=>r.name).join('、')+(count>3?'等':'')+'）。'+detail+'。',confirmText:actionLabel.value,danger:danger.value}))return;
  busy.value=true;error.value='';
  try{
    await request('list-batch',{method:'POST',body:JSON.stringify({action:action.value,scope:props.scope,
      categoryKey:category.value,toLocationId:target.value,toStoragePlaceId:place.value,
      items:chosen.map(({id,version,quantity,unit,locationId,batchCount})=>({id,version,quantity,unit,locationId,batchCount}))})});
    panel.value='';showToast('已完成'+actionLabel.value+'，共 '+count+' 项');emit('changed');
  }catch(e){error.value=e instanceof Error?e.message:'操作失败，请刷新后重试';}
  finally{busy.value=false;}
}
</script>
<template>
  <div class="list-tools" role="group" aria-label="列表工具">
    <button v-if="replenishment" type="button" title="补货分组" aria-label="补货分组" @click="emit('replenishment')"><Layers :size="15"/><span>补货分组</span></button>
    <button type="button" :title="dense?'卡片':'紧凑'" :aria-pressed="dense" @click="toggleDensity"><LayoutGrid v-if="dense" :size="15"/><Rows3 v-else :size="15"/><span>{{dense?'卡片':'紧凑'}}</span></button>
    <button type="button" title="筛选方案" @click="name='';panel='save'"><Bookmark :size="15"/><span>筛选方案</span><small v-if="presets.length">{{presets.length}}</small></button>
    <button v-if="mode!=='none'" type="button" title="批量管理" :disabled="pending" @click="start"><ListChecks :size="15"/><span>批量管理</span></button>
  </div>
  <ModalFrame :open="panel==='save'" title="筛选方案" description="保存当前筛选和排序，仅在此浏览器使用" panel-class="stock-form-modal" @close="close">
    <form class="stock-modal-form" @submit.prevent="save">
      <div class="stock-modal-content list-panel">
        <div class="preset-add"><input v-model="name" maxlength="24" placeholder="方案名称" aria-label="方案名称" required/>
          <button class="primary-button" :disabled="!name.trim()">保存当前</button></div>
        <p v-if="!presets.length">先在列表中设置筛选和排序，再为方案命名。</p>
        <div v-for="p in presets" :key="p.name" class="preset-row">
          <button type="button" @click="close();emit('apply',p.filters)">{{p.name}}</button>
          <button type="button" :aria-label="`删除方案 ${p.name}`" @click="remove(p)"><Trash2 :size="16"/></button>
        </div>
      </div>
    </form>
  </ModalFrame>
  <ModalFrame :open="panel==='bulk'" :busy="busy" title="批量管理" description="仅列出当前已加载的可操作记录，每次最多 50 项" panel-class="stock-form-modal" @close="close">
    <div class="stock-modal-form">
      <div class="stock-modal-content list-panel">
        <FormSelect v-if="replenishment && (mode==='summary'||mode==='transfer')" v-model="action" aria-label="批量操作" :disabled="busy"
          :options="[mode==='summary'?{value:'archive-products',label:'移入回收站'}:{value:'transfer',label:'整批转移'},{value:'join',label:'加入补货分组'}]"/>
        <p v-if="action==='join'">同一物品、同一单位只需选择一次，将合计家庭内所有地点的库存。</p>
        <template v-else-if="mode==='summary'">
          <button class="secondary-action" type="button" @click="close();emit('batches')">切换到批次明细进行转移</button>
          <p>回收会隐藏整件商品。仅列出涵盖全部在库批次的普通商品，药品、在管设备和混合单位商品除外。</p>
        </template>
        <template v-if="action==='transfer'">
          <p v-if="(locations?.length??0)<2">需要另一个家庭地点才能转移。</p>
          <template v-else>
            <LocationTreePicker v-model="target" aria-label="目标位置" placeholder="选择目标位置" :locations="locations??[]" :disabled="busy"/>
            <FormSelect v-if="destination?.storagePlaces.length" v-model="place" aria-label="目标位置" :disabled="busy"
              :options="[{value:'',label:'不指定具体位置'},...destination.storagePlaces.map(p=>({value:p.id,label:p.name}))]"/>
            <p>转移每批的全部余量。已在目标地点的批次、药品和在管设备不参与。</p>
          </template>
        </template>
        <template v-if="mode==='clothes'">
          <FormSelect v-model="action" aria-label="批量操作" :disabled="busy" :options="[{value:'classify',label:'修改分类'},{value:'archive-clothes',label:'移入回收站'}]"/>
          <FormSelect v-if="action==='classify'" v-model="category" aria-label="衣物分类" placeholder="选择衣物分类" :disabled="busy" :options="categoryOptions"/>
        </template>
        <template v-if="action!=='transfer'||(locations?.length??0)>1">
          <div v-if="choices.length" class="bulk-count"><span>已选 {{selected.length}} / {{choices.length}}</span>
            <button type="button" :disabled="busy" @click="selected=selected.length?[]:choices.slice(0,50).map(r=>r.id)">{{selected.length?'取消选择':choices.length>50?'选前 50 项':'全选已加载'}}</button></div>
          <p v-else>当前没有符合条件的记录。</p>
          <label v-for="row in choices" :key="row.id" class="bulk-row">
            <input type="checkbox" v-model="selected" :value="row.id" :disabled="busy||selected.length>=50&&!selected.includes(row.id)"/>
            <span>{{row.name}}<small>{{row.detail}}</small></span>
          </label>
        </template>
      </div>
      <footer class="modal-footer">
        <p v-if="error" class="form-error" role="alert">{{error}}</p>
        <button type="button" class="cancel-button" :disabled="busy" @click="close">取消</button>
        <button type="button" class="primary-button" :class="{'bulk-danger':danger}" :disabled="!ready" @click="commit">{{actionLabel}}（{{selected.length}}）</button>
      </footer>
    </div>
  </ModalFrame>
  <GroupPicker v-if="picking.length" mode="bulk" :family-id="scope" :items="picking" @close="picking=[]" @changed="close();showToast('已加入补货分组');emit('changed')"/>
</template>
<style scoped>
.list-tools,.preset-add,.preset-row,.bulk-count,.bulk-row{display:flex;align-items:center;gap:8px}
.list-tools{gap:4px;padding:2px 0;justify-content:flex-end;flex-wrap:wrap}
.list-tools button,.bulk-count button,.preset-row button{display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:0 6px;border:0;border-radius:6px;background:none;font-size:var(--type-caption);color:var(--muted);min-height:40px;cursor:pointer}
.list-tools button:is(:hover,[aria-pressed=true]),.bulk-count button,.preset-row button:first-child{color:var(--green);background:var(--green-soft)}
.list-tools small{font-size:inherit;color:var(--green)}
.list-panel{font-size:var(--type-body);overflow-wrap:anywhere}
.list-panel p,.bulk-row small{display:block;color:var(--muted);font-size:var(--type-caption);line-height:1.5;margin:5px 0}
.list-panel>.form-select{margin-bottom:8px}
.preset-add{margin-bottom:14px}
.preset-add input {height:42px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--text);font-size:16px}
.preset-add input,.bulk-row span{min-width:0;flex:1}
.preset-add button{flex:none}
.preset-row,.bulk-count{justify-content:space-between;margin-top:8px}
.preset-row button:first-child{flex:1;justify-content:flex-start;padding:0 10px;text-align:left;font-size:var(--type-body)}
.preset-row button:last-child{width:40px;color:var(--red)}
.bulk-row{cursor:pointer;padding:8px 0;border-bottom:1px solid var(--line)}
.bulk-row input{flex:none;width:18px;height:18px;min-height:0;accent-color:var(--green)}
.modal-footer .bulk-danger{background:var(--danger-button,#a34343);color:white}
</style>
