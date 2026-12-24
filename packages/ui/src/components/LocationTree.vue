<script setup lang="ts" generic="T extends LocationNode">
import {computed,nextTick,ref,watch} from 'vue';
import {Check,ChevronDown,ChevronRight,Folder,FolderOpen,MapPin,Search} from '@lucide/vue';
import StoragePlacePhoto from './StoragePlacePhoto.vue';
import {orderedLocations,type LocationNode} from '../utils/location-tree';

const props=withDefaults(defineProps<{
 locations:T[];
 modelValue?:string;
 label?:string;
 emptyLabel?:string;
 disabledIds?:string[];
}>(),{modelValue:'',label:'位置树'});
const emit=defineEmits<{'update:modelValue':[id:string]}>();
const search=ref(''),collapsed=ref(new Set<string>()),focusId=ref(props.modelValue),tree=ref<HTMLElement|null>(null);
let initialized=false;
const ordered=computed(()=>orderedLocations(props.locations));
const byId=computed(()=>new Map(props.locations.map(node=>[node.id,node])));
const parents=computed(()=>new Set(props.locations.map(node=>node.parentId).filter(Boolean)));
const disabled=computed(()=>new Set(props.disabledIds||[]));
function labelOf(node:LocationNode){return node.nodeName||node.name.split(' / ').at(-1)||node.name;}
function reveal(id:string){
 const next=new Set(collapsed.value),seen=new Set<string>();let parent=byId.value.get(id)?.parentId;
 while(parent&&!seen.has(parent)){seen.add(parent);next.delete(parent);parent=byId.value.get(parent)?.parentId;}
 collapsed.value=next;
}
watch(()=>props.locations,()=>{
 if(!initialized&&props.locations.length){collapsed.value=new Set(ordered.value.filter(row=>row.depth>0&&parents.value.has(row.location.id)).map(row=>row.location.id));initialized=true;}
 reveal(props.modelValue);
},{immediate:true});
watch(()=>props.modelValue,id=>{focusId.value=id;reveal(id);});
const rows=computed(()=>{
 const query=search.value.trim().toLocaleLowerCase(),included=new Set<string>();
 if(query)for(const {location} of ordered.value){
  if(!location.name.toLocaleLowerCase().includes(query)&&!labelOf(location).toLocaleLowerCase().includes(query))continue;
  let current:LocationNode|undefined=location;const seen=new Set<string>();
  while(current&&!seen.has(current.id)){seen.add(current.id);included.add(current.id);current=current.parentId?byId.value.get(current.parentId):undefined;}
 }
 return ordered.value.filter(({location})=>{
  if(query)return included.has(location.id);
  let parent=location.parentId;const seen=new Set<string>();
  while(parent&&!seen.has(parent)){seen.add(parent);if(collapsed.value.has(parent))return false;parent=byId.value.get(parent)?.parentId;}
  return true;
 });
});
const visibleIds=computed(()=>[...(props.emptyLabel!==undefined?['']:[]),...rows.value.map(row=>row.location.id)]);
function toggle(id:string){const next=new Set(collapsed.value);next.has(id)?next.delete(id):next.add(id);collapsed.value=next;}
function select(id:string){if(!disabled.value.has(id)){focusId.value=id;emit('update:modelValue',id);}}
function expandAll(){collapsed.value=new Set();}
function collapseAll(){search.value='';collapsed.value=new Set(parents.value as Set<string>);focusId.value=props.emptyLabel!==undefined?'':ordered.value[0]?.location.id||'';}
function tabIndex(id:string){return id===(visibleIds.value.includes(focusId.value)?focusId.value:visibleIds.value[0])?0:-1;}
async function focus(id:string){focusId.value=id;await nextTick();const element=Array.from(tree.value?.querySelectorAll<HTMLElement>('[data-location-id]')||[]).find(el=>el.dataset.locationId===id);element?.focus();element?.scrollIntoView?.({block:'nearest'});}
function keydown(event:KeyboardEvent,id:string){
 if(event.target!==event.currentTarget)return;
 const index=visibleIds.value.indexOf(id),node=byId.value.get(id),hasChildren=parents.value.has(id);
 if(event.key==='ArrowDown'){event.preventDefault();void focus(visibleIds.value[Math.min(index+1,visibleIds.value.length-1)]);}
 else if(event.key==='ArrowUp'){event.preventDefault();void focus(visibleIds.value[Math.max(index-1,0)]);}
 else if(event.key==='Home'){event.preventDefault();void focus(visibleIds.value[0]);}
 else if(event.key==='End'){event.preventDefault();void focus(visibleIds.value.at(-1)!);}
 else if(event.key==='ArrowRight'&&hasChildren){event.preventDefault();if(collapsed.value.has(id))toggle(id);else{const child=rows.value.find(row=>row.location.parentId===id);if(child)void focus(child.location.id);}}
 else if(event.key==='ArrowLeft'){event.preventDefault();if(hasChildren&&!collapsed.value.has(id)&&!search.value)toggle(id);else if(node?.parentId)void focus(node.parentId);}
 else if(event.key==='Enter'||event.key===' '){event.preventDefault();select(id);}
}
</script>

<template>
 <div class="location-tree">
  <div class="location-tree-tools">
   <label class="location-tree-search"><Search :size="15" aria-hidden="true"/><input v-model="search" type="search" :aria-label="`${label}搜索`" placeholder="搜索位置名称或路径" @keydown.down.prevent="focus(visibleIds[0])"/></label>
   <div class="location-tree-expand"><button type="button" @click="expandAll">全部展开</button><button type="button" @click="collapseAll">全部收起</button></div>
  </div>
  <div ref="tree" role="tree" :aria-label="label" class="location-tree-items">
   <div v-if="emptyLabel!==undefined" role="treeitem" :aria-label="emptyLabel" :aria-level="1" :aria-selected="modelValue===''" :tabindex="tabIndex('')" data-location-id="" class="location-tree-row location-tree-root" :class="{selected:modelValue===''}" @click="select('')" @keydown="keydown($event,'')">
    <span class="location-tree-toggle-space"/><MapPin :size="17" aria-hidden="true"/><span class="location-tree-name">{{emptyLabel}}</span><Check v-if="modelValue===''" :size="16" aria-hidden="true"/>
   </div>
   <div v-for="{location:node,depth} in rows" :key="node.id" role="treeitem" :aria-label="labelOf(node)" :aria-level="depth+1" :aria-expanded="parents.has(node.id)?Boolean(search.trim())||!collapsed.has(node.id):undefined" :aria-selected="modelValue===node.id" :aria-disabled="disabled.has(node.id)||undefined" :tabindex="tabIndex(node.id)" :data-location-id="node.id" class="location-tree-row" :class="{selected:modelValue===node.id,disabled:disabled.has(node.id)}" :style="{'--tree-depth':depth}" :title="node.name" @click="select(node.id)" @keydown="keydown($event,node.id)">
    <span v-for="level in depth" :key="level" class="location-tree-guide" :style="{left:(level-1)*20+16+'px'}" aria-hidden="true"/>
    <button v-if="parents.has(node.id)" type="button" tabindex="-1" class="location-tree-toggle" :aria-label="`${!search.trim()&&collapsed.has(node.id)?'展开':'收起'} ${labelOf(node)}`" :disabled="Boolean(search.trim())" @click.stop="toggle(node.id)"><ChevronRight v-if="!search.trim()&&collapsed.has(node.id)" :size="16"/><ChevronDown v-else :size="16"/></button>
    <span v-else class="location-tree-toggle-space"/>
    <span v-if="node.hasPhoto" class="location-tree-photo" @click.stop><StoragePlacePhoto :place="{...node,name:labelOf(node)}" :description="node.name.split(' / ').slice(0,-1).join(' / ')" :size="28"/></span>
    <FolderOpen v-else-if="parents.has(node.id)&&(!collapsed.has(node.id)||search.trim())" :size="18" class="location-tree-folder" aria-hidden="true"/>
    <Folder v-else-if="parents.has(node.id)" :size="18" class="location-tree-folder" aria-hidden="true"/>
    <MapPin v-else :size="17" class="location-tree-leaf" aria-hidden="true"/>
    <span class="location-tree-name">{{labelOf(node)}}</span>
    <span class="location-tree-meta"><slot name="meta" :node="node"/></span>
    <Check v-if="modelValue===node.id" :size="16" class="location-tree-check" aria-hidden="true"/>
    <div v-if="$slots.actions" class="location-tree-actions" @click.stop @keydown.stop><slot name="actions" :node="node"/></div>
   </div>
  </div>
  <p v-if="!rows.length" class="location-tree-empty" role="status">{{search.trim()?'没有匹配的位置':'还没有位置'}}</p>
 </div>
</template>

<style scoped>
.location-tree{min-width:0}.location-tree-tools{display:flex;align-items:center;gap:12px;padding:0 0 12px;flex-wrap:wrap}.location-tree-search{display:flex;align-items:center;gap:7px;flex:1;min-width:150px;border:1px solid var(--line);border-radius:8px;padding:0 10px;color:var(--muted);background:var(--surface)}.location-tree-search input{width:100%;min-width:0;border:0!important;box-shadow:none!important;background:transparent!important;padding:8px 0!important;font-size:13px}.location-tree-expand{display:flex;gap:10px}.location-tree-expand button{background:none;border:0;padding:4px 0;color:var(--muted);font-size:12px;cursor:pointer}.location-tree-expand button:hover{color:var(--green)}
.location-tree-items{min-width:0;max-width:100%;overflow-x:auto}.location-tree-row{position:relative;display:flex;align-items:center;gap:7px;min-height:42px;padding:5px 8px 5px calc(6px + var(--tree-depth,0)*20px);border-radius:7px;cursor:pointer;min-width:0;outline-offset:-2px}.location-tree-row:hover{background:var(--surface-soft)}.location-tree-row.selected{background:var(--green-soft);color:var(--green)}.location-tree-row:focus-visible{outline:2px solid var(--green)}.location-tree-row.disabled>.location-tree-name{color:var(--muted);opacity:.55}.location-tree-row.disabled{cursor:not-allowed}.location-tree-guide{position:absolute;top:0;bottom:0;width:1px;background:var(--line);pointer-events:none}.location-tree-row[aria-level]:not([aria-level="1"])::before{content:'';position:absolute;width:10px;height:1px;background:var(--line);left:calc(var(--tree-depth)*20px - 4px);top:50%}
.location-tree-toggle,.location-tree-toggle-space{width:22px;height:28px;flex-shrink:0}.location-tree-toggle{display:grid;place-items:center;padding:0;border:0;border-radius:5px;background:transparent;color:var(--muted);cursor:pointer}.location-tree-toggle:hover{background:var(--surface-soft);color:var(--text)}.location-tree-toggle:disabled{opacity:.55;cursor:default}.location-tree-name{flex:1;min-width:0;font-size:13px;overflow-wrap:anywhere;line-height:1.5}.location-tree-folder{color:var(--green);flex-shrink:0}.location-tree-leaf{color:var(--muted);flex-shrink:0}.location-tree-meta{font-size:11px;color:var(--muted);white-space:nowrap}.location-tree-actions{display:flex;align-items:center;gap:3px;flex-shrink:0}.location-tree-check{color:var(--green);flex-shrink:0}.location-tree-photo{display:inline-flex;flex-shrink:0}.location-tree-empty{padding:16px 8px;color:var(--muted);font-size:13px}
@media(max-width:760px){.location-tree-tools{gap:8px}.location-tree-row{min-height:46px;gap:5px}.location-tree-meta{font-size:10px}.location-tree-name{font-size:13px}.location-tree-search input{font-size:16px!important}.location-tree-actions{gap:0}}
</style>
