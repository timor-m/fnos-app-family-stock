import {defineEventHandler,getRouterParam,getQuery,setResponseHeader} from 'h3';
import {agentManagementUser} from '../../../../utils/agent-management';
import {readDocumentUpload,readDocumentThumbnail} from '../../../../services/document.service';
export default defineEventHandler(async event=>{
 const user=agentManagementUser(event),id=getRouterParam(event,'id')||'';
 if(getQuery(event).thumbnail==='1'){
  const image=await readDocumentThumbnail(user,id,true);setResponseHeader(event,'content-type',image.mimeType);setResponseHeader(event,'cache-control','private, no-store');setResponseHeader(event,'x-content-type-options','nosniff');return image.data;
 }
 const file=readDocumentUpload(user,id);
 setResponseHeader(event,'content-type',file.mimeType);
 setResponseHeader(event,'content-length',String(file.data.length));
 setResponseHeader(event,'cache-control','private, no-store');
 setResponseHeader(event,'x-content-type-options','nosniff');
 setResponseHeader(event,'content-security-policy',"default-src 'none'; sandbox");
 setResponseHeader(event,'content-disposition','attachment; filename="document.pdf"');
 return file.data;
});
