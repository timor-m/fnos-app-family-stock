import {existsSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
export const restoreDirectories=['db','images','secrets','documents'] as const;
type Journal={id:string;original:Record<string,boolean>};
function journalPath(root:string){return join(root,'backups','restore-journal.json');}
function workspace(root:string,id:string){return join(root,'backups','work',id);}
export function writeDurableJson(path:string,value:unknown){
  const temporary=path+'.tmp';const file=openSync(temporary,'w',0o600);
  try{writeFileSync(file,JSON.stringify(value));fsyncSync(file);}finally{closeSync(file);}
  renameSync(temporary,path);
}
export function rollbackInterruptedRestore(root:string){
  const path=journalPath(root);if(!existsSync(path))return false;
  const journal=JSON.parse(readFileSync(path,'utf8')) as Journal;
  if(!/^[a-f0-9-]{36}$/.test(journal.id))throw new Error('恢复日志损坏，请保留数据并联系维护人员');
  for(const name of restoreDirectories){
    const old=join(workspace(root,journal.id),'previous',name),current=join(root,name);
    if(existsSync(old)){rmSync(current,{recursive:true,force:true});renameSync(old,current);}
    else if(journal.original[name]===false)rmSync(current,{recursive:true,force:true});
  }
  rmSync(path);return true;
}
export function installRestoredDirectories(root:string,id:string,staged:string){
  const previous=join(workspace(root,id),'previous');mkdirSync(previous,{recursive:true,mode:0o700});
  const original=Object.fromEntries(restoreDirectories.map(name=>[name,existsSync(join(root,name))]));
  writeDurableJson(journalPath(root),{id,original});
  for(const name of restoreDirectories){
    if(original[name])renameSync(join(root,name),join(previous,name));
    renameSync(join(staged,name),join(root,name));
  }
}
export function commitRestoredDirectories(root:string,result:Record<string,unknown>){
  const path=journalPath(root);const journal=JSON.parse(readFileSync(path,'utf8')) as Journal;
  writeDurableJson(path,{...journal,result});
  renameSync(path,join(workspace(root,journal.id),'committed.json'));
}
