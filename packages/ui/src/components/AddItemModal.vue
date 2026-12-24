<script setup lang="ts">
import { Receipt, ScanBarcode, Camera, Package, PenLine, CreditCard, ChevronRight } from "@lucide/vue";
import ModalFrame from "./form/ModalFrame.vue";
defineProps<{ open: boolean; canManageSubscriptions: boolean; categoryNames: string[] }>();
const emit = defineEmits<{
  close: [];
  select: [kind: "receipt" | "scan" | "photo" | "manual" | "subscription"];
}>();
</script>
<template>
  <ModalFrame :open="open" title="新增" description="选择物品类型和录入方式" compact @close="emit('close')">
    <div class="add-types">
      <section class="add-type">
        <header>
          <Package :size="20" />
          <div>
            <h3>实物物品</h3>
            <p>管理数量、存放位置和到期日期</p>
          </div>
        </header>
        <p class="add-categories">{{ categoryNames.join(" · ") }}</p>
        <div class="add-methods">
          <button type="button" class="primary-button" @click="emit('select', 'photo')">
            <Camera :size="18" />拍照录入</button
          ><button type="button" class="secondary-action" @click="emit('select', 'manual')">
            <PenLine :size="18" />文字录入</button
          ><button type="button" class="secondary-action" @click="emit('select', 'scan')">
            <ScanBarcode :size="18" />扫码录入</button
          ><button type="button" class="secondary-action" @click="emit('select', 'receipt')">
            <Receipt :size="18" />小票录入
          </button>
        </div>
      </section>
      <section class="add-type">
        <header>
          <CreditCard :size="20" />
          <div>
            <h3>虚拟物品</h3>
            <p>管理费用、付费周期和续费日期</p>
          </div>
        </header>
        <button
          class="add-subscription"
          type="button"
          :disabled="!canManageSubscriptions"
          @click="emit('select', 'subscription')"
        >
          <span><strong>订阅与会员</strong><small>视频会员、云服务、软件订阅等</small></span
          ><ChevronRight :size="18" />
        </button>
        <p v-if="!canManageSubscriptions" class="add-permission">
          订阅与会员由家庭管理员新增，你可以在“库存”中查看。
        </p>
      </section>
    </div>
  </ModalFrame>
</template>
<style scoped>
.add-types {
  display: grid;
  gap: 18px;
  padding: 20px 20px 22px;
}
.add-type + .add-type {
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
.add-type header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: var(--green);
}
.add-type h3 {
  margin: 0;
  font-size: 15px;
  color: var(--text);
}
.add-type header p,
.add-categories,
.add-permission {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--muted);
}
.add-categories {
  margin: 12px 0;
  overflow-wrap: anywhere;
}
.add-methods {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.add-methods button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 42px;
}
.add-subscription {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  background: var(--surface-soft);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 13px;
  margin-top: 12px;
  text-align: left;
  cursor: pointer;
  color: var(--text);
}
.add-subscription span {
  display: grid;
  gap: 6px;
}
.add-subscription strong {
  font-size: 14px;
}
.add-subscription small {
  font-size: 12px;
  color: var(--muted);
}
.add-subscription:disabled {
  opacity: 0.6;
  cursor: default;
}
.add-subscription:focus-visible {
  outline: 2px solid var(--green);
  outline-offset: 2px;
}
</style>
