<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue';
import {MoreHorizontal,Plus,Search,Users} from '@lucide/vue';
import {readListPage} from '../utils/list-loading';
import {request} from '../utils/api';
import FormSelect from './form/FormSelect.vue';
import ModalFrame from './form/ModalFrame.vue';
import ListPagination from './ListPagination.vue';
import {useConfirm} from '../composables/useConfirm';
type Account={userId:string;username:string;displayName:string;isAdmin:boolean;disabled:boolean;mustChangePassword:boolean;families:Array<{familyId:string;role:string}>};
type Family={id:string;name:string;ownerUserId:string};
const accounts=ref<Account[]>([]),families=ref<Family[]>([]),busy=ref(false),error=ref(''),notice=ref('');
const search=ref(''),filter=ref('all'),menu=ref(''),page=ref(1),total=ref(0),loading=ref(false);
const pageSize=10;let listSequence=0;

const editing=ref<Account|null>(null),editorOpen=ref(false),editUsername=ref(''),editDisplayName=ref(''),roles=ref<Record<string,string>>({});
const pending=ref<{account:Account;action:'reset'|'disable'|'enable'|'delete'}|null>(null),confirmation=ref('');
const {askConfirm}=useConfirm();let initial='';
const payload=()=>({username:editUsername.value,displayName:editDisplayName.value,families:Object.entries(roles.value).filter(([,role])=>role).map(([familyId,role])=>({familyId,role}))});
async function load(targetPage=page.value,append=false){
 const current=++listSequence;loading.value=true;error.value='';menu.value='';
 const params=new URLSearchParams({page:String(targetPage),pageSize:String(pageSize),q:search.value.trim(),status:filter.value});
 try{type AccountPage={accounts:Account[];families:Family[];total:number;page:number;pageSize:number;items:Account[]};
 const data=await readListPage<Account,AccountPage>(async n=>{const query=new URLSearchParams(params);query.set('page',String(n));const result=await request<Omit<AccountPage,'items'>>(`auth/accounts?${query}`);return {...result,items:result.accounts};},targetPage,accounts.value,item=>item.userId,append);
  if(current===listSequence){accounts.value=data.items;families.value=data.families;total.value=data.total;page.value=data.page;}
 }catch(err){if(current===listSequence)error.value=err instanceof Error?err.message:'读取账号失败';}finally{if(current===listSequence)loading.value=false;}
}
watch([search,filter],()=>{page.value=1;total.value=0;accounts.value=[];void load(1);},{flush:'sync'});
onBeforeUnmount(()=>{listSequence++;});
async function run(work:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';notice.value='';try{await work();await load();}catch(err){error.value=err instanceof Error?err.message:'账号操作失败';}finally{busy.value=false;}}
function edit(account:Account|null){editing.value=account;editUsername.value=account?.username||'';editDisplayName.value=account?.displayName||'';roles.value=Object.fromEntries(account?.families.map(f=>[f.familyId,f.role])||[]);initial=JSON.stringify(payload());error.value='';menu.value='';editorOpen.value=true;}
async function closeEditor(){if(busy.value)return;if(JSON.stringify(payload())!==initial&&!await askConfirm({title:'放弃修改？',message:'尚未保存的账号和家庭权限将丢失。',confirmText:'放弃修改'}))return;editorOpen.value=false;error.value='';}
async function save(){await run(async()=>{
 const account=editing.value;
 const values=payload();if(account?.disabled)delete (values as Partial<typeof values>).families;
 await request(account?'auth/account-action':'auth/accounts',{method:'POST',body:JSON.stringify({...values,...(account?{userId:account.userId,action:'profile'}:{})})});
 editorOpen.value=false;notice.value=account?'账号与家庭权限已保存':'账号已创建，临时密码为 admin，首次登录必须修改。';
});}
function confirm(account:Account,action:'reset'|'disable'|'enable'|'delete'){pending.value={account,action};confirmation.value='';menu.value='';error.value='';}
async function apply(){if(!pending.value)return;const target=pending.value;
 await run(async()=>{await request('auth/account-action',{method:'POST',body:JSON.stringify({userId:target.account.userId,action:target.action,confirmation:confirmation.value})});pending.value=null;notice.value=target.action==='reset'?'密码已重置为 admin，下次登录必须修改，原登录会话和 Agent 授权已撤销。':'账号状态已更新';});
}
function familyLabel(account:Account){return account.families.map(f=>`${families.value.find(item=>item.id===f.familyId)?.name||'家庭'} · ${{owner:'所有者',admin:'管理员',member:'成员'}[f.role]||f.role}`).join('；')||'尚未分配家庭';}
onMounted(()=>void load());
</script>
<template>
 <section class="accounts-manager" aria-label="本地账号管理">
  <header class="accounts-heading"><div><h3>本地账号管理 <small>{{total}}</small></h3><p class="muted">管理登录账号与家庭权限，保留库存和操作历史。</p></div><button class="primary-button" type="button" :disabled="busy" @click="edit(null)"><Plus :size="16"/>新增账号</button></header>
  <div class="account-toolbar"><label class="account-search"><Search :size="16"/><input v-model="search" :disabled="busy" aria-label="搜索账号" placeholder="搜索账号"/></label><FormSelect v-model="filter" :disabled="busy" aria-label="账号状态筛选" :options="[{value:'all',label:'全部状态'},{value:'active',label:'已启用'},{value:'disabled',label:'已停用'}]"/></div>
  <p v-if="error&&!editorOpen&&!pending" class="form-error" role="alert">{{error}}</p><p v-if="notice" class="account-notice" role="status">{{notice}}</p>
  <div class="account-list">
   <article v-for="account in accounts" :key="account.userId" class="account-row">
    <div class="account-identity"><div class="account-name"><strong>{{account.displayName}}</strong><span v-if="account.isAdmin" class="account-tag">管理员</span></div><span class="account-username">{{account.username}}</span></div>
    <div class="account-detail"><span class="account-status" :class="{disabled:account.disabled,warning:!account.disabled&&account.mustChangePassword}">{{account.disabled?'已停用':account.mustChangePassword?'待修改密码':'已启用'}}</span><span class="account-families" :title="familyLabel(account)"><Users :size="13"/>{{familyLabel(account)}}</span></div>
    <div class="account-actions"><button class="secondary-action" type="button" :disabled="busy" :aria-label="`编辑账号 ${account.username}`" @click="edit(account)">编辑</button><div class="account-more" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node)&& (menu='')" @keydown.esc="menu=''">
     <button class="icon-button" type="button" :disabled="busy" :aria-label="`更多操作 ${account.username}`" :aria-expanded="menu===account.userId" @click="menu=menu===account.userId?'':account.userId"><MoreHorizontal :size="18"/></button>
     <div v-if="menu===account.userId" class="account-menu"><button type="button" :disabled="account.disabled" :aria-label="`重置密码 ${account.username}`" @click="confirm(account,'reset')">重置密码</button><template v-if="!account.isAdmin"><button type="button" :aria-label="`${account.disabled?'启用':'停用'}账号 ${account.username}`" @click="confirm(account,account.disabled?'enable':'disable')">{{account.disabled?'启用账号':'停用账号'}}</button><button class="danger-action" type="button" :aria-label="`删除账号 ${account.username}`" @click="confirm(account,'delete')">删除账号</button></template></div>
    </div></div>
   </article>
   <p v-if="!accounts.length" class="muted account-empty">{{loading?'正在读取账号…':'没有符合条件的账号'}}</p>
  </div>
  <ListPagination :error="error" label="账号分页" :page="page" :total="total" :page-size="pageSize" :pending="loading||busy" @update:page="next=>load(next,next===page+1)" />
  <ModalFrame panel-class="settings-dialog" :open="editorOpen" :busy="busy" :title="editing?'编辑账号':'新增普通账号'" @close="closeEditor">
   <form class="account-editor" @submit.prevent="save">
    <p v-if="error" class="form-error" role="alert">{{error}}</p>
    <div class="account-fields"><label class="field"><span>用户名</span><input v-model.trim="editUsername" :aria-label="editing?'编辑用户名':'新账号用户名'" required pattern="[A-Za-z0-9._-]{3,64}" minlength="3" maxlength="64" autocomplete="off" :disabled="busy"/><small class="muted">3–64 位字母、数字、点、下划线或短横线</small></label><label class="field"><span>显示名称</span><input v-model.trim="editDisplayName" :aria-label="editing?'编辑显示名称':'新账号显示名称'" required maxlength="40" :disabled="busy"/></label></div>
    <p v-if="!editing" class="muted">临时密码为 admin，首次登录必须修改。新账号仅能访问下方分配的家庭。</p>
    <h3>家庭权限</h3><p class="muted">设为所有者会将原所有者转为家庭管理员。移除原所有者前，请先让其他账号接管。</p>
    <p v-if="editing?.disabled" class="muted">账号已停用，启用后可调整家庭权限。</p>
    <div class="account-family-list"><label v-for="family in families" :key="family.id" class="account-family"><span>{{family.name}}</span><FormSelect :model-value="roles[family.id]||''" :aria-label="`家庭角色 ${family.name}`" :disabled="busy||editing?.disabled||family.ownerUserId===editing?.userId" :options="[{value:'',label:'未加入'},{value:'member',label:'成员'},{value:'admin',label:'家庭管理员'},{value:'owner',label:'所有者'}]" @update:model-value="roles[family.id]=String($event)"/></label><p v-if="!families.length" class="muted">暂无家庭，可稍后再分配。</p></div>
    <footer class="account-buttons"><button class="secondary-action" type="button" :disabled="busy" @click="closeEditor">取消</button><button class="primary-button" type="submit" :disabled="busy">{{busy?'正在保存…':editing?'保存账号设置':'创建账号'}}</button></footer>
   </form>
  </ModalFrame>
  <ModalFrame panel-class="settings-dialog" :open="Boolean(pending)" :busy="busy" :title="pending?`${{reset:'重置密码',disable:'停用账号',enable:'启用账号',delete:'删除账号'}[pending.action]} · ${pending.account.displayName}`:''" compact @close="pending=null">
   <form v-if="pending" class="account-editor" @submit.prevent="apply">
    <p v-if="error" class="form-error" role="alert">{{error}}</p>
    <p v-if="pending.action==='reset'">重置后临时密码为 admin，必须改密后才能使用；此账号原登录会话和 Agent 授权会撤销。</p>
    <p v-else-if="pending.action==='disable'">停用将退出此账号的所有登录，并撤销 Agent 授权。家庭权限和库存记录保留。</p>
    <p v-else-if="pending.action==='enable'">启用后可重新登录；已撤销的会话和 Agent 授权不会恢复。</p>
    <template v-else><p>删除登录账号及其家庭关联，库存与操作历史保留。家庭所有者需先转交所有权。删除后无法恢复该登录身份。</p><label class="field"><span>输入 {{pending.account.username}} 确认删除</span><input v-model="confirmation" aria-label="删除账号确认用户名" required :disabled="busy"/></label></template>
    <footer class="account-buttons"><button class="secondary-action" type="button" :disabled="busy" @click="pending=null">取消</button><button class="primary-button" type="submit" :disabled="busy||(pending.action==='delete'&&confirmation!==pending.account.username)">确认{{{reset:'重置',disable:'停用',enable:'启用',delete:'删除'}[pending.action]}}</button></footer>
   </form>
  </ModalFrame>
 </section>
</template>
<style scoped>
.accounts-manager{margin-top:24px;border-top:1px solid var(--line);padding-top:18px;min-width:0}h3{font-size:15px;margin:0}h3 small{font-weight:400;color:var(--muted);margin-left:6px}.muted{color:var(--muted);font-size:12px;line-height:1.6}.accounts-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.accounts-heading p{margin:6px 0}.accounts-heading button{flex-shrink:0;display:flex;align-items:center;gap:6px}.account-toolbar{display:grid;grid-template-columns:minmax(0,1fr) 140px;gap:10px;margin:16px 0}.account-search{display:flex;align-items:center;gap:8px;flex:1;min-width:0;border:1px solid var(--line);border-radius:8px;padding:0 10px;color:var(--muted)}.account-search input{border:0;background:transparent;padding:9px 0;min-width:0;width:100%;outline:none}.account-search:focus-within{outline:2px solid var(--green)}.account-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:8px;min-width:0}
.account-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'identity actions' 'detail detail';gap:9px 10px;align-items:center;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface);min-width:0}
.account-row:has(.account-menu){z-index:2}
.account-identity{grid-area:identity;display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
.account-name{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0}
.account-name strong{font-size:13px;font-weight:550;line-height:1.5;overflow-wrap:anywhere}
.account-username{font-size:var(--type-caption);line-height:1.5;color:var(--muted)}
.account-tag{font-size:var(--type-caption);line-height:1.5;color:var(--green);background:var(--green-soft);padding:1px 5px;border-radius:4px;white-space:nowrap}
.account-detail{grid-area:detail;display:flex;align-items:flex-start;gap:7px;min-width:0;font-size:var(--type-caption);line-height:1.6;color:var(--muted)}
.account-status{flex:none;padding:1px 5px;border-radius:4px;font-size:var(--type-caption);line-height:1.6;color:var(--green);background:var(--green-soft);white-space:nowrap}
.account-status.disabled{color:var(--muted);background:var(--surface-soft)}
.account-status.warning{color:var(--amber);background:var(--amber-soft)}
.account-families{flex:1;min-width:0;overflow-wrap:anywhere}
.account-families svg{vertical-align:-2px;margin-right:4px}
.account-actions{grid-area:actions;display:flex;align-items:center;align-self:start;gap:2px;flex:none}
.account-actions>.secondary-action{min-height:30px;padding:4px 8px;font-size:var(--type-caption)}
.account-actions .icon-button{width:28px;min-width:28px;height:30px;min-height:30px;flex-basis:28px}
.account-more{position:relative}.account-menu{position:absolute;right:0;top:100%;z-index:20;min-width:130px;padding:4px;border:1px solid var(--line);border-radius:8px;background:var(--surface);box-shadow:0 6px 20px #0002}.account-menu button{display:block;width:100%;border:0;background:transparent;text-align:left;padding:10px;border-radius:5px;color:var(--text);cursor:pointer}.account-menu button:hover{background:var(--surface-soft)}.account-menu button:disabled{opacity:.45;cursor:default}.account-menu .danger-action{color:var(--red)}.account-editor{display:grid;gap:14px;padding:0 22px 20px}.account-editor p{margin:0;font-size:12px;line-height:1.7}.account-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.account-family-list{display:grid;gap:8px}.account-family{display:grid;grid-template-columns:minmax(0,1fr) 150px;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line)}.account-family>span{font-size:13px;overflow-wrap:anywhere}.account-buttons{display:flex;justify-content:flex-end;gap:8px;padding-top:6px}.account-notice{font-size:12px;line-height:1.6}.account-empty{padding:16px;text-align:center}@media(max-width:760px){.account-fields{grid-template-columns:minmax(0,1fr)}.accounts-heading{align-items:flex-start;gap:8px}.accounts-heading>div{min-width:0}.accounts-heading p{font-size:var(--type-caption);margin:4px 0}.accounts-heading h3{font-size:14px}.account-toolbar{gap:8px}.account-search input{font-size:14px;padding:8px 0}.account-row{padding:10px;gap:8px}.account-list{grid-template-columns:minmax(0,1fr)}.account-menu{min-width:124px}.account-menu button{min-height:34px;padding:7px 9px;font-size:12px}}
</style>
