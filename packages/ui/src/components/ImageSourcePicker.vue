<script setup lang="ts">
import { onDeactivated, ref, watch } from "vue";
import { Camera, Images } from "@lucide/vue";
import { openEmbeddedCamera } from "../utils/camera";
import QuickCamera from "./QuickCamera.vue";
import ModalFrame from "./form/ModalFrame.vue";

const props = defineProps<{ limit: number; accept: string; disabled?: boolean; direct?: boolean }>();
const emit = defineEmits<{ photo: [file: File] }>();
const mode = ref<"menu" | "camera" | null>(null);
let source: HTMLInputElement | null = null;
function close() {
  mode.value = null;
  source = null;
}
watch(() => props.disabled, close, { flush: "sync" });
onDeactivated(close);
let selecting = false;
function open(event: MouseEvent) {
  if (selecting || props.disabled || !openEmbeddedCamera(event)) return;
  source = event.currentTarget as HTMLInputElement;
  mode.value = props.direct ? "camera" : "menu";
}
function selectFiles() {
  const input = source;
  close();
  // Reuse the original accept/multiple rules without reopening the source menu.
  if (input && !input.disabled) {
    selecting = true;
    try { input.click(); } finally { selecting = false; }
  }
}
function confirm(file: File) {
  if (mode.value !== "camera" || props.disabled) return;
  close();
  emit("photo", file);
}
</script>
<template>
  <slot :open="open" />
  <ModalFrame v-if="mode==='menu'" open nested compact title="选择图片来源" @close="close">
    <div class="image-sources">
      <button type="button" class="secondary-action" @click="mode='camera'"><Camera :size="20"/>拍照</button>
      <button type="button" class="secondary-action" @click="selectFiles"><Images :size="20"/>{{ accept.includes('application/pdf') ? '选择图片或 PDF' : '从相册选择' }}</button>
    </div>
  </ModalFrame>
  <Teleport to="body">
    <QuickCamera v-if="mode==='camera'" :limit="limit" :accept="accept.split(',').filter(type=>type.startsWith('image/')).join(',')" @close="close" @confirm="confirm"/>
  </Teleport>
</template>
<style scoped>
.image-sources { display:grid; gap:12px; padding:16px; }
.image-sources button { min-height:48px; justify-content:center; gap:8px; }
</style>
