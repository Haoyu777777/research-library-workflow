// No redirects, credentials, remote URLs or model installation.
const http=require('http');
function request(route,body,signal){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:11434,path:'/api/'+route,method:body?'POST':'GET',headers:{'Content-Type':'application/json'},signal,agent:false},res=>{
   const incomplete=()=>reject(Error('Incomplete local model response.'));
   res.on('error',incomplete);
   res.on('aborted',incomplete);
   if(res.statusCode!==200){
    reject(Error('Ollama could not process the request. Check the local model.'));
    res.destroy();return;
   }
   let size=0;const chunks=[];
   res.on('data',part=>{
    size+=part.length;
    if(size>2*1024*1024){reject(Error('Model reply too large. Try a smaller passage.'));res.destroy();return;}
    chunks.push(part);
   });
   res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString()))}catch{reject(Error('Invalid local model response.'))}});
  });
  req.on('error',e=>reject(e.name==='AbortError'?e:Error('Start Ollama on this computer and check the selected vision model.')));
  req.setTimeout(route==='generate'?120000:8000,()=>req.destroy(Error('Timeout')));
  req.end(body?JSON.stringify(body):undefined);
 });
}
const local=m=>!!m&&!m.remote_host&&!m.remote_model&&![m.name,m.model].some(value=>/cloud/i.test(value||''));
function checkSignal(signal){
 if(signal?.aborted)throw Object.assign(Error('Generation cancelled.'),{name:'AbortError'});
}
module.exports=class LocalVision{
 constructor(app,send=request){this.app=app;this.send=send;this.key='research-workflow-local-vision';this.controllers=new Set();}
 model(){return this.app.loadLocalStorage?.(this.key)||'';}
 set(model){this.app.saveLocalStorage(this.key,model);}
 async status(){return {connected:false,profiles:[],model:this.model()||null,sharing:false};}
 async list(signal){
  checkSignal(signal);
  const response=await this.send('tags',null,signal);
  checkSignal(signal);
  if(!Array.isArray(response?.models))throw Error('Ollama returned an invalid model list.');
  const names=new Map();
  for(const item of response.models){
   const name=item?.name;
   if(typeof name!=='string'||!name.trim())continue;
   names.set(name,local(item)&&names.get(name)!==false);
  }
  return [...names].filter(([,allowed])=>allowed).map(([name])=>name);
 }
 async verify(model,signal){
  if(!model||!(await this.list(signal)).includes(model))throw Error('Choose an installed local model in AI settings.');
  const info=await this.send('show',{model},signal);
  checkSignal(signal);
  if(!local(info)||!Array.isArray(info.capabilities)||!info.capabilities.includes('vision'))throw Error('Choose a local vision model. Remote models are disabled.');
 }
 async transcribe(model,prompt,image,signal,verifySource){
  const controller=new AbortController(),stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  this.controllers.add(controller);
  try{
   if(signal?.aborted)stop();
   await this.verify(model,controller.signal);
   const check=()=>{
    checkSignal(controller.signal);
    if(model!==this.model())throw Error('Model changed. Start generation again.');
   };
   check();
   if(verifySource)await verifySource();
   check();
   const reply=await this.send('generate',{model,prompt,images:[Buffer.from(image).toString('base64')],format:'json',stream:false,options:{temperature:0}},controller.signal);
   check();
   if(reply?.done!==true||reply.error||typeof reply.response!=='string'||!reply.response.trim()||
      (reply.done_reason!=null&&reply.done_reason!=='stop'))throw Error('Incomplete transcription. Try a smaller passage.');
   // The draft records the selected model. Never attribute a response from
   // another model to that selection. A missing tag means the default tag.
   const withoutDefault=name=>name.replace(/:latest$/,'');
   if(!local(reply)||(Object.hasOwn(reply,'model')&&
      (typeof reply.model!=='string'||withoutDefault(reply.model)!==withoutDefault(model))))
    throw Error('The reply does not match the selected local model. Check AI settings and try again.');
   return reply.response;
  }finally{signal?.removeEventListener('abort',stop);this.controllers.delete(controller);}
 }
 close(){for(const c of this.controllers)c.abort();}
};
