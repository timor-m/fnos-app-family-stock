import {ref,readonly} from 'vue';
import {request} from '../utils/api';
import type {TrashReceipt} from '../../../shared/trash';
const restoredRevision=ref(0);
export function useRecycleBin(){
 async function restore(receipt:TrashReceipt,options:{name?:string;clearBarcode?:boolean}={}){
  await request('trash/restore',{method:'POST',body:JSON.stringify({...receipt,...options})});
  restoredRevision.value++;
 }
 return {restoredRevision:readonly(restoredRevision),restore};
}
