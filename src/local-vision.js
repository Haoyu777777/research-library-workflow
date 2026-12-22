// No redirects, credentials, remote URLs or model installation.
const http=require('http');
function request(route,body,signal){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:11434,path:'/api/'+route,method:body?'POST':'GET',headers:{'Content-Type':'application/json'},signal,agent:false},res=>{
   if(res.statusCode!==200){res.resume();reject(Error('Ollama could not process the request. Check the local model.'));return;}
   let size=0;const chunks=[];
   res.on('data',part=>{size+=part.length;if(size>2*1024*1024)res.destroy(Error('Model reply too large'));else chunks.push(part);});
   res.on('error',()=>reject(Error('Incomplete local model response.')));
   res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString()))}catch{reject(Error('Invalid local model response.'))}});
  });
  req.on('error',e=>reject(e.name==='AbortError'?e:Error('Start Ollama on this computer and check the selected vision model.')));
  req.setTimeout(route==='generate'?120000:8000,()=>req.destroy(Error('Timeout')));
  req.end(body?JSON.stringify(body):undefined);
 });
}
const local=m=>!!m&&!m.remote_host&&!m.remote_model&&!/cloud/i.test(m.name||m.model||'');
module.exports=class LocalVision{
 constructor(app,send=request){this.app=app;this.send=send;this.key='research-workflow-local-vision';this.controllers=new Set();}
 model(){return this.app.loadLocalStorage?.(this.key)||'';}
 set(model){this.app.saveLocalStorage(this.key,model);}
 async status(){return {connected:false,profiles:[],model:this.model()||null,sharing:false};}
 async list(signal){return (await this.send('tags',null,signal)).models.filter(local).map(m=>m.name);}
 async verify(model,signal){
  if(!model||!(await this.list(signal)).includes(model))throw Error('Choose an installed local model in AI settings.');
  const info=await this.send('show',{model},signal);
  if(!local(info)||!info.capabilities?.includes('vision'))throw Error('Choose a local vision model. Remote models are disabled.');
 }
 async transcribe(model,prompt,image,signal){
  const controller=new AbortController(),stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  this.controllers.add(controller);
  try{
   if(signal?.aborted)stop();
   await this.verify(model,controller.signal);
   if(controller.signal.aborted||model!==this.model())throw Error('Model changed or request cancelled.');
   const reply=await this.send('generate',{model,prompt,images:[Buffer.from(image).toString('base64')],format:'json',stream:false,options:{temperature:0}},controller.signal);
   if(!reply.done||!reply.response||reply.done_reason==='length')throw Error('Incomplete transcription. Try a smaller passage.');
   return reply.response;
  }finally{signal?.removeEventListener('abort',stop);this.controllers.delete(controller);}
 }
 close(){for(const c of this.controllers)c.abort();}
};
