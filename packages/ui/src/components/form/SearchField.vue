<script setup lang="ts">
import {ref} from 'vue';
import {Search,X} from '@lucide/vue';
const input=ref<HTMLInputElement|null>(null);
function clearSearch(){
  model.value='';
  input.value?.focus();
}
const model=defineModel<string>({default:''});
withDefaults(defineProps<{label:string;placeholder?:string;disabled?:boolean;resultsId?:string;expanded?:boolean}>(),{placeholder:'',disabled:false,expanded:undefined});
</script>
<template>
 <label class="search-field"><Search :size="15" aria-hidden="true"/><input ref="input" v-model="model" type="search" :aria-controls="resultsId" :aria-expanded="expanded" :aria-label="label" :placeholder="placeholder||label" :disabled="disabled" maxlength="200"/><button v-if="model" type="button" :disabled="disabled" :aria-label="`清除${label}`" @pointerdown.prevent @click="clearSearch"><X :size="14"/></button></label>
</template>
<style>
.search-field{display:flex;align-items:center;gap:7px;min-width:0;min-height:36px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--muted);box-sizing:border-box}.search-field:focus-within{border-color:var(--green);box-shadow:0 0 0 2px rgb(47 107 79 / 9%)}.search-field>svg{flex-shrink:0}.search-field input{flex:1;min-width:0;width:100%;height:34px;border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;color:var(--text);font:inherit;font-size:13px;padding:0!important}.search-field input::-webkit-search-cancel-button{display:none}.search-field>button{display:grid;place-items:center;flex-shrink:0;width:26px;height:28px;padding:0;border:0;border-radius:5px;background:transparent;color:var(--muted);cursor:pointer}.search-field>button:hover{color:var(--text);background:var(--surface-soft)}
@media(max-width:760px){.search-field{min-height:34px;padding-inline:9px}.search-field input{height:32px;font-size:14px}}
</style>
