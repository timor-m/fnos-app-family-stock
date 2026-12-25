<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue';
import {Archive,Upload,Download,Trash2,ShieldCheck,CheckCircle2,CircleX,LoaderCircle,History,FileArchive,ChevronDown} from '@lucide/vue';
import {readListPage} from '../utils/list-loading';
import {request,apiUrl} from '../utils/api';
import FormSelect from './form/FormSelect.vue';
import ListPagination from './ListPagination.vue';
import {formatDateTime} from '../utils/format';
type Manifest={sourceDeployment?:string;appVersion:string;schemaVersion:number;createdAt:string;fileCount:number;totalBytes:number;counts:Record<string,number>};
type Job={id:string;createdAt:string;kind:string;status:'running'|'complete'|'failed';phase:string;error?:string;result?:{backupId?:string;validationId?:string;manifest?:Manifest;sameInstallation?:boolean;expiresAt?:string;rollbackBackupId?:string;reassignmentRequired?:boolean}};
type Family={id:string;name:string;ownerId:string;historicalMembers:Array<{historicalId:string;sourceId:string;name:string;role:string}>;members:Array<{userId:string;name:string;role:string}>};
type Page={page:number;pageSize:number;total:number};
type State={localAccounts?:boolean;maintenance?:string|null;backups:Array<{id:string;kind:string;createdAt:string;bytes:number;manifest:Manifest}>;running:Job|null;recentJobs?:Job[];pagination?:{backups:Page;jobs:Page};recovery:{restoreId:string;families:Family[];documentProfiles?:Array<{id:string;name:string;ownerName:string;pending:boolean}>;wardrobes?:Array<{id:string;name:string;ownerName:string;pending:boolean}>;users:Array<{id:string;name:string}>}|null;limits:{compressed:number;expanded:number;files:number}};
const directory=ref<Array<{userId:string;username:string;displayName:string}>>([]);
const deploymentNames:Record<string,string>={fnos:'飞牛',docker:'Docker',standalone:'独立部署'};
const emit=defineEmits<{changed:[]}>();
const state=ref<State|null>(null);const job=ref<Job|null>(null);const error=ref('');const message=ref('');const busy=ref(false);
const validation=ref<Job['result']|null>(null);const mode=ref('migration');const confirmation=ref('');const file=ref<File|null>(null);
const locked=computed(()=>busy.value||job.value?.status==='running'||Boolean(state.value?.maintenance));
const pendingDelete=ref('');
const backupPage=ref(1),jobsPage=ref(1),loading=ref(false);
const assignment=ref({familyId:'',userId:'',displayName:'',role:'member'});
const documentAssignment=ref({documentProfileId:'',userId:'',displayName:''});
const pendingDocuments=computed(()=>state.value?.recovery?.documentProfiles?.filter(item=>item.pending)||[]);
const wardrobeAssignment=ref({wardrobeProfileId:'',userId:'',displayName:''});
const pendingWardrobes=computed(()=>state.value?.recovery?.wardrobes?.filter(item=>item.pending)||[]);
let timer:ReturnType<typeof setTimeout>|null=null;let disposed=false;let sequence=0;let controller:AbortController|undefined;
function refreshPage(){window.location.reload();}
function size(value:number){return value>=1024**3?`${(value/1024**3).toFixed(2)} GB`:value>=1024**2?`${(value/1024**2).toFixed(1)} MB`:`${Math.ceil(value/1024)} KB`;}
const roleNames:Record<string,string>={owner:'所有者',admin:'管理员',member:'成员'};
async function load(target?:{kind:'backups'|'jobs';page:number}){
  const seq=++sequence;controller?.abort();const own=new AbortController();controller=own;loading.value=true;
  try{
    const backupsTarget=target?.kind==='backups'?target.page:backupPage.value,jobsTarget=target?.kind==='jobs'?target.page:jobsPage.value;
    const params=new URLSearchParams({page:String(backupsTarget),pageSize:'20',jobsPage:String(jobsTarget),jobsPageSize:'20'});
    const next=await request<State>(`backups?${params}`,{signal:own.signal});if(disposed||seq!==sequence)return;
    const previous=state.value;
    const [backups,jobs]=await Promise.all([
      readListPage(async n=>{const data=n===backupsTarget?next:await request<State>(`backups?${new URLSearchParams({...Object.fromEntries(params),page:String(n)})}`,{signal:own.signal});return {...(data.pagination?.backups||{page:n,pageSize:20,total:data.backups.length}),items:data.backups};},backupsTarget,previous?.backups||[],item=>item.id,target?.kind==='backups'&&target.page===backupPage.value+1),
      readListPage(async n=>{const data=n===jobsTarget?next:await request<State>(`backups?${new URLSearchParams({...Object.fromEntries(params),jobsPage:String(n)})}`,{signal:own.signal});return {...(data.pagination?.jobs||{page:n,pageSize:20,total:data.recentJobs?.length||0}),items:data.recentJobs||[]};},jobsTarget,previous?.recentJobs||[],item=>item.id,target?.kind==='jobs'&&target.page===jobsPage.value+1)
    ]);
    if(disposed||seq!==sequence)return;
    state.value={...next,backups:backups.items,recentJobs:jobs.items};backupPage.value=next.pagination?.backups.page||backupPage.value;jobsPage.value=next.pagination?.jobs.page||jobsPage.value;
    if(next.localAccounts&&next.recovery){const accounts=await request<typeof directory.value>('auth/directory',{signal:own.signal});if(disposed||seq!==sequence)return;directory.value=accounts;}
    if(next.recovery&&!assignment.value.familyId)assignment.value.familyId=next.recovery.families[0]?.id||'';
    if(!pendingDocuments.value.some(item=>item.id===documentAssignment.value.documentProfileId))documentAssignment.value.documentProfileId=pendingDocuments.value[0]?.id||'';
    if(!pendingWardrobes.value.some(item=>item.id===wardrobeAssignment.value.wardrobeProfileId))wardrobeAssignment.value.wardrobeProfileId=pendingWardrobes.value[0]?.id||'';
    if(next.running){job.value=next.running;poll();}
  }catch(err){if(!own.signal.aborted&&seq===sequence)throw err;}
  finally{if(seq===sequence)loading.value=false;}
}
function changePage(kind:'backups'|'jobs',page:number){
  if(loading.value||busy.value)return;pendingDelete.value='';error.value='';
  void load({kind,page}).catch(err=>{error.value=err instanceof Error?err.message:'读取备份列表失败';});
}
function poll(){if(timer)clearTimeout(timer);timer=setTimeout(()=>void checkJob(),1000);}
async function checkJob(){
  if(disposed||!job.value)return;
  try{
    const next=await request<Job>(`backups/jobs/${job.value.id}`);if(disposed)return;job.value=next;if(next.status!=='failed')error.value='';
    if(next.status==='running'){poll();return;}
    busy.value=false;
    if(next.status==='failed')error.value=next.error||'任务失败';
    else if(next.kind==='validate'){validation.value=next.result||null;mode.value='migration';confirmation.value='';message.value='校验通过。请核对来源、数据数量及恢复方式。';}
    else if(next.kind==='export')message.value='备份包已生成，可从下方列表下载。';
    else if(next.kind==='restore'){validation.value=null;confirmation.value='';message.value='恢复完成。自动任务与外部连接已停用，请核对数据和配置。';emit('changed');}
    if(next.kind==='export'||next.kind==='restore')backupPage.value=1;jobsPage.value=1;await load();
  }catch(err){error.value=err instanceof Error?err.message:'读取任务进度失败';if(!disposed)poll();}
}
async function start(path:string,body?:unknown){
  busy.value=true;error.value='';message.value='';
  try{job.value=await request<Job>(path,{method:'POST',body:JSON.stringify(body||{})});poll();}
  catch(err){busy.value=false;error.value=err instanceof Error?err.message:'任务启动失败';}
}
async function validate(){
  if(!file.value)return;busy.value=true;error.value='';message.value='正在上传备份包…';validation.value=null;
  try{job.value=await request<Job>('backups/validate',{method:'POST',headers:{'content-type':'application/gzip'},body:file.value});message.value='上传完成，正在校验。';poll();}
  catch(err){busy.value=false;message.value='';error.value=err instanceof Error?err.message:'上传失败';}
}
function selectFile(event:Event){error.value='';file.value=(event.target as HTMLInputElement).files?.[0]||null;validation.value=null;confirmation.value='';if(file.value&&file.value.size>2*1024**3){error.value='备份包超过 2 GB 上限';file.value=null;}}
async function removeBackup(id:string){
  busy.value=true;error.value='';
  try{await request(`backups/${id}`,{method:'DELETE'});pendingDelete.value='';await load();}
  catch(err){error.value=err instanceof Error?err.message:'删除备份失败';}
  finally{busy.value=false;}
}
async function assign(){
  busy.value=true;error.value='';message.value='';
  try{await request('backups/assign',{method:'POST',body:JSON.stringify(assignment.value)});message.value='家庭数据权限已分配，历史操作人保持原记录。';assignment.value.userId='';assignment.value.displayName='';await load();emit('changed');}
  catch(err){error.value=err instanceof Error?err.message:'分配失败';}
  finally{busy.value=false;}
}
async function assignDocument(){
 busy.value=true;error.value='';message.value='';
 try{await request('backups/assign',{method:'POST',body:JSON.stringify(documentAssignment.value)});documentAssignment.value.userId='';documentAssignment.value.displayName='';message.value='证照档案已分配，原共享已清除，请由新所有者重新授权。';await load();emit('changed');}
 catch(err){error.value=err instanceof Error?err.message:'证照档案分配失败';}finally{busy.value=false;}
}
async function assignWardrobe(){
 busy.value=true;error.value='';message.value='';
 try{await request('backups/assign',{method:'POST',body:JSON.stringify(wardrobeAssignment.value)});wardrobeAssignment.value.userId='';wardrobeAssignment.value.displayName='';message.value='个人衣橱已交给所选账号，其他账号仍无法查看。';await load();emit('changed');}
 catch(err){error.value=err instanceof Error?err.message:'衣橱分配失败';}finally{busy.value=false;}
}
onMounted(()=>void load().catch(err=>{error.value=err instanceof Error?err.message:'读取备份状态失败';}));
onUnmounted(()=>{disposed=true;++sequence;controller?.abort();if(timer)clearTimeout(timer);});
</script>
<template>
  <section class="backup-settings-panel" aria-label="备份与恢复设置">
    <p v-if="error" class="form-error backup-notice" role="alert">{{ error }}</p>
    <p v-if="message" class="backup-message backup-notice" role="status"><LoaderCircle v-if="busy" :size="16" class="spin-icon" aria-hidden="true"/><CheckCircle2 v-else :size="16" aria-hidden="true"/>{{ message }}</p>
    <div v-if="job&&(job.status!=='complete'||!message)" class="backup-job backup-notice" :class="{'is-failed':job.status==='failed'}" role="status">
      <LoaderCircle v-if="job.status==='running'" :size="18" class="spin-icon" aria-hidden="true"/><CircleX v-else-if="job.status==='failed'" :size="18" aria-hidden="true"/><CheckCircle2 v-else :size="18" aria-hidden="true"/>
      <div><strong>{{ job.status==='running'?'正在处理':job.status==='complete'?'任务完成':'任务失败' }}</strong><span>{{ job.phase }}</span></div>
      <button v-if="job.status==='failed'" type="button" class="secondary-action" @click="load()">刷新状态</button>
    </div>
    <p v-if="state?.maintenance && !state.running" class="form-warning backup-notice">应用保持维护状态，恢复尚未完成。请保留数据目录，检查磁盘及权限后重启应用重试回滚。</p>
    <p v-if="loading&&!state" class="backup-empty" role="status">正在读取备份…</p>
    <template v-if="state">
      <div class="backup-actions-grid">
        <article class="backup-block backup-export">
          <header class="backup-card-heading"><span class="backup-symbol"><Archive :size="20" aria-hidden="true"/></span><div><h3>生成备份</h3><p>将物品、图片和家庭信息完整保存</p></div></header>
          <div class="backup-export-action"><button class="primary-button" type="button" :disabled="locked" @click="start('backups/export')"><Archive :size="15" aria-hidden="true"/>生成完整备份</button><span>完成后可在下方下载</span></div>
          <details class="backup-explanation"><summary>备份包含哪些内容<ChevronDown :size="14" aria-hidden="true"/></summary><div><p>包含数据库、物品图片、药品记录、设备与保修档案、家庭与成员信息、配置及加密密钥。OCR 环境和模型可在新设备重新安装，Docker 登录账号和密码不包含在内。</p><p>备份含访问配置和密钥，请妥善保存。生成期间会暂停其他数据操作，并等待正在执行的任务结束。</p></div></details>
        </article>
        <article class="backup-block backup-restore">
          <header class="backup-card-heading"><span class="backup-symbol"><Upload :size="20" aria-hidden="true"/></span><div><h3>从文件恢复</h3><p>先上传校验，确认后再恢复数据</p></div></header>
          <div class="backup-upload-row">
            <label class="backup-file-picker" :class="{'is-disabled':locked}"><FileArchive :size="19" aria-hidden="true"/><span><strong :title="file?.name">{{file?.name||'选择家藏备份包'}}</strong><small>{{file?size(file.size):'.tar.gz / .tgz · 最大 2 GB'}}</small></span><input type="file" accept=".gz,.tgz" aria-label="选择家藏备份包" :disabled="locked" @change="selectFile"/></label>
            <button class="secondary-action" type="button" :disabled="!file||locked" @click="validate">上传并校验</button>
          </div>
          <p class="backup-quiet-hint"><ShieldCheck :size="13" aria-hidden="true"/>校验文件完整性，不会替换当前数据</p>
        </article>
      </div>
      <article v-if="validation?.manifest" class="backup-block backup-preview">
        <header class="backup-card-heading"><span class="backup-symbol"><ShieldCheck :size="20" aria-hidden="true"/></span><div><h3>校验通过</h3><p>核对备份信息，选择恢复方式</p></div><span class="backup-badge">1 小时内有效</span></header>
        <dl class="backup-manifest"><div><dt>来源环境</dt><dd>{{deploymentNames[validation.manifest.sourceDeployment||'']||'旧版备份（未记录环境）'}}</dd></div><div><dt>备份时间</dt><dd>{{formatDateTime(validation.manifest.createdAt)}}</dd></div><div><dt>应用 / 数据版本</dt><dd>{{validation.manifest.appVersion}} / {{validation.manifest.schemaVersion}}</dd></div><div><dt>数据数量</dt><dd>{{validation.manifest.counts.families}} 个家庭 · {{validation.manifest.counts.products}} 个物品 · {{validation.manifest.counts.media_assets}} 张录入图片<template v-if="validation.manifest.counts.inventory_assets"> · {{validation.manifest.counts.inventory_assets}} 份设备与保修档案</template><template v-if="validation.manifest.counts.asset_maintenance"> · {{validation.manifest.counts.asset_maintenance}} 个维护项目</template><template v-if="validation.manifest.counts.recycled_records"> · {{validation.manifest.counts.recycled_records}} 条回收站记录</template><template v-if="validation.manifest.counts.documents"> · {{validation.manifest.counts.documents}} 份证照</template><template v-if="validation.manifest.counts.wardrobe_profiles"> · {{validation.manifest.counts.wardrobe_profiles}} 个衣橱 · {{validation.manifest.counts.wardrobe_items||0}} 件衣物</template></dd></div><div><dt>文件数量 / 展开大小</dt><dd>{{validation.manifest.fileCount}} / {{size(validation.manifest.totalBytes)}}</dd></div></dl>
        <form class="backup-restore-form" @submit.prevent="start('backups/restore',{validationId:validation?.validationId,mode,confirmation})">
          <div class="field"><span>恢复方式</span><FormSelect v-model="mode" aria-label="恢复方式" :disabled="locked" :options="[{value:'migration',label:'换系统 / 设备恢复'},...(validation.sameInstallation?[{value:'same',label:'本机恢复，保留原成员关系'}]:[])]"/></div>
          <p v-if="mode==='migration'" class="backup-mode-description">所有家庭先交给当前管理员，再按新系统账号重新分配。旧账号仅保留为历史身份，历史操作人不改写。Docker 现有账号、密码和会话保持有效，备份中的飞牛账号不会变成登录账号。</p><p v-else class="backup-mode-description">仅适用于同一安装。保留原家庭成员关系，并确保当前设备管理员可管理恢复的数据。</p>
          <div class="form-warning backup-restore-warning"><strong>恢复将替换当前数据、图片和密钥</strong><ul><li>先完整备份当前数据，失败时自动回滚；恢复前会再次校验。</li><li>恢复后 AI 自动识别、推送和 MCP 默认停用，旧授权撤销。</li><li>未完成任务转为待核对，请恢复后检查。</li></ul></div>
          <label class="field"><span>输入“恢复数据”确认</span><input v-model="confirmation" aria-label="恢复数据确认" required autocomplete="off" placeholder="恢复数据" :disabled="locked"/></label>
          <button class="primary-button" type="submit" :disabled="confirmation!=='恢复数据'||locked">备份当前数据并恢复</button>
        </form>
      </article>
      <button v-if="job?.kind==='restore'&&job.status==='complete'" class="primary-button" type="button" @click="refreshPage">刷新并核对恢复后的数据</button>
      <article v-if="state.recovery?.families.length" class="backup-block">
        <header class="backup-card-heading"><span class="backup-symbol"><ShieldCheck :size="20" aria-hidden="true"/></span><div><h3>迁移数据重新分配</h3><p>按家庭重新授权，历史操作人保持原记录</p></div></header>
        <p class="backup-mode-description">只有当前成员可以访问。{{state.localAccounts?'请选择目标 Docker 中已启用的账号，原飞牛用户 ID 不会自动匹配。':'目标用户可在“我的”页面查看自己的新系统用户 ID。'}}</p>
        <article v-for="family in state.recovery.families" :key="family.id" class="backup-family"><h4>{{family.name}}</h4><p>当前成员：{{family.members.map(member=>`${member.name}（${member.userId}，${roleNames[member.role]}）`).join('；')||'暂无成员'}}</p><details><summary>原成员信息（供管理员核对）</summary><p v-for="member in family.historicalMembers" :key="member.historicalId">{{member.name}} · 原 ID {{member.sourceId}} · {{roleNames[member.role]}}</p></details></article>
        <a v-if="state.localAccounts" class="secondary-action backup-account-link" href="account">管理账号</a>
        <form class="form-grid backup-assignment" @submit.prevent="assign">
          <div class="field span-2"><span>分配哪个家庭</span><FormSelect v-model="assignment.familyId" aria-label="分配哪个家庭" :disabled="busy" :options="state.recovery.families.map(family=>({value:family.id,label:family.name}))"/></div>
          <div v-if="state.localAccounts" class="field span-2"><span>目标本地账号</span><FormSelect v-model="assignment.userId" aria-label="目标本地账号" :disabled="busy" :options="[{value:'',label:'请选择已启用的账号'},...directory.map(account=>({value:account.userId,label:`${account.displayName}（${account.username}）`}))]"/></div>
          <label v-else class="field"><span>新系统用户 ID</span><input v-model.trim="assignment.userId" list="backup-users" required maxlength="128" :disabled="busy"/></label><datalist id="backup-users"><option v-for="user in state.recovery.users" :key="user.id" :value="user.id">{{user.name}}</option></datalist>
          <label v-if="!state.localAccounts" class="field"><span>用户昵称（新用户选填）</span><input v-model.trim="assignment.displayName" maxlength="80" :disabled="busy"/></label>
          <div class="field span-2"><span>分配角色</span><FormSelect v-model="assignment.role" aria-label="分配角色" :disabled="busy" :options="[{value:'member',label:'成员'},{value:'admin',label:'家庭管理员'},{value:'owner',label:'移交家庭所有权'}]"/></div>
          <button class="primary-button" type="submit" :disabled="locked||!assignment.userId">分配家庭数据权限</button>
        </form>
      </article>
      <article v-if="state.recovery?.wardrobes?.length" class="backup-block">
        <header class="backup-card-heading"><span class="backup-symbol"><ShieldCheck :size="20" aria-hidden="true"/></span><div><h3>个人衣橱重新分配</h3><p>请核对原持有人，再将独立衣橱交给新账号</p></div></header>
        <p class="backup-mode-description">衣橱按登录账号隔离，家庭权限不会授予个人衣橱访问权。分配完成后，仅所选账号可以查看。</p>
        <div v-for="item in state.recovery.wardrobes" :key="item.id" class="backup-family"><h4>{{item.name}}</h4><p>{{item.pending?'原持有人':'当前持有人'}}：{{item.ownerName}} · {{item.pending?'待分配':'已分配'}}</p></div>
        <form v-if="pendingWardrobes.length" class="form-grid backup-assignment" @submit.prevent="assignWardrobe">
          <div class="field span-2"><span>待分配衣橱</span><FormSelect v-model="wardrobeAssignment.wardrobeProfileId" aria-label="待分配衣橱" :disabled="busy" :options="pendingWardrobes.map(item=>({value:item.id,label:`${item.name} · ${item.ownerName}`}))"/></div>
          <div v-if="state.localAccounts" class="field span-2"><span>新持有人</span><FormSelect v-model="wardrobeAssignment.userId" aria-label="衣橱新持有人" :disabled="busy" :options="[{value:'',label:'请选择已启用的账号'},...directory.map(account=>({value:account.userId,label:`${account.displayName}（${account.username}）`}))]"/></div>
          <label v-else class="field"><span>新持有人用户 ID</span><input v-model.trim="wardrobeAssignment.userId" required maxlength="128" :disabled="busy"/></label>
          <label v-if="!state.localAccounts" class="field"><span>用户昵称（选填）</span><input v-model.trim="wardrobeAssignment.displayName" maxlength="80" :disabled="busy"/></label>
          <button class="primary-button" type="submit" :disabled="locked||!wardrobeAssignment.userId||!wardrobeAssignment.wardrobeProfileId">分配个人衣橱</button>
        </form>
      </article>
      <article v-if="state.recovery?.documentProfiles?.length" class="backup-block">
        <header class="backup-card-heading"><span class="backup-symbol"><ShieldCheck :size="20" aria-hidden="true"/></span><div><h3>证照档案重新分配</h3><p>按原所有者核对，将人员档案及其证照交给新账号</p></div></header>
        <p class="backup-mode-description">同名账号和家庭管理员不会自动获得证照访问权。跨设备恢复已清除旧共享，分配后由新所有者重新授权。</p>
        <div v-for="item in state.recovery.documentProfiles" :key="item.id" class="backup-family"><h4>{{item.name}}</h4><p>{{item.pending?'原所有者':'当前所有者'}}：{{item.ownerName}} · {{item.pending?'待分配':'已分配'}}</p></div>
        <form v-if="pendingDocuments.length" class="form-grid backup-assignment" @submit.prevent="assignDocument">
          <div class="field span-2"><span>待分配证照档案</span><FormSelect v-model="documentAssignment.documentProfileId" aria-label="待分配证照档案" :disabled="busy" :options="pendingDocuments.map(item=>({value:item.id,label:`${item.name} · ${item.ownerName}`}))"/></div>
          <div v-if="state.localAccounts" class="field span-2"><span>新所有者</span><FormSelect v-model="documentAssignment.userId" aria-label="证照档案新所有者" :disabled="busy" :options="[{value:'',label:'请选择已启用的账号'},...directory.map(account=>({value:account.userId,label:`${account.displayName}（${account.username}）`}))]"/></div>
          <label v-else class="field"><span>新所有者用户 ID</span><input v-model.trim="documentAssignment.userId" required maxlength="128" :disabled="busy"/></label>
          <label v-if="!state.localAccounts" class="field"><span>用户昵称（选填）</span><input v-model.trim="documentAssignment.displayName" maxlength="80" :disabled="busy"/></label>
          <button class="primary-button" type="submit" :disabled="locked||!documentAssignment.userId||!documentAssignment.documentProfileId">分配证照档案</button>
        </form>
      </article>
      <article class="backup-block backup-library">
        <header class="backup-card-heading"><span class="backup-symbol"><FileArchive :size="20" aria-hidden="true"/></span><div><h3>备份文件 <small>{{state.pagination?.backups.total??state.backups.length}}</small></h3><p>下载到其他设备，或清理不再需要的备份</p></div></header>
        <div v-if="state.backups.length" class="backup-list">
          <article v-for="backup in state.backups" :key="backup.id" class="backup-file-row">
            <span class="backup-file-icon"><FileArchive :size="19" aria-hidden="true"/></span>
            <div class="backup-file-info"><strong>{{backup.kind==='before-restore'?'恢复前自动备份':'手动备份'}}</strong><small><time :datetime="backup.createdAt">{{formatDateTime(backup.createdAt)}}</time><span>{{size(backup.bytes)}}</span><span v-if="backup.manifest.appVersion">v{{backup.manifest.appVersion}}</span></small></div>
            <div class="backup-file-actions"><a class="secondary-action" :href="apiUrl(`backups/${backup.id}/download`)" aria-label="下载备份" download><Download :size="14" aria-hidden="true"/><span>下载</span></a><button v-if="pendingDelete!==backup.id" class="backup-delete" type="button" :disabled="locked" aria-label="删除备份" title="删除备份" @click="pendingDelete=backup.id"><Trash2 :size="15" aria-hidden="true"/></button></div>
            <div v-if="pendingDelete===backup.id" class="backup-delete-confirm"><span>确认删除此备份文件？</span><button class="secondary-action backup-danger" type="button" :disabled="busy" @click="removeBackup(backup.id)">确认删除</button><button class="secondary-action" type="button" :disabled="busy" @click="pendingDelete=''">取消</button></div>
          </article>
        </div>
        <div v-else class="backup-empty"><Archive :size="25" aria-hidden="true"/><strong>还没有备份</strong><span>生成一份完整备份，为家藏数据留个底</span></div>
        <ListPagination :error="error" :page="state.pagination?.backups.page||backupPage" :total="state.pagination?.backups.total??state.backups.length" :page-size="state.pagination?.backups.pageSize||20" :pending="loading||busy" label="备份文件分页" @update:page="changePage('backups',$event)"/>
      </article>
      <details v-if="state.recentJobs?.length" class="backup-block backup-job-history">
        <summary><History :size="17" aria-hidden="true"/><span>维护任务记录</span><small>{{state.pagination?.jobs.total??state.recentJobs.length}}</small><ChevronDown :size="15" class="backup-history-chevron" aria-hidden="true"/></summary>
        <div class="backup-history-list"><article v-for="recent in state.recentJobs" :key="recent.id"><span class="backup-job-state" :class="recent.status">{{recent.status==='complete'?'完成':recent.status==='failed'?'失败':'处理中'}}</span><div><strong>{{recent.kind==='restore'?'恢复':recent.kind==='export'?'备份':'校验'}}</strong><p>{{recent.phase}}<span v-if="recent.error"> · {{recent.error}}</span></p></div><time :datetime="recent.createdAt">{{formatDateTime(recent.createdAt)}}</time></article></div>
        <ListPagination :error="error" :page="state.pagination?.jobs.page||jobsPage" :total="state.pagination?.jobs.total??state.recentJobs.length" :page-size="state.pagination?.jobs.pageSize||20" :pending="loading||busy" label="维护任务分页" @update:page="changePage('jobs',$event)"/>
      </details>
    </template>
  </section>
</template>
<style scoped>
.backup-settings-panel{display:grid;gap:14px;min-width:0}.backup-settings-panel>button{justify-self:start}
.backup-block{min-width:0;margin:0;border:1px solid var(--line);border-radius:12px;background:var(--surface);padding:18px}
.backup-actions-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:stretch}
.backup-card-heading{display:flex;align-items:center;gap:10px;margin-bottom:16px;min-width:0}
.backup-symbol{display:grid;place-items:center;flex-shrink:0;width:38px;height:38px;border-radius:10px;background:var(--green-soft);color:var(--green)}
.backup-card-heading>div{min-width:0;flex:1}.backup-card-heading h3{margin:0;color:var(--text);font-size:14px;font-weight:650;line-height:1.5}
.backup-card-heading h3 small{margin-left:5px;font-size:var(--type-caption);color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.backup-card-heading p{margin:3px 0 0;color:var(--muted);font-size:var(--type-caption);line-height:1.5}
.backup-settings-panel :is(.primary-button,.secondary-action){display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;height:auto;padding:5px 8px;font-size:12px;line-height:1.4;border-radius:7px;text-decoration:none;white-space:normal}
.backup-export-action{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.backup-export-action>span{font-size:var(--type-caption);color:var(--muted)}
.backup-explanation{margin-top:16px;border-top:1px solid var(--line);padding-top:10px;font-size:var(--type-caption);color:var(--muted)}
.backup-explanation summary{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;list-style:none;line-height:1.6}
.backup-explanation summary::-webkit-details-marker,.backup-job-history>summary::-webkit-details-marker{display:none}
.backup-explanation[open] summary svg{transform:rotate(180deg)}.backup-explanation p{margin:9px 0 0;line-height:1.8}
.backup-upload-row{display:flex;align-items:center;gap:10px;min-width:0}.backup-upload-row>button{flex-shrink:0}
.backup-file-picker{position:relative;display:flex;align-items:center;gap:9px;min-width:0;flex:1;padding:10px;border:1px dashed var(--line-strong,var(--line));border-radius:8px;background:var(--surface-soft);color:var(--green);cursor:pointer}
.backup-file-picker>span{display:grid;gap:3px;min-width:0}.backup-file-picker strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:500;color:var(--text)}
.backup-file-picker small{font-size:var(--type-caption);color:var(--muted)}.backup-file-picker>svg{flex-shrink:0}
.backup-file-picker input{position:absolute;width:1px;height:1px;opacity:0;clip-path:inset(50%);overflow:hidden}
.backup-file-picker:focus-within{outline:2px solid var(--green);outline-offset:2px}.backup-file-picker.is-disabled{opacity:.5;cursor:default}
.backup-quiet-hint{display:flex;align-items:flex-start;gap:5px;font-size:var(--type-caption);color:var(--muted);line-height:1.6;margin:9px 0 0}.backup-quiet-hint svg{flex-shrink:0;margin-top:1px}
.backup-notice{margin:0;border-radius:9px;padding:11px 12px;font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.backup-message,.backup-job{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--line);background:var(--green-soft);color:var(--green)}.backup-notice>svg{flex-shrink:0;margin-top:2px}
.backup-job>div{display:grid;gap:3px;flex:1;min-width:0}.backup-job strong{font-size:12px}.backup-job span{color:var(--muted);font-size:var(--type-caption)}.backup-job.is-failed{color:var(--red);background:var(--red-soft)}
.backup-library .backup-card-heading{margin-bottom:8px}
.backup-file-row{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid var(--line)}
.backup-file-icon{color:var(--muted);display:grid;place-items:center;width:30px;height:34px;background:var(--surface-soft);border-radius:7px}
.backup-file-info{min-width:0}.backup-file-info>strong{display:block;font-size:12px;font-weight:550;line-height:1.6}
.backup-file-info small{display:flex;align-items:center;flex-wrap:wrap;gap:3px 10px;margin-top:3px;color:var(--muted);font-size:var(--type-caption);line-height:1.6;font-variant-numeric:tabular-nums}
.backup-file-actions{display:flex;align-items:center;gap:6px;min-width:0}.backup-file-actions .secondary-action{white-space:nowrap}
.backup-delete{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer;flex-shrink:0}.backup-delete:hover:not(:disabled){background:var(--red-soft);color:var(--red)}.backup-delete:disabled{opacity:.4;cursor:default}
.backup-delete:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.backup-delete-confirm{grid-column:1/-1;display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-radius:8px;padding:9px 10px;background:var(--red-soft);font-size:var(--type-caption);color:var(--red)}
.backup-delete-confirm>span{flex:1;min-width:140px}.backup-danger{color:var(--red)}
.backup-empty{display:grid;justify-items:center;gap:7px;padding:26px 12px;text-align:center;color:var(--muted);font-size:var(--type-caption);line-height:1.6}.backup-empty strong{color:var(--text);font-size:12px;font-weight:500}
.backup-badge{padding:4px 7px;border-radius:6px;font-size:var(--type-caption);white-space:nowrap;color:var(--green);background:var(--green-soft)}
.backup-manifest{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:0;padding:14px;background:var(--surface-soft);border-radius:8px;overflow-wrap:anywhere}
.backup-manifest dt{font-size:var(--type-caption);color:var(--muted)}.backup-manifest dd{margin:5px 0 0;font-size:12px;line-height:1.6}
.backup-restore-form{display:grid;gap:12px;margin-top:18px;max-width:620px}.backup-mode-description{color:var(--muted);font-size:12px;line-height:1.8;margin:0 0 12px;overflow-wrap:anywhere}
.backup-restore-form .backup-mode-description,.backup-restore-form .form-warning{margin:0}.backup-restore-form>button{justify-self:start}
.backup-settings-panel .field{margin:0;min-width:0}.backup-settings-panel .field>span{font-size:12px;font-weight:550}
.backup-settings-panel .field input{height:36px;min-width:0;width:100%;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:13px}
.backup-settings-panel :deep(.form-select-trigger){height:36px;min-height:36px;border-radius:8px;font-size:13px}
.backup-family{padding:12px;background:var(--surface-soft);border-radius:9px;margin-top:12px;overflow-wrap:anywhere;font-size:var(--type-caption);line-height:1.8}.backup-family h4{font-size:13px;margin:0}.backup-family p{margin:6px 0}.backup-family summary{cursor:pointer;color:var(--muted)}
.backup-account-link{margin-top:12px}.backup-assignment{margin-top:14px;gap:12px;max-width:620px}.backup-assignment>button{justify-self:start}
.backup-job-history>summary{display:flex;align-items:center;gap:8px;list-style:none;cursor:pointer;font-size:13px;font-weight:550;line-height:1.5}.backup-job-history>summary>svg:first-child{color:var(--muted)}.backup-job-history>summary small{color:var(--muted);font-size:var(--type-caption);font-weight:400}.backup-history-chevron{margin-left:auto;color:var(--muted)}.backup-job-history[open] .backup-history-chevron{transform:rotate(180deg)}
.backup-history-list{margin-top:12px}.backup-history-list>article{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:start;gap:10px;padding:12px 0;border-bottom:1px solid var(--line);font-size:var(--type-caption);line-height:1.7}.backup-history-list strong{font-size:12px;font-weight:550}.backup-history-list p{margin:3px 0 0;color:var(--muted);overflow-wrap:anywhere}.backup-history-list time{color:var(--muted);font-size:var(--type-caption);font-variant-numeric:tabular-nums}
.backup-job-state{font-size:var(--type-caption);padding:2px 6px;background:var(--green-soft);color:var(--green);border-radius:5px}.backup-job-state.failed{color:var(--red);background:var(--red-soft)}.backup-job-state.running{color:var(--muted);background:var(--surface-soft)}
@media(max-width:1000px){.backup-actions-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:760px),(pointer:coarse){
 .backup-settings-panel{gap:12px}.backup-block{padding:14px;border-radius:10px}.backup-actions-grid{gap:12px;grid-template-columns:minmax(0,1fr)}
 .backup-card-heading{gap:10px;margin-bottom:12px}.backup-symbol{width:34px;height:34px;border-radius:9px}.backup-card-heading h3{font-size:14px}.backup-card-heading p{font-size:12px;line-height:1.6}
 .backup-settings-panel :is(.primary-button,.secondary-action){min-height:32px;padding:5px 8px;font-size:14px}
 .backup-export-action{gap:8px}.backup-export-action>span,.backup-explanation{font-size:12px}.backup-explanation{margin-top:12px}
 .backup-upload-row{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}.backup-upload-row>button{justify-self:end}
 .backup-file-picker{padding:12px;gap:10px}.backup-file-picker strong{font-size:14px}.backup-file-picker small,.backup-quiet-hint{font-size:12px}
 .backup-file-row{grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:12px 0}.backup-file-icon{display:none}.backup-file-info>strong{font-size:14px}.backup-file-info small{gap:2px 8px;font-size:12px}.backup-file-info small time{flex-basis:100%}.backup-file-actions{gap:4px}.backup-delete{width:32px;height:32px}
 .backup-delete-confirm{font-size:12px}.backup-delete-confirm>span{flex-basis:100%;min-width:0}
 .backup-file-actions .secondary-action{padding-inline:8px}.backup-file-actions .secondary-action span{font-size:14px}
 .backup-badge{font-size:var(--type-caption);white-space:normal;max-width:72px;text-align:center}
 .backup-manifest{grid-template-columns:minmax(0,1fr);gap:10px;padding:12px}.backup-manifest>div{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;align-items:baseline}.backup-manifest dt{font-size:12px}.backup-manifest dd{margin:0;font-size:13px}
 .backup-restore-form{gap:14px;margin-top:16px}.backup-mode-description{font-size:12px;line-height:1.7}.backup-settings-panel .field>span{font-size:14px}
 .backup-settings-panel .field input{height:38px;font-size:14px}.backup-settings-panel :deep(.form-select-trigger){height:38px;min-height:38px;font-size:14px}
 .backup-assignment{grid-template-columns:minmax(0,1fr)}.backup-assignment>.span-2{grid-column:auto}.backup-restore-form>button,.backup-assignment>button{justify-self:start}
 .backup-family{font-size:12px}.backup-family h4{font-size:14px}.backup-job-history>summary{font-size:14px}
 .backup-history-list>article{grid-template-columns:auto minmax(0,1fr);gap:6px 9px;font-size:12px}.backup-history-list strong{font-size:14px}.backup-history-list time{grid-column:2;font-size:12px}.backup-job-state{font-size:var(--type-caption)}
 .backup-empty{font-size:12px}.backup-empty strong{font-size:14px}
}
.backup-restore-warning{font-size:12px;line-height:1.7;padding:12px;border-radius:8px}.backup-restore-warning>strong{font-weight:600}.backup-restore-warning ul{margin:8px 0 0;padding-left:18px}.backup-restore-warning li+li{margin-top:4px}
.backup-settings-panel :is(button,a,input,summary):focus-visible{outline:2px solid var(--green);outline-offset:3px}

.spin-icon{animation:backup-spin 1s linear infinite}@keyframes backup-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin-icon{animation:none}}
</style>
