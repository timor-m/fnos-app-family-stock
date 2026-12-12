<script setup lang="ts">
import BarcodeSettings from "./BarcodeSettings.vue";
import NavigationSettings from "./NavigationSettings.vue";
import type {NavigationId} from "../utils/mobile-navigation";
import {useTheme} from "../composables/useTheme";
import { computed, ref } from "vue";
import StoragePlacePhoto from "./StoragePlacePhoto.vue";
import { ScanBarcode, Lightbulb, Moon, Sun, Info, MessageSquare, BellRing, Bot, ChevronRight, ChevronDown, Database, Home, MapPin, Camera, Pencil, Plus, ShieldCheck, Trash2, UserRound } from "@lucide/vue";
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
const profileInitial = computed(() => props.profileName.slice(0, 1) || "家");

const familyTab=ref<'members'|'locations'>(props.expandedProfileSection==='locations'?'locations':'members');
function canManage(family:Family){return Boolean(props.session?.isAdmin||['owner','admin'].includes(family.role));}
function openFamilyManagement(family:Family,mode:ManageMode,target?:{id:string;name:string;parentName?:string}){
 emit('open-management',mode,{id:target?.id||'',name:target?.name||'',parentName:target?.parentName,familyId:family.id});
}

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
        <span>{{ currentFamily?.name || "未选择家庭" }} · 管理家庭物品与识别服务</span>
      </div>
      <div class="profile-card-actions"><button class="profile-theme-toggle" type="button" :aria-label="theme==='dark'?'切换为明亮模式':'切换为暗黑模式'" :title="theme==='dark'?'切换为明亮模式':'切换为暗黑模式'" :aria-pressed="theme==='dark'" @click="toggleTheme"><Sun v-if="theme==='dark'" :size="18"/><Moon v-else :size="18"/></button><span class="role-chip">{{ profileRoleLabel }}</span></div>
    </section>

    <section class="settings-menu" aria-label="我的配置">
      <p v-if="!isAppAdmin && expandedProfileSection && ['runtime','agent','agentLogs'].includes(expandedProfileSection)" class="form-warning" role="status">仅应用管理员可查看此页面。</p>
      <article v-if="!expandedProfileSection" class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('open-guide')"><Lightbulb :size="19"/><div><strong>使用引导</strong><span>重新查看 OCR、AI 与家庭配置引导</span></div><ChevronRight :size="16"/></button></article>
      <article v-if="!expandedProfileSection" class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('toggle-profile-section','navigation')"><Pencil :size="19"/><div><strong>导航设置</strong><span>自定义触屏底部入口与顺序</span></div><ChevronRight :size="16"/></button></article>
      <article v-if="expandedProfileSection==='navigation'" class="data-section settings-menu-item"><div class="profile-panel"><NavigationSettings :model-value="mobileNavigation" @update:model-value="emit('update:mobileNavigation',$event)"/></div></article>
      <article v-if="session?.authMode==='local' && !expandedProfileSection" class="data-section settings-menu-item"><button class="profile-entry" @click="emit('toggle-profile-section','account')"><ShieldCheck :size="19" /><div><strong>账号安全</strong><span>当前账号、密码与本地账号管理</span></div><ChevronRight :size="16" /></button></article>
      <article v-if="!expandedProfileSection" class="data-section settings-menu-item"><button type="button" class="profile-entry" @click="emit('toggle-profile-section','trash')"><Trash2 :size="19"/><div><strong>回收站</strong><span>恢复误删物品、衣物及衣橱记录</span></div><ChevronRight :size="16"/></button></article>
      <article v-if="isAppAdmin && (!expandedProfileSection || expandedProfileSection==='backup')" class="data-section settings-menu-item">
        <button v-if="!expandedProfileSection" class="profile-entry" type="button" @click="emit('toggle-profile-section','backup')"><Database :size="19" /><div><strong>备份与恢复</strong><span>完整备份、校验、恢复与迁移后权限分配</span></div><ChevronRight :size="16" /></button>
        <div v-if="expandedProfileSection==='backup'" class="profile-panel"><BackupSettingsPanel /></div>
      </article>
      <p v-if="!isAppAdmin && expandedProfileSection==='backup'" class="form-warning">仅设备管理员可管理备份与恢复。</p>
      <article v-if="!expandedProfileSection || ['family','locations'].includes(expandedProfileSection)" class="data-section settings-menu-item">
        <button
          class="profile-entry"
          v-if="!expandedProfileSection"
          type="button"


          @click="emit('toggle-profile-section', 'family')"
        >
          <ShieldCheck :size="19" />
          <div>
            <strong>家庭分组</strong>
            <span>{{ families.length }} 个家庭 · 成员、地点与存放位置</span>
          </div>
          <ChevronRight :size="16" />
        </button>

        <section v-if="expandedProfileSection === 'family'||expandedProfileSection==='locations'" id="profile-family-management" class="profile-panel family-panel">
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
                  <span>{{ family.memberCount }} 位成员 · {{ family.locations.length }} 个地点</span>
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
              <h3>地点与存放位置</h3>
              <p>{{family.name}} · {{family.locations.length}} 个地点</p>
            </div>
            <button v-if="canManage(family)" class="secondary-action" type="button" @click="openFamilyManagement(family, 'create-location')">
              <MapPin :size="16" />
              新增地点
            </button>
          </header>

          <p v-if="!family.locations.length" class="settings-empty">还没有地点，添加房屋或仓储地点后，再整理柜子、冰箱等存放位置。</p>
          <div class="location-list">
            <div v-for="location in family.locations || []" :key="location.id" class="location-card-group">
              <article>
                <div class="location-icon"><Home v-if="location.kind === 'home'" :size="20" /><MapPin v-else :size="20" /></div>
                <div class="location-main">
                  <div>
                    <strong>{{ location.name }}</strong>
                    <span v-if="location.isDefault" class="default-chip">默认</span>
                  </div>
                  <span><template v-if="locationInventoryCount(location.id)!==null">{{ locationInventoryCount(location.id) }} 个有效批次 · </template>{{ location.storagePlaces?.length || 0 }} 个细分位置</span>
                </div>
                <div v-if="canManage(family)" class="location-actions">
                  <button
                    class="secondary-action compact-add-place"
                    type="button"
                    @click="openFamilyManagement(family, 'create-storage-place', { id: location.id, name: '', parentName: location.name })"
                  >
                    <Plus :size="14" />
                    新增位置
                  </button>
                  <button
                    class="icon-button subtle"
                    type="button"
                    :aria-label="`重命名 ${location.name}`"
                    :title="`重命名 ${location.name}`"
                    @click="openFamilyManagement(family, 'rename-location', location)"
                  >
                    <Pencil :size="16" />
                  </button>
                  <button
                    class="icon-button subtle danger-button"
                    type="button"
                    :aria-label="`删除 ${location.name}`"
                    :title="`删除 ${location.name}`"
                    @click="emit('remove-location', location)"
                  >
                    <Trash2 :size="16" />
                  </button>
                </div>
              </article>

              <p v-if="!location.storagePlaces?.length" class="settings-empty location-empty">还没有细分位置，可添加柜子、冰箱或储物层架。</p>
              <div v-else class="storage-places-row">
                <span v-for="place in location.storagePlaces" :key="place.id" class="storage-place-tag" :class="{readonly:!canManage(family)}">
                  <StoragePlacePhoto v-if="place.hasPhoto" :place="place" :description="location.name"/><span v-else class="storage-place-photo-placeholder" aria-hidden="true"><Camera :size="17"/></span>
                  <span>{{ place.name }}</span>
                  <button
                    type="button"
                    v-if="canManage(family)"
                    :aria-label="`编辑 ${place.name}`"
                    :title="`编辑 ${place.name}`"
                    @click="openFamilyManagement(family, 'rename-storage-place', { id: place.id, name: place.name, parentName: location.name })"
                  >
                    <Pencil :size="12" />
                  </button>
                  <button
                    type="button"
                    class="danger"
                    v-if="canManage(family)"
                    :aria-label="`删除 ${place.name}`"
                    :title="`删除 ${place.name}`"
                    @click="emit('remove-storage-place', place, location)"
                  >
                    <Trash2 :size="12" />
                  </button>
                </span>
              </div>
            </div>
          </div>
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
        <div v-if="expandedProfileSection === 'about'" class="profile-panel"><AboutPanel /></div>
      </article>
    </section>

  </div>
</template>
