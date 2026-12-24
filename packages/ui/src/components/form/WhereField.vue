<script setup lang="ts">
import {computed,ref} from 'vue';
import {request} from '../../utils/api';
import LocationTreePicker from './LocationTreePicker.vue';
import StoragePlacePhoto from '../StoragePlacePhoto.vue';
import type {LocationNode} from '../../utils/location-tree';

const props=withDefaults(defineProps<{locations:LocationNode[];locationId:string;placeId:string;lockLocation?:boolean;label?:string}>(),{lockLocation:false,label:'放在哪里'});
const emit=defineEmits<{'update:locationId':[value:string];'update:placeId':[value:string];created:[]}>();
const creating=ref(false),name=ref(''),saving=ref(false),error=ref('');
const selected=computed(()=>props.locations.find(node=>node.id===props.locationId));
function choose(id:string){emit('update:locationId',id);emit('update:placeId','');error.value='';}
async function create(){
 if(!name.value.trim()||!selected.value||saving.value)return;
 saving.value=true;error.value='';
 try{const result=await request<{storagePlaceId:string}>(`locations/${selected.value.id}/storage-places`,{method:'POST',body:JSON.stringify({name:name.value.trim()})});choose(result.storagePlaceId);name.value='';creating.value=false;emit('created');}
 catch(err){error.value=err instanceof Error?err.message:'创建位置失败';}
 finally{saving.value=false;}
}
</script>

<template>
 <div class="field span-2">
  <span>{{label}}</span>
  <div class="where-selected-place">
   <LocationTreePicker :model-value="locationId" :locations="locations" aria-label="存放位置" :disabled="saving" @update:model-value="choose"/>
   <StoragePlacePhoto v-if="selected?.hasPhoto" :place="{...selected,name:selected.nodeName||selected.name.split(' / ').at(-1)||selected.name}" :description="selected.name.split(' / ').slice(0,-1).join(' / ')" :size="36"/>
  </div>
  <button v-if="selected" type="button" class="choice-more" @click="creating=!creating">{{creating?'取消新建':'在所选位置下新增位置'}}</button>
  <div v-if="creating" class="inline-place-creator">
   <input v-model.trim="name" maxlength="50" placeholder="例如：餐边柜、左上柜" aria-label="新位置名称" :disabled="saving" @keydown.enter.prevent="create"/>
   <button type="button" class="quick-action-btn finish" :disabled="saving||!name" @click="create">{{saving?'保存中':'保存'}}</button>
  </div>
  <small v-if="error" class="inline-field-error">{{error}}</small>
 </div>
</template>

<style scoped>
.where-selected-place{display:flex;gap:8px;align-items:center;min-width:0}.where-selected-place>.location-tree-picker{flex:1;min-width:0}
</style>
