<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue';
import {request,apiUrl} from '../utils/api';
import FormSelect from './form/FormSelect.vue';
import {formatDateTime} from '../utils/format';
type Manifest={sourceDeployment?:string;appVersion:string;schemaVersion:number;createdAt:string;fileCount:number;totalBytes:number;counts:Record<string,number>};
type Job={id:string;createdAt:string;kind:string;status:'running'|'complete'|'failed';phase:string;error?:string;result?:{backupId?:string;validationId?:string;manifest?:Manifest;sameInstallation?:boolean;expiresAt?:string;rollbackBackupId?:string;reassignmentRequired?:boolean}};
type Family={id:string;name:string;ownerId:string;historicalMembers:Array<{historicalId:string;sourceId:string;name:string;role:string}>;members:Array<{userId:string;name:string;role:string}>};
type State={localAccounts?:boolean;maintenance?:string|null;backups:Array<{id:string;kind:string;createdAt:string;bytes:number;manifest:Manifest}>;running:Job|null;recentJobs?:Job[];recovery:{restoreId:string;families:Family[];users:Array<{id:string;name:string}>}|null;limits:{compressed:number;expanded:number;files:number}};
const directory=ref<Array<{userId:string;username:string;displayName:string}>>([]);
const deploymentNames:Record<string,string>={fnos:'飞牛',docker:'Docker',standalone:'独立部署'};
const emit=defineEmits<{changed:[]}>();
const state=ref<State|null>(null);const job=ref<Job|null>(null);const error=ref('');const message=ref('');const busy=ref(false);
const validation=ref<Job['result']|null>(null);const mode=ref('migration');const confirmation=ref('');const file=ref<File|null>(null);
const locked=computed(()=>busy.value||job.value?.status==='running'||Boolean(state.value?.maintenance));
const pendingDelete=ref('');
const assignment=ref({familyId:'',userId:'',displayName:'',role:'member'});
let timer:ReturnType<typeof setTimeout>|null=null;let disposed=false;
function refreshPage(){window.location.reload();}
function size(value:number){return value>=1024**3?`${(value/1024**3).toFixed(2)} GB`:value>=1024**2?`${(value/1024**2).toFixed(1)} MB`:`${Math.ceil(value/1024)} KB`;}
const roleNames:Record<string,string>={owner:'所有者',admin:'管理员',member:'成员'};
async function load(){state.value=await request<State>('backups');if(state.value.localAccounts&&state.value.recovery)directory.value=await request('auth/directory');if(state.value.recovery&&!assignment.value.familyId)assignment.value.familyId=state.value.recovery.families[0]?.id||'';if(state.value.running){job.value=state.value.running;poll();}}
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
    await load();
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
onMounted(()=>void load().catch(err=>{error.value=err instanceof Error?err.message:'读取备份状态失败';}));
onUnmounted(()=>{disposed=true;if(timer)clearTimeout(timer);});
</script>
<template>
  <section class="backup-settings-panel">
    <header><h2>备份与恢复</h2><p>导出完整数据包，或从经过校验的备份恢复。仅设备管理员可操作。</p></header>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="message" class="backup-message" role="status">{{ message }}</p>
    <div v-if="job" class="backup-job" role="status"><strong>{{ job.status==='running'?'正在处理':job.status==='complete'?'任务完成':'任务失败' }}</strong><span>{{ job.phase }}</span><button v-if="job.status==='failed'" type="button" class="secondary-action" @click="load">刷新状态</button></div>
    <p v-if="state?.maintenance && !state.running" class="form-warning">应用保持维护状态，恢复尚未完成。请保留数据目录，检查磁盘及权限后重启应用重试回滚。</p>
    <template v-if="state">
    <article class="backup-block">
      <h3>导出备份包</h3><p>包含数据库、物品图片、药品记录、家庭与成员信息、持久化配置及加密密钥。OCR 环境和模型可在新设备重新安装。Docker 登录账号和密码不包含在此数据备份中。</p>
      <p class="form-hint">备份文件含访问配置和密钥，请妥善保存。生成期间会暂停其他数据操作，并等待正在执行的任务结束。</p>
      <button class="primary-button" type="button" :disabled="locked" @click="start('backups/export')">生成完整备份</button>
      <div v-if="state?.backups.length" class="backup-list"><article v-for="backup in state.backups" :key="backup.id"><div><strong>{{ backup.kind==='before-restore'?'恢复前自动备份':'手动备份' }}</strong><small>{{ formatDateTime(backup.createdAt) }} · {{ size(backup.bytes) }} · 数据版本 {{ backup.manifest.schemaVersion }}</small></div><div class="backup-file-actions"><a class="secondary-action" :href="apiUrl(`backups/${backup.id}/download`)" download>下载备份</a><button v-if="pendingDelete!==backup.id" class="secondary-action" type="button" :disabled="locked" @click="pendingDelete=backup.id">删除备份</button><template v-else><span>确认删除此备份文件？</span><button class="secondary-action" type="button" :disabled="busy" @click="removeBackup(backup.id)">确认删除</button><button class="secondary-action" type="button" :disabled="busy" @click="pendingDelete=''">取消</button></template></div></article></div>
    </article>
    <article class="backup-block">
      <h3>校验备份包</h3><p>先校验文件、数据库、图片引用和加密密钥。校验过程不会替换当前数据。</p>
      <label class="field"><span>选择家藏备份包（.tar.gz，最多 2 GB）</span><input type="file" accept=".gz,.tgz" :disabled="locked" @change="selectFile" /></label>
      <button class="secondary-action" type="button" :disabled="!file||locked" @click="validate">上传并校验</button>
      <div v-if="validation?.manifest" class="backup-preview">
        <h4>校验通过</h4><dl><div><dt>来源环境</dt><dd>{{deploymentNames[validation.manifest.sourceDeployment||'']||'旧版备份（未记录环境）'}}</dd></div><div><dt>备份时间</dt><dd>{{ formatDateTime(validation.manifest.createdAt) }}</dd></div><div><dt>应用 / 数据版本</dt><dd>{{ validation.manifest.appVersion }} / {{ validation.manifest.schemaVersion }}</dd></div><div><dt>数据数量</dt><dd>{{ validation.manifest.counts.families }} 个家庭 · {{ validation.manifest.counts.products }} 个物品 · {{ validation.manifest.counts.media_assets }} 张图片</dd></div><div><dt>文件数量 / 展开大小</dt><dd>{{ validation.manifest.fileCount }} / {{ size(validation.manifest.totalBytes) }}</dd></div></dl>
        <p class="form-hint">校验结果 1 小时内有效。正式恢复前会再次校验。</p>
        <form @submit.prevent="start('backups/restore',{validationId:validation?.validationId,mode,confirmation})">
          <label class="field"><span>恢复方式</span><select v-model="mode" :disabled="locked"><option value="migration">换系统 / 设备恢复：交由当前管理员重新分配</option><option v-if="validation.sameInstallation" value="same">本机恢复：保留原成员关系</option></select></label>
          <p v-if="mode==='migration'">旧账号只保留为历史身份，旧用户 ID 不会自动获得权限。Docker 现有账号、密码和登录会话保持有效，备份中的飞牛账号不会变成登录账号。所有家庭先交给当前管理员，再按新系统账号重新分配，历史操作人不改写。</p><p v-else>仅适用于同一安装。保留原家庭成员关系，并确保当前设备管理员可管理恢复的数据。</p>
          <p class="form-warning">恢复会替换当前数据库、图片和密钥。系统会先自动完整备份当前数据，失败则回滚。恢复后 AI 自动识别、推送和 MCP 默认停用，旧授权撤销，未完成任务转为待核对。</p>
          <label class="field"><span>输入“恢复数据”确认</span><input v-model="confirmation" required autocomplete="off" :disabled="locked" /></label>
          <button class="primary-button" type="submit" :disabled="confirmation!=='恢复数据'||locked">备份当前数据并恢复</button>
        </form>
      </div>
    </article>
    <button v-if="job?.kind==='restore'&&job.status==='complete'" class="primary-button" type="button" @click="refreshPage">刷新并核对恢复后的数据</button>
    <details v-if="state?.recentJobs?.length" class="backup-block"><summary>最近维护任务</summary><p v-for="recent in state.recentJobs" :key="recent.id">{{ formatDateTime(recent.createdAt) }} · {{ recent.kind==='restore'?'恢复':recent.kind==='export'?'备份':'校验' }} · {{ recent.phase }} {{ recent.error||'' }}</p></details>
    <article v-if="state?.recovery" class="backup-block">
      <h3>迁移数据重新分配</h3><p>数据按家庭重新授权。旧成员及其历史操作人信息保留供核对；只有下方当前成员可以访问。{{state.localAccounts?'请选择目标 Docker 中已启用的账号，原飞牛用户 ID 不会自动匹配。':'目标用户可在“我的”页面查看自己的新系统用户 ID。'}}</p>
      <article v-for="family in state.recovery.families" :key="family.id" class="backup-family"><h4>{{ family.name }}</h4><p>当前成员：{{ family.members.map(member=>`${member.name}（${member.userId}，${roleNames[member.role]}）`).join('；') }}</p><details><summary>原成员信息（供管理员核对）</summary><p v-for="member in family.historicalMembers" :key="member.historicalId">{{ member.name }} · 原 ID {{ member.sourceId }} · {{ roleNames[member.role] }}</p></details></article>
      <a v-if="state.localAccounts" class="secondary-action" href="account">管理账号</a>
      <form class="form-grid" @submit.prevent="assign"><label class="field span-2"><span>分配哪个家庭</span><select v-model="assignment.familyId" required :disabled="busy"><option v-for="family in state.recovery.families" :key="family.id" :value="family.id">{{ family.name }}</option></select></label><label v-if="state.localAccounts" class="field span-2"><span>目标本地账号</span><FormSelect v-model="assignment.userId" aria-label="目标本地账号" :disabled="busy" :options="[{value:'',label:'请选择已启用的账号'},...directory.map(account=>({value:account.userId,label:`${account.displayName}（${account.username}）`}))]"/></label><label v-else class="field"><span>新系统用户 ID</span><input v-model.trim="assignment.userId" list="backup-users" required maxlength="128" :disabled="busy" /></label><datalist id="backup-users"><option v-for="user in state.recovery.users" :key="user.id" :value="user.id">{{ user.name }}</option></datalist><label v-if="!state.localAccounts" class="field"><span>用户昵称（新用户选填）</span><input v-model.trim="assignment.displayName" maxlength="80" :disabled="busy" /></label><label class="field span-2"><span>分配角色</span><select v-model="assignment.role" :disabled="busy"><option value="member">成员</option><option value="admin">家庭管理员</option><option value="owner">移交家庭所有权</option></select></label><button class="primary-button" type="submit" :disabled="locked||!assignment.userId">分配家庭数据权限</button></form>
    </article>
    </template>
  </section>
</template>
