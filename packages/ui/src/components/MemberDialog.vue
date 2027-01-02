<script setup lang="ts">
import { LoaderCircle, Plus, TriangleAlert } from "@lucide/vue";
import ChoiceChips from "./form/ChoiceChips.vue";
import FormField from "./form/FormField.vue";
import ModalFrame from "./form/ModalFrame.vue";
import type { Family } from "../types/api";
import { computed, ref, watch } from "vue";
import { request } from "../utils/api";
import FormSelect from "./form/FormSelect.vue";
const accounts = ref<Array<{ userId: string; username?: string; displayName: string }>>([]),
  directoryError = ref("");

type MemberForm = {
  familyId: string;
  userId: string;
  displayName: string;
  role: string;
};

const props = defineProps<{
  localMode?: boolean;
  gatewayMode?: boolean;
  open: boolean;
  family: Family | null;
  form: MemberForm;
  submitting: boolean;
  error: string;
}>();
const manual = ref(false),
  search = ref(""),
  loading = ref(false),
  refresh = ref(0);
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return accounts.value.filter(
    (a) => a.userId.toLowerCase().includes(q) || a.displayName.toLowerCase().includes(q),
  );
});
function resetSelection() {
  props.form.userId = "";
  search.value = "";
}
function switchMode() {
  manual.value = !manual.value;
  resetSelection();
}
watch(
  [() => props.open, () => props.family?.id, () => props.gatewayMode, () => props.localMode, refresh],
  async ([open, id], _, onCleanup) => {
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    accounts.value = [];
    directoryError.value = "";
    loading.value = false;
    if (!open || !id || (!props.localMode && !props.gatewayMode)) return;
    manual.value = false;
    resetSelection();
    loading.value = true;
    try {
      const rows = await request<typeof accounts.value>(
        props.localMode ? "auth/directory" : `families/${encodeURIComponent(id)}/member-candidates`,
      );
      if (!stale) accounts.value = rows;
    } catch (err) {
      if (!stale) directoryError.value = err instanceof Error ? err.message : "账号加载失败";
    } finally {
      if (!stale) loading.value = false;
    }
  },
  { immediate: true },
);

const emit = defineEmits<{
  close: [];
  submit: [];
}>();
</script>

<template>
  <ModalFrame
    panel-class="settings-dialog"
    :busy="submitting"
    :open="open && !!family"
    title="添加成员"
    :description="family ? `加入到“${family.name}”` : ''"
    title-id="member-title"
    compact
    @close="emit('close')"
  >
    <form v-if="family" class="intake-form" @submit.prevent="emit('submit')">
      <div class="form-grid">
        <FormField v-if="localMode" label="本地账号" required span>
          <FormSelect
            :model-value="form.userId"
            aria-label="选择本地账号"
            :options="accounts.map((a) => ({ value: a.userId, label: `${a.displayName}（${a.username}）` }))"
            @update:model-value="form.userId = String($event)"
          />
          <small>请选择已启用的本地账号；新账号由应用管理员在账号安全中的“本地账号管理”创建。</small>
          <p v-if="directoryError" class="form-error">{{ directoryError }}</p>
        </FormField>
        <div v-else-if="gatewayMode" class="span-2 account-picker">
          <div class="picker-header">
            <strong>{{ manual ? "飞牛 UID" : "选择飞牛用户" }}</strong>
            <button type="button" :disabled="submitting" @click="switchMode">
              {{ manual ? "从列表选择" : "手动输入 UID" }}
            </button>
          </div>
          <label v-if="manual" class="field">
            <input
              v-model.trim="form.userId"
              required
              maxlength="80"
              aria-label="飞牛 UID"
              placeholder="粘贴对方从「我的」复制的 UID"
              :disabled="submitting"
            />
            <small>请填写飞牛 UID，手机号和昵称无法用于加入家庭。</small>
          </label>
          <template v-else>
            <label class="field"
              ><input
                v-model="search"
                type="search"
                aria-label="搜索飞牛用户"
                placeholder="搜索用户名或 UID"
                @keydown.enter.prevent
                :disabled="submitting"
                @input="form.userId = ''"
            /></label>
            <div v-if="filtered.length" class="candidate-list" role="group" aria-label="可添加的用户">
              <button
                v-for="a in filtered"
                :key="a.userId"
                type="button"
                :aria-pressed="form.userId === a.userId"
                :disabled="submitting"
                @click="form.userId = a.userId"
              >
                <strong>{{ a.displayName }}</strong
                ><span>UID {{ a.userId }}</span>
              </button>
            </div>
            <small v-else role="status">{{
              loading
                ? "正在加载…"
                : directoryError || (search ? "没有匹配的用户" : "暂无可添加的用户，已加入的成员不会重复显示。")
            }}</small>
            <div class="picker-header">
              <small>请让对方在同一台 NAS 打开一次家藏，再刷新列表。</small
              ><button type="button" :disabled="loading || submitting" @click="refresh++">刷新</button>
            </div>
          </template>
        </div>
        <FormField v-else label="用户 ID" required span>
          <input v-model.trim="form.userId" required maxlength="80" placeholder="飞牛用户 ID" />
        </FormField>
        <FormField v-if="!localMode && !gatewayMode" label="成员昵称" span>
          <input v-model.trim="form.displayName" maxlength="50" placeholder="不填则使用用户 ID" />
        </FormField>
        <div class="field span-2">
          <span>角色</span>
          <ChoiceChips
            v-model="form.role"
            :options="[
              { value: 'member', label: '成员' },
              { value: 'admin', label: '管理员' },
            ]"
            aria-label="角色"
          />
        </div>
      </div>

      <p v-if="error" class="form-error"><TriangleAlert :size="16" />{{ error }}</p>

      <footer class="modal-footer">
        <button class="cancel-button" type="button" @click="emit('close')">取消</button>
        <button class="primary-button" type="submit" :disabled="submitting || !form.userId.trim()">
          <LoaderCircle v-if="submitting" class="spin" :size="18" />
          <Plus v-else :size="18" />
          {{ submitting ? "正在添加" : "加入分组" }}
        </button>
      </footer>
    </form>
  </ModalFrame>
</template>

<style scoped>
.account-picker,
.candidate-list {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.picker-header,
.candidate-list button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.picker-header button {
  flex: none;
  color: var(--green);
  background: none;
  border: 0;
  padding: 6px 0;
}
.account-picker small,
.candidate-list span {
  font-size: 12px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.candidate-list {
  max-height: 190px;
  overflow: auto;
}
.candidate-list button {
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 10px;
  padding: 12px;
  color: inherit;
  text-align: left;
  overflow-wrap: anywhere;
}
.candidate-list button[aria-pressed="true"] {
  background: var(--green-soft);
  border-color: var(--green);
  color: var(--green);
}
</style>
