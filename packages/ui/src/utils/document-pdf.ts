import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?worker&url';

export type DocumentPdf={pageCount:number;render:(page:number,maxSize?:number)=>Promise<Blob>;destroy:()=>void};
export async function openDocumentPdf(data:Uint8Array,signal:AbortSignal):Promise<DocumentPdf>{
 const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
 if(signal.aborted)throw new DOMException('预览已关闭','AbortError');
 const port=new Worker(workerUrl,{type:'module'}),worker=pdfjs.PDFWorker.create({port});
 const resources=new URL(`${import.meta.env.BASE_URL}pdf-preview/`,window.location.origin).href;
 const task=pdfjs.getDocument({data,worker,cMapUrl:resources+'cmaps/',cMapPacked:true,
  standardFontDataUrl:resources+'standard_fonts/',wasmUrl:resources+'wasm/',
  enableXfa:false,useSystemFonts:false,verbosity:0,maxImageSize:32*1024**2});
 let destroyed=false;
 const destroy=()=>{if(destroyed)return;destroyed=true;signal.removeEventListener('abort',destroy);void task.destroy().catch(()=>{});worker.destroy();port.terminate();};
 signal.addEventListener('abort',destroy,{once:true});
 try{
  const doc=await task.promise;if(signal.aborted)throw new DOMException('预览已关闭','AbortError');
  if(doc.numPages<1||doc.numPages>500)throw new Error('PDF 页数超出预览范围（最多 500 页），请下载原件查看');
  return {pageCount:doc.numPages,destroy,async render(number,maxSize=2800){
   if(signal.aborted)throw new DOMException('预览已关闭','AbortError');if(destroyed)throw new Error('预览已关闭');
   const page=await doc.getPage(number),base=page.getViewport({scale:1});
   if(!Number.isFinite(base.width+base.height)||base.width<=0||base.height<=0)throw new Error('PDF 页面尺寸无效');
   const scale=Math.min(3,maxSize/Math.max(base.width,base.height)),viewport=page.getViewport({scale});
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
   try{
    if(signal.aborted)throw new DOMException('预览已关闭','AbortError');
    await page.render({canvas,canvasContext:canvas.getContext('2d')!,viewport,background:'#ffffff'}).promise;
    if(signal.aborted)throw new DOMException('预览已关闭','AbortError');
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('页面图片生成失败')),'image/jpeg',.92));
   }finally{canvas.width=canvas.height=0;page.cleanup();}
  }};
 }catch(error){destroy();if((error as Error).name==='PasswordException')throw new Error('加密 PDF 暂不支持分页预览，请下载原件查看');throw error;}
}
