const yamlHeader=require('./front-matter');
const {plainKey,nameToggle}=require('./accessibility');
const libraryWrites=require('./library-writes');
const {dedicated:Scope}=require('./library-scope');
const {Modal,Setting,Notice,PluginSettingTab,parseYaml,apiVersion}=require('obsidian');
const Core=require('./main');
const Start=require('./onboarding');
const Desktop=require('./desktop');
const Folder=require('./folder-setup');
const {MARKER,availability,pdfCompatible}=require('./setup-policy');
const guides=require('./guide-assets');
const Upgrade=require('./upgrade');
const Maintenance=require('./library-maintenance');
const fm=raw=>parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
let setupId=0;
const backupChoice=(value)=>value==='automatic'?'automatic':value?'all':'off';
const backupSettings=value=>({backupsEnabled:!!value,backupRetention:value==='automatic'?'automatic':'all'});
class SetupModal extends Modal {
 constructor(plugin){super(plugin.app);this.plugin=plugin;this.accepted=false;this.backups=false;}
 async onOpen(){this.modalEl.addClass('research-dialog');this.titleEl.setText('Welcome to Research Library');await this.draw();}
 async showFolder(status){
  const token=this.drawToken=Symbol();
  this.accepted=false;this.backups=false;this.startButton=null;
  const el=this.contentEl;
  el.empty();
  this.titleEl.setText('Preview a library folder');
  el.createEl('p',{text:'Check a new folder before creating one library in this vault. Existing notes stay in place. Use a backed-up copy when trying the beta.'});
  if(status.pdfCheck)el.createEl('p',{cls:'research-meta',text:status.pdfCheck});
  const input=el.createEl('input',{cls:'rl-folder-input',attr:{type:'text','aria-label':'New library folder',spellcheck:'false',autocomplete:'off'}});
  input.value=this.location??'Research Library';
  el.createEl('p',{cls:'research-meta',text:'Use a new name at the top level or enter a path under an existing folder, such as Work/Research Library.'});
  const output=el.createDiv({attr:{'aria-live':'polite'}});
  let revision=0,busy=false;
  const check=async()=>{
   if(busy)return;
   const id=++revision;
   this.location=input.value;
   output.empty();
   output.createEl('p',{text:'Checking folder…'});
   const plan=await Folder.preview(this.plugin.app.vault,input.value,guides);
   if(token!==this.drawToken||id!==revision)return;
   output.empty();
   if(plan.error){output.createEl('p',{text:plan.error});return;}
   output.createEl('p',{text:plan.root+' is available. The proposed library has '+plan.folders.length+' folders and '+plan.notes.length+' notes.'});
   output.createEl('p',{text:'Start at '+plan.notes[0]+'. Papers holds PDFs, Annotations holds comments and Results holds saved statements.'});
   output.createEl('p',{cls:'research-meta',text:'First launch adds a Research project and paper template. Drafts, citation lists and exports appear as you use them.'});
   const details=output.createEl('details');
   details.createEl('summary',{text:'View proposed files and folders'});
   const list=details.createEl('ul',{cls:'research-setup-blockers'});
   for(const name of [...plan.folders.map(p=>p+'/'),...plan.notes])list.createEl('li',{text:name.slice(plan.root.length+1)});
   if(!status.canCreateFolder){
    const action=status.pdfVersion?'Check PDF++ '+status.pdfVersion+' for a compatible update':'Install and enable PDF++ in Settings → Community plugins';
    output.createEl('p',{text:action+', then choose Back and Preview folder to check again. No files have been created.'});
    return;
   }
   const message=output.createEl('p',{cls:'research-meta',attr:{'aria-live':'polite'}});
   new Setting(output).setName('Create in '+plan.root).setDesc('Backups start off. Keep the folder and its Home note at this location.')
    .addButton(c=>c.setButtonText('Create library').setCta().onClick(async()=>{
     if(busy||id!==revision||token!==this.drawToken||input.value!==plan.root)return;
     busy=true;input.disabled=true;c.setDisabled(true);back.setDisabled(true);checkButton.setDisabled(true);
     message.setText('Creating your library…');
     try{
      await Folder.install(this.plugin,plan.root,guides);
      if(this.plugin.disposed)return;
      Start.setVisible(this.plugin,true);
      this.close();
      await this.plugin.open(this.plugin.libraryScope.paths.home);
     }catch(error){
      busy=false;input.disabled=false;back.setDisabled(false);checkButton.setDisabled(false);
      message.setText(error.message||'Setup stopped. Check the folder before retrying.');
      if(token!==this.drawToken)new Notice(error.message,8000);
      else if(!this.plugin.disposed&&(await this.plugin.setupStatus().catch(()=>null))?.ready){
       new Notice(error.message,8000);await this.draw();
      }
     }
    }));
  };
  input.oninput=()=>{revision++;output.empty();};
  input.onkeydown=e=>{
   if(e.key!=='Enter'||!plainKey(e))return;
   e.preventDefault();e.stopPropagation();
   if(!e.repeat)return check();
  };
  let back,checkButton;
  new Setting(el).addButton(c=>{back=c;c.setButtonText('Back').onClick(()=>this.draw());})
   .addButton(c=>{checkButton=c;c.setButtonText('Check folder').onClick(check);});
  input.focus();
  await check();
 }
 onClose(){this.drawToken=Symbol();this.location=undefined;}
 async draw(){
  this.accepted=false;this.startButton=null;
  const draw=this.drawToken=Symbol();
  const el=this.contentEl;
  el.empty();
  // The previous control disappears on Back or Check again. Keep keyboard
  // focus inside this dialog without focusing a create or upgrade action.
  this.titleEl.setText('Checking Research Library…');
  this.titleEl.tabIndex=-1;
  this.titleEl.focus({preventScroll:true});
  let status;
  try{status=await this.plugin.setupStatus();if(draw!==this.drawToken)return;}
  catch{
   if(draw!==this.drawToken)return;
   this.titleEl.setText('Research Library setup');
   el.createEl('p',{text:'Could not read Home or the library settings. Finish syncing and check your backup before retrying.'});
   new Setting(el).addButton(c=>c.setButtonText('Close').onClick(()=>this.close()))
    .addButton(c=>c.setButtonText('Check again').onClick(()=>this.draw()));
   return;
  }
  this.titleEl.setText(status.upgrade?'Upgrade Research Library':'Welcome to Research Library');
  el.createEl('p',{text:(Desktop.windows?'Windows preview':'macOS beta')+' · Obsidian '+(apiVersion||'desktop')+' · PDF++ '+(status.pdfVersion||'not enabled'),cls:'research-meta'});
  if(status.upgrade&&status.ok){
   const {target,from}=status.upgrade;
   el.createEl('p',{text:(from==='legacy'?'Earlier installation':from)+' → '+target});
   el.createEl('p',{text:'Close this vault on other devices and finish syncing. Keep it open here until the upgrade finishes.'});
   el.createEl('p',{text:status.folder?
    'A private recovery ZIP will include the library in '+status.folder.scope.root+', including drafts and recovery history. Other vault notes stay out. Keep the previous plugin files for rollback.':
    'First we’ll verify a private ZIP of the vault and settings in the local upgrade backup folder. Daily backups stay as configured.'});
   const message=el.createEl('p',{cls:'research-meta'});
   let later;
   new Setting(el).addButton(c=>{later=c;c.setButtonText('Later').onClick(()=>this.close());})
    .addButton(c=>c.setButtonText('Back up and upgrade').setCta().onClick(async()=>{
     later.setDisabled(true);c.setDisabled(true);
     message.setText('Creating and checking the backup…');
     try{
      await this.plugin.upgradeLibrary(status);
      this.close();
      new Notice('Library upgraded. Find the backup in Research Library settings.',8000);
     }catch(error){
      later.setButtonText('Close').setDisabled(false);
      message.setText(error.message+' Reopen setup to check the library before retrying.');
     }
    }));
   return;
  }
  if(!status.ready&&!status.upgrade){
   el.createEl('p',{text:'Read PDFs, keep comments beside the source and reuse mathematical results in your notes.'});
   if(status.canPreview)new Setting(el).setName('Use an existing vault')
    .setDesc('Keep your notes and add a separate research folder.')
    .addButton(c=>c.setButtonText('Preview folder').onClick(()=>this.showFolder(status)));
   new Setting(el).setName('Try a fictional paper').setDesc('No files are added.').addButton(c=>c.setButtonText('Explore example').onClick(()=>Start.example(this.plugin)));
   if(status.ok&&status.canCreateFolder)new Setting(el).setName('Recover an existing library')
    .setDesc('Check a folder backup before restoring into this empty vault.')
    .addButton(c=>c.setButtonText('Restore folder backup…').onClick(()=>{
     const {RestoreModal}=require('./folder-restore');
     new RestoreModal(this.plugin,this).open();
    }));
  }
  const welcomeOnly=status.blockedFileCount===1&&status.blockedFiles?.[0]==='Welcome.md';
  if(welcomeOnly){
   new Setting(el).setName('For dedicated setup, move Welcome.md outside this vault').setDesc('Obsidian adds this note to new vaults. Keep it somewhere safe, then choose Check again.')
    .addButton(c=>c.setButtonText('Show in '+Desktop.fileManager).onClick(()=>{
     const vault=this.plugin.app.vault,file=vault.getAbstractFileByPath('Welcome.md');
     if(!file){this.draw();return;}
     try{Desktop.reveal(vault,file);}catch{new Notice('Open the vault folder to locate Welcome.md.');}
    }));
  }else el.createEl('p',{text:status.reason||(status.ready?'Your library is ready. Use Home to start reading.':'Setup creates Home, research folders and Help in this empty vault.')});
  if(status.ok)el.createEl('p',{text:'AI is optional. Choose My own draft to keep citation lookup off. Export LaTeX to use in your preferred editor.'});
 let consent,hint,creating=false;
 const updateSetup=()=>{
  hint.setText(creating?'Creating the library…':this.accepted?'Ready to create your library.':'Turn on “Set up this empty vault” to enable library creation.');
  this.startButton.setDisabled(creating||!this.accepted);
 };
 if(status.ok&&!status.ready){
  new Setting(el).setName('Set up this empty vault')
   .setDesc('Create Home, Help and research folders at the top level of this dedicated vault. PDF++ preferences stay unchanged.')
   .addToggle(c=>{
    consent=nameToggle(c,'Set up this empty vault');
    c.setValue(this.accepted).onChange(v=>{this.accepted=v;updateSetup();});
   });
 }
 if(status.ok&&(!status.ready||this.plugin.activeCore)){
  let choice=backupChoice(status.ready?status.backupsEnabled&&(status.retention?'automatic':true):this.backups);
  const row=new Setting(el).setName('Local backups');
  const describe=()=>row.setDesc(choice==='off'
   ?'Regular backups are off. Existing files, upgrade backups and PDF safeguards stay in place.'
   :'Save private ZIPs outside the vault when content changes, at most once per 24 hours while open. '+
    (choice==='all'?'Keep every backup.':'Keep 7 daily, 4 weekly and 3 monthly ZIPs. Older automatic copies move to compact local history. Manual backups stay separate.'));
  describe();
  row.addDropdown(c=>{
   c.selectEl.setAttribute('aria-label','Local backups');
   c.addOption('off','Off').addOption('all','Keep all backups').addOption('automatic','Automatic retention')
    .setValue(choice).onChange(async next=>{
     const value=next==='automatic'?'automatic':next==='all';
     c.setDisabled(true);
     try{
      if(status.ready)await this.plugin.setBackups(value);
      else this.backups=value;
      choice=next;describe();
     }catch(error){c.setValue(choice);new Notice(error.message,8000);}
     finally{c.setDisabled(false);}
    });
  });
 }
 new Setting(el).addButton(c=>c.setButtonText('Close').onClick(()=>this.close())).addButton(c=>c.setButtonText('Check again').onClick(()=>this.draw()));
 if(status.ok&&!status.ready){
  const id='rl-setup-hint-'+(++setupId);
  hint=el.createEl('p',{cls:'research-meta',attr:{id,role:'status'}});
  consent.toggleEl?.setAttribute('aria-describedby',id);
  new Setting(el).addButton(c=>{
   this.startButton=c;
   c.buttonEl.setAttribute('aria-describedby',id);
   c.setButtonText('Create my research library').setCta().onClick(async()=>{
    if(creating||!this.accepted)return;
    creating=true;updateSetup();
    try{
     await this.plugin.initializeCollection(this.backups);Start.setVisible(this.plugin,true);
     this.close();await this.plugin.open((this.plugin.libraryScope||Scope).paths.home);
    }catch(error){
     new Notice(error.message,8000);
     if(draw===this.drawToken){creating=false;updateSetup();hint.setText(error.message);}
    }
   });
   updateSetup();
  });
 }
 if(status.ready&&status.ok)new Setting(el).addButton(c=>c.setButtonText('Open library').setCta().onClick(async()=>{
   try{await this.plugin.activate();if(this.plugin.disposed)return;this.close();await this.plugin.open((this.plugin.libraryScope||Scope).paths.home);}
   catch(error){new Notice(error.message,8000);}
  }));
 }
}
class Settings extends PluginSettingTab {
 display(){
  const el=this.containerEl;
  el.empty();
  el.createEl('h2',{text:'Research Library'});
  new Setting(el).setName('Research vault setup').setDesc('Check compatibility, open Home and choose whether to enable local backups.')
   .addButton(c=>c.setButtonText('Open setup').onClick(()=>this.plugin.showSetup()));
  if(['darwin','win32'].includes(process.platform))new Setting(el).setName('Backup history')
   .setDesc('Recreate an older automatic ZIP and its manifest in a new local folder. Your open vault stays unchanged.')
   .addButton(c=>c.setButtonText('Browse history').onClick(()=>new Maintenance(this.plugin).browseHistory()));
  if(['darwin','win32'].includes(process.platform))new Setting(el).setName('Upgrade backups')
   .setDesc('To roll back, restore a ZIP into a separate folder. Install the previous plugin in that copy before opening it.')
   .addButton(c=>c.setButtonText('Show in '+Desktop.fileManager).onClick(async()=>{
    const folder=new Maintenance(this.plugin).upgradeFolder();
    const error=await require('electron').shell.openPath(folder);
    if(error)new Notice('No accessible upgrade backup folder on this computer.');
   }));
 }
}
module.exports=class ResearchLibraryDistribution extends Core {
 async open(path){const leaf=await super.open(path),scope=this.libraryScope||Scope;if(path===scope.paths.home||scope.under(path,'help'))await leaf.setViewState({type:'markdown',state:{file:path,mode:'preview'}});return leaf;}
 async onload(){this.addSettingTab(new Settings(this.app,this));this.addCommand({id:'explore-example',name:'Explore example',callback:()=>Start.example(this)});this.addCommand({id:'open-setup',name:'Set up research library',callback:()=>this.showSetup()});this.setupIcon=this.addRibbonIcon('library','Research library setup',()=>this.activeCore?this.open((this.libraryScope||Scope).paths.home):this.showSetup());this.register(()=>{this.disposed=true;this.exampleModal?.close();this.setupModal?.close();});this.app.workspace.onLayoutReady(()=>{if(this.disposed)return;this.startupTask=(async()=>{
   let status;
   try{
    status=await this.setupStatus();
    // Layout can become ready while an enabled PDF++ is still initializing
    // its writer. Recheck the full setup before activating, including Home.
    const dependencies=this.app.plugins;
    const enabled=()=>dependencies?.plugins?.['pdf-plus']||dependencies?.enabledPlugins?.has('pdf-plus');
    if(!this.disposed&&!this.setupModal&&!status.ok&&status.pdfCheck&&!status.canCreateFolder&&enabled()){
     for(const delay of [80,180,360,720]){
      await new Promise(resolve=>setTimeout(resolve,delay));
      if(this.disposed||this.setupModal)return;
      if(!enabled()||pdfCompatible(dependencies.plugins?.['pdf-plus']))break;
     }
     status=await this.setupStatus();
    }
   }catch{if(!this.disposed&&!this.setupModal)this.showSetup();return;}
   if(this.disposed||this.setupModal)return;
   if(status.ready&&status.ok)await this.activate();
   else this.showSetup();
  })().catch(error=>{if(!this.disposed)new Notice('Research Library: '+error.message,8000);});});}
 showSetup(){this.setupModal?.close();this.setupModal=new SetupModal(this);this.setupModal.open();}
 async setupStatus(){
  const {vault}=this.app;
  const {value:data,revision,recovering}=await this.storage().inspect();
  // A personal Home.md in an unconfigured vault is unrelated to this plugin.
  let folder=null,marked=false;
  if(data?.distributionSetup?.mode==='folder'){
   try{folder=await Folder.locate(vault,data.distributionSetup,fm);}
   catch{return {ok:false,ready:false,reason:Folder.mismatch};}
   marked=true;
  }else if(data){
   const home=vault.getAbstractFileByPath(Scope.paths.home);
   marked=!!(home&&fm(await vault.read(home)).research_library_distribution===MARKER);
  }
  if(this.folderIdentity&&(folder?.identity.id!==this.folderIdentity.id||folder.identity.root!==this.folderIdentity.root||!this.libraryScope.active()))
   return {ok:false,ready:false,reason:Folder.mismatch};
  const action=Upgrade.plan(data,marked,this.manifest.version,folder?.identity);
  if(action.kind==='blocked')return {ok:false,ready:false,reason:action.reason};
  const ready=action.kind==='current',upgrade=action.kind==='upgrade'?action:null;
  if(upgrade&&recovering)return {ok:false,ready:false,reason:'Repair the interrupted save with the previous plugin or restore a verified backup before upgrading.'};
  const plus=this.app.plugins.plugins['pdf-plus'];
  const compatible=pdfCompatible(plus);
  const pdfCheck=compatible?'PDF++ supports the required annotation tools.':plus?'PDF++ is incompatible. You can still preview this folder.':'PDF++ is required for setup. You can preview without it.';
  const status=availability({
   platform:process.platform,ready:ready||!!upgrade,files:ready||upgrade?[]:vault.getFiles().map(f=>f.path),
   pdfAvailable:!!plus,pdfCompatible:compatible
  });
  const canPreview=action.kind==='new'&&['darwin','win32'].includes(process.platform);
  const canCreateFolder=canPreview&&compatible;
  if(canPreview&&status.ok&&vault.getRoot?.().children?.length)
   return {ok:false,canPreview,canCreateFolder,pdfCheck,pdfVersion:plus?.manifest?.version||null,reason:'Choose Preview folder to add a library here.'};
  if(canCreateFolder&&!status.ok)status.reason='Choose Preview folder to add a library here, or open a separate empty vault for dedicated setup.';
  if(folder&&status.ok&&ready)status.reason='Your library is in '+folder.scope.root+'.';
  return {...status,folder,canPreview,canCreateFolder,pdfCheck,ready,upgrade,revision,pdfVersion:plus?.manifest?.version||null,retention:data?.distributionSetup?.backupRetention==='automatic',backupsEnabled:!!data?.distributionSetup?.backupsEnabled};
 }
 async upgradeLibrary(status){
  const maintenance=new Maintenance(this);
  await Upgrade.upgrade(this,status,(target,checked)=>checked.folder?maintenance.folderUpgrade(checked):maintenance.createBackup(true,target));
  if(!this.disposed)await this.activate();
 }
 async setBackups(enabled){
  const data=this.pdfAnnotations?.data;
  if(!data||!this.activeCore)throw Error('Open the library before changing backups.');
  const previous=data.distributionSetup;
  if(typeof enabled!=='boolean'&&enabled!=='automatic')throw Error('Choose a local backup option.');
  const next=data.distributionSetup={...previous,...backupSettings(enabled)};
  try{await this.pdfAnnotations.deletions.save();if(this.maintenance)this.maintenance.idleUntil=0;}
  catch(error){if(data.distributionSetup===next)data.distributionSetup=previous;throw error;}
 }
 async initializeCollection(backupsEnabled=false){if(this.libraryScope?.root||(typeof backupsEnabled!=='boolean'&&backupsEnabled!=='automatic')||arguments.length>1)throw Error('Use Preview folder to create a folder library.');if(this.initializing)throw Error('Setup is already running.');this.initializing=true;const created=[],folders=[];let saved=false;try{const status=await this.setupStatus();if(status.upgrade)throw Error('Use Back up and upgrade for this library.');if(status.ready){if(!status.ok)throw Error(status.reason);await this.activate();return;}if(!status.ok)throw Error(status.reason);const files={...guides,[Scope.paths.home]:'---\ntype: research-home\nresearch_library_distribution: '+MARKER+'\n---\n\n# Research library\n\n```research-library\nhome\n```\n',[Scope.paths.review]:'---\ntype: research-search\n---\n\n# Search and review\n\n```research-library\nsearch-review\n```\n'};
 // Preflight every destination before writing. Never overwrite existing files.
 for(const path of Object.keys(files))if(await this.app.vault.adapter.exists(path))throw Error('Setup stopped: '+path+' already exists. Use an empty vault.');
  const vault=this.app.vault;
  for(const [path,text] of Object.entries(files)){
    const parent=path.split('/').slice(0,-1);let folder='';
    for(const part of parent){
      folder=folder?folder+'/'+part:part;
      if(!vault.getAbstractFileByPath(folder))folders.push(await libraryWrites(this).createFolder(folder));
    }
    const file=await libraryWrites(this).create(path,text);
    created.push({path,file,text});
  }
  for(const folder of Scope.initialFolders)if(!vault.getAbstractFileByPath(folder))folders.push(await libraryWrites(this).createFolder(folder));
  if(await this.loadData())throw Error('Library settings appeared during setup. Finish syncing and reopen the vault.');
  await this.saveData({distributionSetup:{version:1,pluginVersion:this.manifest.version,...backupSettings(backupsEnabled)}});
  saved=true;
  await this.activate();
  }catch(error){
    if(!saved&&(created.length||folders.length)){
      let persisted=true;
      const vault=this.app.vault,dir=this.manifest.dir||vault.configDir+'/plugins/'+this.manifest.id;
      try{persisted=await vault.adapter.exists(dir+'/data.json');}catch{}
      if(persisted)throw Error(error.message+' Setup files kept because settings may have been saved. Reopen setup after checking sync.',{cause:error});
      try{await this.rollbackSetup(created,error);}
      finally{await libraryWrites(this).removeCreatedFolders(folders);}
    }
    throw error;
  }finally{this.initializing=false;}}
  async rollbackSetup(created,error,guard=libraryWrites(this)){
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
        await guard.rollback(file,text);
      }catch{kept.push(path);}
    }
    if(kept.length){
      const sample=kept.slice(0,3).join(', ')+(kept.length>3?'…':'');
      throw Error((error.message||'Setup failed.')+' Review the files kept in this vault before retrying, including '+sample+'.',{cause:error});
    }
  }
 async activate(){
  if(this.disposed||this.activeCore)return;
  if(this.activating)return this.activating;
  // Core registers commands and callbacks before its first await. Only unload can undo them.
  if(this.coreStarted)throw Error('Library startup was interrupted. Reload Obsidian before opening the library again.');
  this.activating=(async()=>{
   const status=await this.setupStatus();
   if(this.disposed)return;
   if(!status.ready||!status.ok)throw Error(status.reason||'Complete research library setup first.');
   if(status.folder){
    if(!status.folder.scope.active())throw Error(Folder.mismatch);
    this.libraryScope=status.folder.scope;
    this.folderIdentity=status.folder.identity;
    const Naming=require('./naming'),check=new Naming(this),unfinished=await check.interrupted();
    if(this.disposed)return;
    if(unfinished){
     check.reviewInterrupted(unfinished);
     throw Error('Library paused until the interrupted rename has been checked.');
    }
   }
   this.requireCurrentSetup=true;
   this.coreStarted=true;
   await super.onload();
   if(this.disposed)return;
   await this.projectReady;if(this.disposed)return;
   await this.annotationWorkflow.organizationReady;if(this.disposed)return;
   await this.searchReview.ready;
   if(this.disposed)return;
   this.activeCore=true;
   this.setupIcon?.remove();
  })();
  try{return await this.activating;}finally{this.activating=null;}
 }
};
