import {createError} from 'h3';
export function imageDimensions(data:Buffer,mime:string,label='图片'){
 if(mime==='image/png'&&data.length>=24&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return [data.readUInt32BE(16),data.readUInt32BE(20)];
 if(mime==='image/jpeg'&&data[0]===255&&data[1]===216){let at=2;while(at+4<data.length){if(data[at++]!==255)break;while(at<data.length&&data[at]===255)at++;if(at+3>=data.length)break;const marker=data[at++];if(marker===217||marker===218)break;const length=data.readUInt16BE(at);if(length<2||at+length>data.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7)return [data.readUInt16BE(at+5),data.readUInt16BE(at+3)];at+=length;}}
 throw createError({statusCode:400,statusMessage:`${label}内容无效，仅支持 PNG、JPEG`});
}
