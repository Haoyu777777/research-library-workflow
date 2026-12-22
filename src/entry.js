const {Modal,Setting,Notice,PluginSettingTab,parseYaml,apiVersion}=require('obsidian');
const Core=require('./main');
const {MARKER,availability}=require('./setup-policy');
const guides=require('./guide-assets');
const fm=raw=>parseYaml(raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]||'')||{};
class SetupModal extends Modal {
 constructor(plugin){super(plugin.app);this.plugin=plugin;this.accepted=false;this.backups=false;}
 async onOpen(){this.modalEl.addClass('research-dialog');this.titleEl.setText('Welcome to Research Library');await this.draw();}
 async draw(){const el=this.contentEl;el.empty();el.createEl('p',{text:'Keep your papers, source-linked thoughts, reusable mathematics and open questions in one place.'});const status=await this.plugin.setupStatus();el.createEl('p',{text:'macOS alpha · Obsidian '+(apiVersion||'desktop')+' · PDF++ '+(status.pdfVersion||'not enabled'),cls:'research-meta'});el.createEl('p',{text:status.ready?'This research vault is configured. Use Home to start reading.':status.reason||'Start with a new empty vault. Setup creates a compact Home page, a Research project, templates and Help. It does not import any personal papers or examples.'});el.createEl('p',{text:'Manual transcription works offline. Local AI and the PDF compiler are optional. Choose My own draft for private work. Reading sources offer online citation lookups. PDF setup can download LaTeX packages on request.'});
 if(status.blockedFiles?.length){const list=el.createEl('ul',{cls:'research-setup-blockers'});for(const name of status.blockedFiles)list.createEl('li',{text:name});if(status.blockedFileCount>status.blockedFiles.length)el.createEl('p',{text:'And '+(status.blockedFileCount-status.blockedFiles.length)+' more files.',cls:'research-meta'});if(status.blockedFiles.includes('Welcome.md'))el.createEl('p',{text:'Obsidian’s default Welcome.md note also counts as an existing file. Move it outside this vault before trying again.'});}
 if(status.ok&&!status.ready){new Setting(el).setName('Set up this empty vault').setDesc('Create research folders and enable PDF++ deletion confirmations. No existing collection will be migrated.').addToggle(c=>c.setValue(this.accepted).onChange(v=>{this.accepted=v;this.startButton?.setDisabled(!v);}));}
 if(status.ok)new Setting(el).setName('Local backups').setDesc('Optional: write ZIP backups of this vault to Documents/Research Library Backups, outside the vault.').addToggle(c=>c.setValue(status.ready?status.backupsEnabled:this.backups).onChange(async v=>{this.backups=v;if(status.ready)await this.plugin.setBackups(v);}));
 new Setting(el).addButton(c=>c.setButtonText('Close').onClick(()=>this.close())).addButton(c=>c.setButtonText('Check again').onClick(()=>this.draw()));
 if(status.ok&&!status.ready)new Setting(el).addButton(c=>{this.startButton=c;c.setButtonText('Create my research library').setCta().setDisabled(!this.accepted).onClick(async()=>{c.setDisabled(true);try{await this.plugin.initializeCollection(this.backups);this.close();await this.plugin.open('Home.md');}catch(error){new Notice(error.message,8000);c.setDisabled(!this.accepted);}});});
 if(status.ready&&status.ok)new Setting(el).addButton(c=>c.setButtonText('Open library').setCta().onClick(async()=>{await this.plugin.activate();this.close();await this.plugin.open('Home.md');}));
 }
}
class Settings extends PluginSettingTab {display(){this.containerEl.empty();this.containerEl.createEl('h2',{text:'Research Library'});new Setting(this.containerEl).setName('Research vault setup').setDesc('Check compatibility, open Home and choose whether to enable local backups.').addButton(c=>c.setButtonText('Open setup').onClick(()=>this.plugin.showSetup()));}}
module.exports=class ResearchLibraryDistribution extends Core {
 async open(path){const leaf=await super.open(path);if(path==='Home.md'||path.startsWith('Help/'))await leaf.setViewState({type:'markdown',state:{file:path,mode:'preview'}});return leaf;}
 async onload(){this.addSettingTab(new Settings(this.app,this));this.addCommand({id:'open-setup',name:'Set up research library',callback:()=>this.showSetup()});this.setupIcon=this.addRibbonIcon('library','Research library setup',()=>this.activeCore?this.open('Home.md'):this.showSetup());this.register(()=>{this.disposed=true;this.setupModal?.close();});this.app.workspace.onLayoutReady(()=>{this.startupTask=(async()=>{const status=await this.setupStatus();if(status.ready&&status.ok)await this.activate();else if(!this.disposed)this.showSetup();})().catch(error=>new Notice('Research Library: '+error.message,8000));});}
 showSetup(){this.setupModal?.close();this.setupModal=new SetupModal(this);this.setupModal.open();}
 async setupStatus(){const data=this.pdfAnnotations?.data||await this.loadData()||{},home=this.app.vault.getAbstractFileByPath('Home.md'),ready=!!(data.distributionSetup?.version===1&&home&&fm(await this.app.vault.read(home)).research_library_distribution===MARKER),plus=this.app.plugins.plugins['pdf-plus'];let io;try{io=plus?.lib?.highlight?.writeFile?.getPdfIo();}catch{}const status=availability({platform:process.platform,files:this.app.vault.getFiles().map(f=>f.path),ready,pdfAvailable:!!plus,pdfCompatible:!!(io&&typeof io.process==='function'&&typeof io.getAnnotationContents==='function')});return {...status,ready,pdfVersion:plus?.manifest.version||null,backupsEnabled:!!data.distributionSetup?.backupsEnabled};}
 async setBackups(enabled){const data=this.pdfAnnotations?.data||await this.loadData()||{};data.distributionSetup={...data.distributionSetup,backupsEnabled:enabled};if(this.pdfAnnotations)await this.pdfAnnotations.deletions.save();else await this.saveData(data);}
 async initializeCollection(backupsEnabled=false){if(this.initializing)throw Error('Setup is already running.');this.initializing=true;const created=[];let saved=false;try{const status=await this.setupStatus();if(status.ready){if(!status.ok)throw Error(status.reason);await this.activate();return;}if(!status.ok)throw Error(status.reason);const files={...guides,'Home.md':'---\ntype: research-home\nresearch_library_distribution: '+MARKER+'\n---\n\n# Research library\n\nIn **Papers**, choose **Add paper**. Choose a PDF, confirm its details, then open it and select a passage to **Add comment**. Save a useful theorem as a result or leave a question for later.\n\n[[Help/Start here|Start here]]\n\n```research-library\nhome\n```\n','Search and review.md':'---\ntype: research-search\n---\n\n# Search and review\n\n```research-library\nsearch-review\n```\n'};
 // Preflight every destination before writing. Never overwrite existing files.
 for(const path of Object.keys(files))if(await this.app.vault.adapter.exists(path))throw Error('Setup stopped: '+path+' already exists. Use an empty vault.');
  const vault=this.app.vault;
  for(const [path,text] of Object.entries(files)){
    const parent=path.split('/').slice(0,-1);let folder='';
    for(const part of parent){
      folder=folder?folder+'/'+part:part;
      if(!vault.getAbstractFileByPath(folder))await vault.createFolder(folder);
    }
    const file=await vault.create(path,text);
    created.push({path,file,text});
  }
  for(const folder of ['Papers','References','Annotations','Results','Assets','Projects'])if(!vault.getAbstractFileByPath(folder))await vault.createFolder(folder);
  const data=await this.loadData()||{};
  await this.saveData({...data,distributionSetup:{version:1,backupsEnabled:!!backupsEnabled}});
  saved=true;
  await this.activate();new Notice('Research library ready. Start with Add paper.');
  }catch(error){
    if(!saved)await this.rollbackSetup(created,error);
    throw error;
  }finally{this.initializing=false;}}
  async rollbackSetup(created,error){
    const vault=this.app.vault,kept=[];
    // A path may now belong to a different file. Only remove the original
    // object if both its saved text and any open editor still match setup.
    for(const {path,file,text} of created.reverse()){
      try{
        const original=()=>file?.path===path&&vault.getAbstractFileByPath(path)===file;
        if(!vault.getAbstractFileByPath(path))continue;
        if(!original()||await vault.read(file)!==text||!original()||
          this.app.workspace?.getLeavesOfType?.('markdown').some(({view})=>
            view.file===file&&view.editor?.getValue&&view.editor.getValue()!==text)){
          kept.push(path);
          continue;
        }
        await vault.delete(file);
      }catch{kept.push(path);}
    }
    if(kept.length){
      const sample=kept.slice(0,3).join(', ')+(kept.length>3?'…':'');
      throw Error((error.message||'Setup failed.')+' Review the files kept in this vault before retrying, including '+sample+'.',{cause:error});
    }
  }
 async activate(){if(this.activeCore)return;if(this.activating)return this.activating;this.activating=(async()=>{const status=await this.setupStatus();if(!status.ready||!status.ok)throw Error(status.reason||'Complete research library setup first.');this.setupIcon?.remove();await super.onload();await this.projectReady;await this.annotationWorkflow.organizationReady;await this.searchReview.ready;this.activeCore=true;})();try{return await this.activating;}finally{this.activating=null;}}
};
