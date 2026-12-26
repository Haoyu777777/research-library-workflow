const {Modal,Setting}=require('obsidian');
class CitationLocator extends Modal{
 constructor(plugin,path){super(plugin.app);this.plugin=plugin;this.path=path;}
 onOpen(){
  this.modalEl.addClass('research-dialog');this.titleEl.setText('Copy LaTeX citation');let locator='',copying=false;
  const copy=async()=>{
   if(copying)return;copying=true;
   try{await this.plugin.copyCitation(this.path,locator);this.close();}finally{copying=false;}
  };
  new Setting(this.contentEl).setName('Theorem or printed page (optional)').addText(c=>{
   c.inputEl.setAttribute('aria-label','Theorem or printed page (optional)');
   c.setPlaceholder('Theorem 2.3 or p. 17').onChange(v=>locator=v);
   c.inputEl.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();event.stopPropagation();this.plugin.run(copy);}});
   setTimeout(()=>c.inputEl.focus(),0);
  });
  new Setting(this.contentEl).addButton(b=>b.setButtonText('Cancel').onClick(()=>this.close())).addButton(b=>b.setButtonText('Copy citation').setCta().onClick(()=>this.plugin.run(copy)));
 }
 onClose(){this.contentEl.empty();}
}
CitationLocator.format=(key,locator='')=>{if(!key||/[\s{}\\]/.test(key))throw Error('The saved citation key is invalid.');if(/[\r\n]/.test(locator)||locator.length>200)throw Error('Use a short, single-line locator.');const text=locator.trim().replace(/[\\{}%&#_$~^\[\]]/g,c=>({'\\':'\\textbackslash{}','{':'\\{','}':'\\}','%':'\\%','&':'\\&','#':'\\#','_':'\\_','$':'\\$','~':'\\textasciitilde{}','^':'\\textasciicircum{}','[':'{[}',']':'{]}'})[c]);return '\\cite'+(text?'['+text+']':'')+'{'+key+'}';};
module.exports=CitationLocator;
