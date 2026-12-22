const Desktop=require('./desktop');
const {Modal,Setting}=require('obsidian');
const Compiler=require('./tex-compile');
class Setup extends Modal {
 onOpen(){
  if(Desktop.windows){
   this.titleEl.setText('PDF options on Windows');
   this.contentEl.createEl('p',{text:'Choose Save export, then open the saved export and select Edit LaTeX. Save edits with Ctrl+S. Use Show in File Explorer to locate the source and compile it with a trusted local LaTeX editor.'});
   this.contentEl.createEl('p',{text:'Built-in PDF preview and compilation require the macOS sandbox.'});
   return;
  }
  this.titleEl.setText('PDF setup on this Mac');
  const el=this.contentEl;
  const status=el.createEl('p',{attr:{role:'status'}});
  const details=el.createDiv();
  const controls=new Setting(el);
  const run=async download=>{
   if(this.task)return;
   this.task=new AbortController();
   verify.setDisabled(true);prepare.setDisabled(true);
   details.empty();
   status.setText(download?'Preparing LaTeX packages…':'Checking offline compilation…');
   try{
    await (download?Compiler.prepare:Compiler.check)(this.task.signal);
    status.setText('Ready. This Mac compiled a sample PDF offline.');
   }catch(e){
    status.setText(e.message);
    if(e.message===Compiler.unavailable){
     details.createEl('p',{text:'Install Tectonic with Homebrew in Terminal, then check again.'});
     details.createEl('pre',{text:'brew install tectonic'});
     details.createEl('a',{text:'Tectonic installation guide',href:'https://tectonic-typesetting.github.io/book/latest/installation/',cls:'external-link'});
    }else if(e.message===Compiler.missing||download){
     prepare.setDisabled(false);
    }
   }finally{this.task=null;verify.setDisabled(false);}
  };
  el.createEl('p',{text:'Prepare packages uses the internet to compile a built-in sample. Your notes and papers stay out of that step. Your exports compile offline. Repeat setup on each Mac.'});
  el.createEl('small',{text:'You can always save LaTeX and BibTeX without a compiler.'});
  let verify,prepare;
  controls.addButton(c=>{verify=c;c.setButtonText('Check again').onClick(()=>run(false));});
  controls.addButton(c=>{prepare=c;c.setButtonText('Prepare packages').setDisabled(true).onClick(()=>run(true));});
  controls.addButton(c=>c.setButtonText('Close').onClick(()=>this.close()));
  run(false);
 }
 onClose(){this.task?.abort();}
}
exports.install=p=>{
 let dialog;
 p.openCompilerSetup=()=>{dialog?.close();dialog=new Setup(p.app);dialog.open();};
 p.addCommand({id:'pdf-setup',name:Desktop.windows?'PDF options':'Check PDF compilation',callback:p.openCompilerSetup});
 p.register(()=>dialog?.close());
};
