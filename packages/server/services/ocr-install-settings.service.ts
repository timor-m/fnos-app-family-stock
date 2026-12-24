import {createError} from 'h3';
import {getDatabase} from '../database/client';

const settingKey='ocr.install';
const mirrors=[
  {key:'official',label:'官方 PyPI',indexUrl:'https://pypi.org/simple'},
  {key:'tsinghua',label:'清华大学',indexUrl:'https://pypi.tuna.tsinghua.edu.cn/simple'},
  {key:'aliyun',label:'阿里云',indexUrl:'https://mirrors.aliyun.com/pypi/simple'},
  {key:'tencent',label:'腾讯云',indexUrl:'https://mirrors.cloud.tencent.com/pypi/simple'},
  {key:'huaweicloud',label:'华为云',indexUrl:'https://repo.huaweicloud.com/repository/pypi/simple'},
  {key:'custom',label:'自定义',indexUrl:''}
];
const defaults={pipMirror:'tsinghua',customPipIndexUrl:''};

function validatedSettings(input:Record<string,unknown>){
  const pipMirror=input.pipMirror;
  if(!mirrors.some(mirror=>mirror.key===pipMirror))throw createError({statusCode:400,statusMessage:'请选择有效的 Python 依赖镜像源'});
  const customAddress=input.customPipIndexUrl??'';
  if(typeof customAddress!=='string')throw createError({statusCode:400,statusMessage:'镜像地址格式无效'});
  let customPipIndexUrl=customAddress.trim().replace(/\/+$/,'');
  if(customPipIndexUrl){
    try{
      const url=new URL(customPipIndexUrl);
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||customPipIndexUrl.length>2048)throw Error();
      customPipIndexUrl=url.toString().replace(/\/+$/,'');
    }catch{throw createError({statusCode:400,statusMessage:'请填写有效的 http(s) PyPI 镜像地址，不含账号、查询参数或片段'});}
  }
  if(pipMirror==='custom'&&!customPipIndexUrl)throw createError({statusCode:400,statusMessage:'请填写自定义镜像地址'});
  return {pipMirror:String(pipMirror),customPipIndexUrl};
}

export function getOcrInstallSettings(){
  const row=getDatabase().prepare('SELECT value_json AS value FROM app_settings WHERE setting_key=?').get(settingKey) as {value:string}|undefined;
  let settings={...defaults};
  if(row){try{settings=validatedSettings(JSON.parse(row.value));}catch{}}
  const resolvedPipIndexUrl=settings.pipMirror==='custom'?settings.customPipIndexUrl:mirrors.find(mirror=>mirror.key===settings.pipMirror)!.indexUrl;
  return {...settings,resolvedPipIndexUrl,mirrors,editable:process.env.APP_DEPLOYMENT!=='docker'};
}

export function saveOcrInstallSettings(input:Record<string,unknown>){
  if(process.env.APP_DEPLOYMENT==='docker')throw createError({statusCode:409,statusMessage:'Docker OCR 环境随镜像提供'});
  const settings=validatedSettings(input);
  getDatabase().prepare('INSERT INTO app_settings(setting_key,value_json) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP')
    .run(settingKey,JSON.stringify(settings));
  return getOcrInstallSettings();
}
