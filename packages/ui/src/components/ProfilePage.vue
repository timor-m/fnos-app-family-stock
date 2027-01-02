<script setup lang="ts">
import LocationTree from './LocationTree.vue';
import BarcodeSettings from "./BarcodeSettings.vue";
import NavigationSettings from "./NavigationSettings.vue";
import type {NavigationId} from "../utils/mobile-navigation";
import {useTheme} from "../composables/useTheme";
import { computed, ref } from "vue";
import { copyTextToClipboard } from "../utils/clipboard";
import { Copy, IdCard, ScanBarcode, Lightbulb, Moon, Sun, Info, MessageSquare, BellRing, Bot, ChevronRight, ChevronDown, Database, Home, MapPin, Camera, Pencil, Plus, ShieldCheck, Trash2, UserRound } from "@lucide/vue";
import BackupSettingsPanel from "./BackupSettingsPanel.vue";
import AgentCallLogsPanel from "./AgentCallLogsPanel.vue";
import AgentAccessPanel from "./AgentAccessPanel.vue";
import AboutPanel from "./AboutPanel.vue";
import FeedbackPanel from "./FeedbackPanel.vue";
import AiSettingsPanel from "./AiSettingsPanel.vue";
import PushSettingsPanel from "./PushSettingsPanel.vue";
import RuntimeStatusPanel from "./RuntimeStatusPanel.vue";
import type { AiStatus, Dashboard, Family, FamilyMember, Location, OcrStatus, SessionUser, StoragePlace, SystemStatus } from "../types/api";

type ProfileSection = "barcode" | "navigation" | "family" | "locations" | "ai" | "push" | "runtime" | "about" | "feedback" | "agent" | "agentLogs" | "backup" | "account" | "trash";
type ManageMode =
  | "create-family"
  | "rename-family"
  | "create-location"
  | "rename-location"
  | "create-storage-place"
  | "rename-storage-place";

const props = defineProps<{
  mobileNavigation:NavigationId[];
  profileName: string;
  profileUid: string | null;
  profileRoleLabel: string;
  session: SessionUser | null;
  currentFamily: Family | null;
  families: Family[];
  familyMembers: Record<string, FamilyMember[]>;
  canManageFamily: boolean;
  expandedProfileSection: ProfileSection | null;
  expandedFamilyTreeId: string;
  selectedFamilyId: string;
  dashboard: Dashboard | null;
  refreshing: boolean;
  runtimePending?: boolean;
  runtimeError?: string;
  ocrStatus: OcrStatus | null;
  aiStatus: AiStatus | null;
  systemStatus: SystemStatus | null;
}>();

const emit = defineEmits<{
  (event:"open-documents"):void;
  (event:"update:mobileNavigation",value:NavigationId[]):void;
  (event: "open-guide"): void;
  (event: "toggle-profile-section", section: ProfileSection): void;
  (event: "toggle-family-tree", familyId: string): void;
  (event: "open-management", mode: ManageMode, target?: { id: string; name: string; parentName?: string; familyId?:string }): void;
  (event: "open-member", family: Family): void;
  (event: "remove-member", member: FamilyMember): void;
  (event: "remove-location", location: Location): void;
  (event: "remove-storage-place", place: StoragePlace, location: Location): void;
  (event: "refresh-runtime"): void;
}>();

const {theme,toggleTheme}=useTheme();
const isAppAdmin=computed(()=>Boolean(props.session?.isAdmin || (props.session?.authenticated===false && props.session?.uid==='local-owner')));
const profileInitial = computed(() => props.profileName.slice(0, 1).toUpperCase() || "家");

const familyTab=ref<'members'|'locations'>(props.expandedProfileSection==='locations'?'locations':'members');
function canManage(family:Family){return Boolean(props.session?.isAdmin||['owner','admin'].includes(family.role));}
function openFamilyManagement(family:Family,mode:ManageMode,target?:{id:string;name:string;parentName?:string}){
 emit('open-management',mode,{id:target?.id||'',name:target?.name||'',parentName:target?.parentName,familyId:family.id});
}

const selectedTreeLocation=ref('');

function memberRoleLabel(role: FamilyMember["role"]) {
  if (role === "owner") return "所有者";
  if (role === "admin") return "管理员";
  return "成员";
}

function familyRoleLabel(role: string) {
  if (role === "owner") return "所有者";
  if (role === "admin") return "管理员";
  return "成员";
}

const copyHint = ref("");
async function copyUid() {
  if (!props.profileUid) return;
  copyHint.value = await copyTextToClipboard(props.profileUid) ? "已复制" : "请长按 UID 复制";
}

function locationInventoryCount(locationId: string) {
  if(!props.currentFamily?.locations.some(location=>location.id===locationId))return null;
  return props.dashboard?.locationBatchCounts?.[locationId] || 0;
}
</script>

<template>
  <div class="profile-page" :class="{ 'profile-subpage': expandedProfileSection, 'settings-view': expandedProfileSection && !['backup','feedback'].includes(expandedProfileSection), 'feedback-subpage': expandedProfileSection === 'feedback' }">
    <section v-if="!expandedProfileSection" class="data-section profile-card">
      <div class="profile-avatar">{{ profileInitial }}</div>
      <div class="profile-main">
        <strong>{{ profileName }}</strong>
        <div v-if="session?.authMode==='gateway' && profileUid" class="profile-uid">
          <span>UID {{profileUid}}</span>
          <button type="button" aria-label="复制飞牛 UID" @click="copyUid"><Copy :size="14"/>{{copyHint || "复制"}}</button>
        </div>
        <span v-else>{{ currentFamily?.name || "未选择家庭" }} · 管理家庭物品与识别服务</span>
      </div>
      <div class="profile-card-actions"><button class="profile-theme-toggle" type="button" :aria-label="theme==='dark'?'切换为明亮模式':'切换为暗黑模式'" :title="theme==='dark'?'切换为明亮模式':'切换为暗黑模式'" :aria-pressed="theme==='dark'" @click="toggleTheme"><Sun v-if="theme==='dark'" :size="18"/><Moon v-else :size="18"/></button><span class="role-chip">{{ profileRoleLabel }}</span></div>
    </section>

    <section v-if="!expandedProfileSection" class="settings-group" aria-label="家庭资料">
      <h2 class="settings-group-title">家庭资料</h2>
      <div class="settings-menu">
        <article class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('toggle-profile-section','family')"><ShieldCheck :size="19"/><div><strong>家庭分组</strong><span>{{families.length}} 个家庭 · 成员、位置树</span></div><ChevronRight :size="16"/></button></article>
        <article class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('open-documents')"><IdCard :size="19"/><div><strong>家庭证照</strong><span>按人保存证件原件，指定家人共享</span></div><ChevronRight :size="16"/></button></article>
      </div>
    </section>

    <section class="settings-group" :aria-label="(expandedProfileSection==='family'||expandedProfileSection==='locations')?'家庭资料':'我的配置'">
      <h2 v-if="!expandedProfileSection" class="settings-group-title">我的配置</h2>
      <div class="settings-menu">
      <p v-if="!isAppAdmin && expandedProfileSection && ['runtime','agent','agentLogs'].includes(expandedProfileSection)" class="form-warning" role="status">仅应用管理员可查看此页面。</p>
      <article v-if="!expandedProfileSection" class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('toggle-profile-section','navigation')"><Pencil :size="19"/><div><strong>导航设置</strong><span>自定义触屏底部入口与顺序</span></div><ChevronRight :size="16"/></button></article>
      <article v-if="expandedProfileSection==='navigation'" class="data-section settings-menu-item"><div class="profile-panel"><NavigationSettings :model-value="mobileNavigation" @update:model-value="emit('update:mobileNavigation',$event)"/></div></article>
      <article v-if="session?.authMode==='local' && !expandedProfileSection" class="data-section settings-menu-item"><button class="profile-entry" @click="emit('toggle-profile-section','account')"><ShieldCheck :size="19" /><div><strong>账号安全</strong><span>当前账号、密码与本地账号管理</span></div><ChevronRight :size="16" /></button></article>
      <article v-if="!expandedProfileSection" class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('toggle-profile-section','trash')"><Trash2 :size="19"/><div><strong>回收站</strong><span>恢复误删物品、衣橱记录及证照</span></div><ChevronRight :size="16"/></button></article>
      <article v-if="isAppAdmin && (!expandedProfileSection || expandedProfileSection==='backup')" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" class="profile-entry" type="button" @click="emit('toggle-profile-section','backup')"><Database :size="19" /><div><strong>备份与恢复</strong><span>完整备份、校验、恢复与迁移后权限分配</span></div><ChevronRight :size="16" /></button>
        <div v-if="expandedProfileSection==='backup'" class="profile-panel"><BackupSettingsPanel /></div>
      </article>
      <p v-if="!isAppAdmin && expandedProfileSection==='backup'" class="form-warning">仅设备管理员可管理备份与恢复。</p>
      <article v-if="(expandedProfileSection==='family'||expandedProfileSection==='locations')" class="data-section settings-menu-item">
        <section id="profile-family-management" class="profile-panel family-panel">
          <header class="section-heading">
            <div>
              <h2>成员与地点</h2>
              <p>已加入 {{ families.length }} 个家庭 · 数据独立</p>
            </div>
            <button class="secondary-action" type="button" @click="emit('open-management', 'create-family')">
              <Plus :size="16" />
              新增家庭
            </button>
          </header>

          <div class="family-tree">
            <article v-for="family in families" :key="family.id" class="family-tree-node">
              <button class="family-tree-row" type="button" :aria-expanded="expandedFamilyTreeId === family.id" :aria-controls="`family-members-${family.id}`" @click="emit('toggle-family-tree', family.id)">
                <div class="family-avatar"><Home :size="20" /></div>
                <div class="family-summary-main">
                  <strong>{{ family.name }}</strong>
                  <span>{{ family.memberCount }} 位成员 · {{ family.locations.length }} 个位置</span>
                </div>
                <span class="family-badges"><span class="role-chip">{{ familyRoleLabel(family.role) }}</span><span v-if="family.id === selectedFamilyId" class="default-chip">当前</span></span>
                <ChevronDown :class="{ expanded: expandedFamilyTreeId === family.id }" :size="16" />
              </button>

              <div v-if="expandedFamilyTreeId === family.id" class="family-tree-children" :id="`family-members-${family.id}`">
                <div class="family-section-tabs" role="tablist" :aria-label="`${family.name}配置`"><button type="button" role="tab" :aria-selected="familyTab==='members'" @click="familyTab='members'">成员 <small>{{family.memberCount}}</small></button><button type="button" role="tab" :aria-selected="familyTab==='locations'" @click="familyTab='locations'">地点与位置 <small>{{family.locations.length}}</small></button></div>
                <div v-if="familyTab==='members'&&canManage(family)" class="family-tree-toolbar">
                  <button class="secondary-action" type="button" @click="emit('open-management', 'rename-family', { id: family.id, name: family.name })">
                    <Pencil :size="16" />
                    重命名分组
                  </button>
                  <button class="secondary-action" type="button" @click="emit('open-member', family)">
                    <Plus :size="16" />
                    添加成员
                  </button>
                </div>

                <div v-if="familyTab==='members'" class="member-management">
                  <header class="member-management-heading">
                    <div>
                      <h3>已加入成员</h3>
                      <p>成员可访问该家庭的物品与订阅</p>
                    </div>
                  </header>

                  <p v-if="!canManage(family)" class="settings-empty">{{family.memberCount}} 位成员 · 成员详情由家庭管理员维护</p><div v-else class="member-list">
                    <article v-for="member in familyMembers[family.id] || []" :key="member.userId">
                      <div class="member-avatar"><UserRound :size="18" /></div>
                      <div class="member-main">
                        <strong>{{ member.displayName }}</strong>
                        <span>{{ member.userId }}</span>
                      </div>
                      <span class="role-chip">{{ memberRoleLabel(member.role) }}</span>
                      <button
                        v-if="member.role !== 'owner'"
                        class="icon-button subtle danger-button"
                        type="button"
                        :aria-label="`移除 ${member.displayName}`"
                        :title="`移除 ${member.displayName}`"
                        @click="emit('remove-member', member)"
                      >
                        <Trash2 :size="16" />
                      </button>
                    </article>
                  </div>
                </div>
        <section v-if="familyTab==='locations'" class="family-locations location-panel">
          <header class="section-heading">
            <div>
              <h3>位置树</h3>
              <p>{{family.name}} · {{family.locations.length}} 个位置</p>
            </div>
            <button v-if="canManage(family)" class="secondary-action" type="button" @click="openFamilyManagement(family, 'create-location')">
              <MapPin :size="16" />
              新增位置
            </button>
          </header>

          <p v-if="!family.locations.length" class="settings-empty">还没有位置，可添加客厅、卧室、柜子等位置。</p>
          <LocationTree :key="family.id" v-model="selectedTreeLocation" :locations="family.locations" :label="`${family.name}位置树`">
            <template #meta="{node}"><span v-if="node.isDefault" class="default-chip">默认</span><span v-if="locationInventoryCount(node.id)!==null">{{locationInventoryCount(node.id)}} 批</span></template>
            <template v-if="canManage(family)" #actions="{node}">
              <button type="button" class="icon-button subtle" :aria-label="`在 ${node.nodeName||node.name} 下新增位置`" title="新增下级" @click="openFamilyManagement(family,'create-storage-place',{id:node.id,name:'',parentName:node.name})"><Plus :size="15"/></button>
              <button type="button" class="icon-button subtle" :aria-label="`编辑 ${node.nodeName||node.name}`" title="编辑名称、上级与照片" @click="openFamilyManagement(family,'rename-location',{id:node.id,name:node.nodeName||node.name})"><Pencil :size="15"/></button>
              <button type="button" class="icon-button subtle danger-button" :aria-label="`删除 ${node.nodeName||node.name}`" title="删除位置" @click="emit('remove-location',node)"><Trash2 :size="15"/></button>
            </template>
          </LocationTree>
        </section>
              </div>
            </article>
          </div>
        </section>
      </article>

      <article v-if="!expandedProfileSection || expandedProfileSection === 'barcode'" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" type="button" class="profile-entry" @click="emit('toggle-profile-section','barcode')">
          <ScanBarcode :size="19" />
          <div><strong>商品数据源</strong><span>条码联网查询与 API Key</span></div>
          <ChevronRight :size="16" />
        </button>
        <div v-else class="profile-panel"><BarcodeSettings /></div>
      </article>
      <article v-if="canManageFamily && (!expandedProfileSection || expandedProfileSection === 'push')" class="data-section settings-menu-item">
        <button
          class="profile-entry"
          v-if="!expandedProfileSection"
          type="button"


          @click="emit('toggle-profile-section', 'push')"
        >
          <BellRing :size="19" />
          <div>
            <strong>外部推送提醒</strong>
            <span>临期、低库存、续费提醒与消息渠道</span>
          </div>
          <ChevronRight :size="16" />
        </button>

        <div v-if="expandedProfileSection === 'push'" id="profile-push-settings" class="profile-panel">
          <PushSettingsPanel :families="families" />
        </div>
      </article>

      <article v-if="isAppAdmin && (!expandedProfileSection || expandedProfileSection === 'runtime')" class="data-section settings-menu-item">
        <button
          class="profile-entry"
          v-if="!expandedProfileSection"
          type="button"


          @click="emit('toggle-profile-section', 'runtime')"
        >
          <Database :size="19" />
          <div>
            <strong>运行状态</strong>
            <span>OCR 环境、AI 服务与任务队列</span>
          </div>
          <ChevronRight :size="16" />
        </button>

        <RuntimeStatusPanel
          v-if="expandedProfileSection === 'runtime'"
          id="profile-runtime-status"
          :can-manage="isAppAdmin"
          :ocr-status="ocrStatus"
          :ai-status="aiStatus"
          :system-status="systemStatus"
          :refreshing="runtimePending"
          :error="runtimeError"
          @refresh="emit('refresh-runtime')"
        />
      </article>

      <article v-if="canManageFamily && (!expandedProfileSection || expandedProfileSection === 'ai')" class="data-section settings-menu-item">
        <button
          class="profile-entry"
          v-if="!expandedProfileSection"
          type="button"


          @click="emit('toggle-profile-section', 'ai')"
        >
          <Bot :size="19" />
          <div>
            <strong>AI 设置</strong>
            <span>模型服务、连接测试与识别配置</span>
          </div>
          <ChevronRight :size="16" />
        </button>

        <div v-if="expandedProfileSection === 'ai'" id="profile-ai-settings" class="profile-panel ai-profile-panel">
          <AiSettingsPanel />
        </div>
      </article>
      <article v-if="isAppAdmin && expandedProfileSection === 'agentLogs'" class="data-section settings-menu-item"><div class="profile-panel"><AgentCallLogsPanel /></div></article>
      <article v-if="isAppAdmin && (!expandedProfileSection || expandedProfileSection === 'agent')" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" class="profile-entry" type="button" @click="emit('toggle-profile-section', 'agent')"><Bot :size="19"/><div><strong>Agent 接入</strong><span>MCP 授权、库存变更确认与调用记录</span></div><ChevronRight :size="16"/></button>
        <div v-if="expandedProfileSection === 'agent'" class="profile-panel"><AgentAccessPanel :families="families" :selected-family-id="selectedFamilyId"/></div>
      </article>
      <article v-if="!expandedProfileSection || expandedProfileSection === 'feedback'" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" class="profile-entry" type="button" @click="emit('toggle-profile-section', 'feedback')"><MessageSquare :size="19" /><div><strong>反馈与进度</strong><span>提交问题、查看回复与处理进度</span></div><ChevronRight :size="16" /></button>
        <div v-if="expandedProfileSection === 'feedback'" class="profile-panel"><FeedbackPanel /></div>
      </article>
      <article v-if="!expandedProfileSection || expandedProfileSection === 'about'" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" class="profile-entry" type="button" @click="emit('toggle-profile-section', 'about')"><Info :size="19" /><div><strong>关于</strong><span>应用版本、运行环境与源代码</span></div><ChevronRight :size="16" /></button>
        <div v-if="expandedProfileSection === 'about'" class="profile-panel"><AboutPanel @open-guide="emit('open-guide')" /></div>
      </article>
      </div>
    </section>

  </div>
</template>

<style scoped>
.profile-uid {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.profile-uid span {user-select:text;overflow-wrap:anywhere}
.profile-uid button {display:inline-flex;align-items:center;gap:4px;padding:6px 3px;color:var(--green);background:none;border:0;font-size:12px}
</style>
