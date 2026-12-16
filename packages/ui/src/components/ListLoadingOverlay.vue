<script setup lang="ts">
import {LoaderCircle} from '@lucide/vue';
withDefaults(defineProps<{label?:string;floating?:boolean}>(),{label:'正在加载…',floating:false});
</script>
<template>
 <div class="list-loading-overlay" :class="{'is-floating':floating}" role="status">
  <span><LoaderCircle class="spin" :size="16" aria-hidden="true"/>{{label}}</span>
 </div>
</template>
<style scoped>
.list-loading-overlay{position:absolute;inset:0;z-index:3;display:grid;place-items:center;min-height:80px;background:color-mix(in srgb,var(--surface) 58%,transparent);cursor:progress}
.list-loading-overlay.is-floating{place-items:start center;padding-top:12px;background:transparent;pointer-events:none}
.list-loading-overlay>span{display:inline-flex;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface);box-shadow:var(--shadow-m);color:var(--muted);font-size:12px;line-height:1.5}
.list-loading-overlay svg{flex:none;color:var(--green)}
</style>
