// Cover decoding is shared across cards so a PDF-heavy list never starts a worker per row.
type Job={run:()=>Promise<Blob>;resolve:(blob:Blob)=>void;reject:(error:unknown)=>void;signal:AbortSignal;abort:()=>void};
const waiting:Job[]=[];
let active=0;
function drain(){
 while(active<2&&waiting.length){
  const job=waiting.shift()!;job.signal.removeEventListener('abort',job.abort);
  if(job.signal.aborted){job.reject(new DOMException('封面加载已取消','AbortError'));continue;}
  active++;
  Promise.resolve().then(job.run).then(job.resolve,job.reject).finally(()=>{active--;drain();});
 }
}
export function queueDocumentCover(run:()=>Promise<Blob>,signal:AbortSignal):Promise<Blob>{
 return new Promise((resolve,reject)=>{
  const job:Job={run,resolve,reject,signal,abort(){const index=waiting.indexOf(job);if(index>=0)waiting.splice(index,1);reject(new DOMException('封面加载已取消','AbortError'));}};
  if(signal.aborted){job.abort();return;}
  waiting.push(job);signal.addEventListener('abort',job.abort,{once:true});drain();
 });
}
