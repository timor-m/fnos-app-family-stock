// Synthetic pages only. Different colours and dimensions expose paging/rotation mistakes.
export function documentPdf(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 for(let n=0;n<3;n++){
  const w=n===1?360:240,h=n===1?200:320;
  const stream=`${n===0?'0.8 0.2 0.2':n===1?'0.2 0.7 0.3':'0.2 0.3 0.8'} rg 0 0 ${w} ${h} re f\n0 0 0 rg BT /F1 20 Tf 20 80 Td (SYNTHETIC PAGE ${n+1}) Tj ET\n`;
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+n*2} 0 R >>`,`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
 }
 let result='%PDF-1.4\n',offsets=[0];objects.forEach((object,index)=>{offsets.push(result.length);result+=`${index+1} 0 obj\n${object}\nendobj\n`;});
 const xref=result.length;
 result+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
 return Buffer.from(result+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}
