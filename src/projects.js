const yamlHeader=require('./front-matter');
const {submitOnEnter,nameToggle}=require('./accessibility');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const {Modal,Setting,Notice,parseYaml}=require('obsidian');
const safe=value=>Desktop.portable(Desktop.fit(String(value).replace(/[\\/:*?"<>|#\[\]]/g,' ').replace(/\s+/g,' ').trim(),110));
const frontmatter=m=>'---\n'+Object.entries(m).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---\n\n';

class NewProjectModal extends Modal {
  constructor(projects,done){super(projects.app);this.projects=projects;this.done=done;}
  onOpen(){this.modalEl.addClass('research-dialog');
    this.titleEl.setText('Create a research project');let title='',field;
    new Setting(this.contentEl).setName('Project name').addText(c=>{field=c.inputEl;field.setAttribute('aria-label','Project name');c.setPlaceholder('e.g. Random walks').onChange(v=>title=v);setTimeout(()=>c.inputEl.focus(),0);});
    new Setting(this.contentEl).addButton(c=>{
      submitOnEnter(field,c.buttonEl);
      c.setButtonText('Create project').setCta().onClick(()=>this.projects.plugin.run(async()=>{
        if(this.saving)return;
        this.saving=true;c.setDisabled(true);
        try{
          const project=await this.projects.create(title);
          await this.projects.select(project.id);this.close();
          if(this.done)await this.done(project);else await this.projects.plugin.open(project.path);
        }finally{this.saving=false;c.setDisabled(false);}
      }));
    }).addButton(c=>c.setButtonText('Cancel').onClick(()=>this.close()));
  }
}
class PaperProjectsModal extends Modal {
  constructor(projects,file){super(projects.app);this.projects=projects;this.file=file;}
  onOpen(){this.modalEl.addClass('research-dialog');
    this.titleEl.setText('Projects for this paper');this.contentEl.createEl('p',{text:this.projects.plugin.fields(this.file).title || this.file.basename});
    const selected=new Set(this.projects.ids(this.projects.plugin.fields(this.file)));
    const available=this.projects.all();
    const missing=[...selected].filter(id=>!available.some(p=>p.id===id)).map(id=>({id,title:'Missing project · '+id+' (uncheck to remove)'}));
    for(const project of [...available,...missing])new Setting(this.contentEl).setName(project.title).addToggle(c=>nameToggle(c,project.title).setValue(selected.has(project.id)).onChange(v=>v?selected.add(project.id):selected.delete(project.id)));
    new Setting(this.contentEl).addButton(c=>c.setButtonText('Save projects').setCta().onClick(()=>this.projects.plugin.run(async()=>{await this.projects.assign(this.file,[...selected]);this.close();new Notice('Paper projects updated.');}))).addButton(c=>c.setButtonText('Cancel').onClick(()=>this.close()));
  }
}
class NewPaperFolderModal extends Modal {
  constructor(projects,project,done){
    super(projects.app);
    this.projects=projects;
    this.project=project;
    this.done=done;
  }
  onOpen(){
    this.modalEl.addClass('research-dialog');
    this.titleEl.setText('New paper folder');
    const root=this.projects.paperFolderRoot(this.project);
    const name=new Setting(this.contentEl).setName('Folder name').setDesc('Create a folder under '+root+'.');
    let input;
    name.addText(control=>{
      input=control.inputEl;
      input.setAttribute('aria-label','Folder name');
      control.setPlaceholder('e.g. Two-code constructions');
    });
    const feedback=this.contentEl.createEl('p',{cls:'research-meta',attr:{role:'status'}});
    let create;
    const submit=async()=>{
      if(this.creating)return;
      this.creating=true;
      create.setDisabled(true);
      feedback.setText('');
      try{
        const folder=await this.projects.createPaperFolder(this.project,input.value);
        this.close();
        await this.done(folder);
      }catch(error){
        feedback.setText(error.message);
        input.focus();
      }finally{
        this.creating=false;
        create.setDisabled(!input.value.trim());
      }
    };
    new Setting(this.contentEl)
      .addButton(control=>{create=control.setButtonText('Create folder').setCta().setDisabled(true).onClick(submit);})
      .addButton(control=>control.setButtonText('Cancel').onClick(()=>this.close()));
    input.addEventListener('input',()=>create.setDisabled(this.creating||!input.value.trim()));
    input.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing&&input.value.trim()){
        event.preventDefault();
        void submit();
      }
    });
    input.focus();
  }
}
module.exports=class Projects {
  constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.known={};}
  ids(fields){return [...new Set((Array.isArray(fields?.projects)?fields.projects:fields?.project?[fields.project]:[]).filter(x=>typeof x==='string'&&x))];}
  all(){return discover(this.plugin).markdown('projects').map(f=>{const cached=this.plugin.fields(f),m=cached.type==='research-project'?cached:this.known[f.path] || {};return {id:m.project_id,title:m.title || f.basename,path:f.path};}).filter(p=>p.id).sort((a,b)=>a.title.localeCompare(b.title));}
  async initialize(){
    if(this.plugin.disposed)return;
    const folder=discover(this.plugin).scope.paths.projects;
    if(!this.app.vault.getAbstractFileByPath(folder))await libraryWrites(this.plugin).createFolder(folder);
    if(this.plugin.disposed)return;
    for(const file of discover(this.plugin).markdown('projects')){
      if(this.plugin.disposed)return;
      const raw=(await this.app.vault.read(file)).replace(/\r\n?/g,'\n'),fm=parseYaml(raw.match(yamlHeader)?.[1] || '') || {};
      if(this.plugin.disposed)return;
      if(fm.type==='research-project'){this.known[file.path]=fm;continue;}
      if(!raw.includes('```research-library\nproject\n```'))continue;
      const id=this.slug(file.basename),fields={type:'research-project',project_id:id,title:file.basename};this.known[file.path]=fields;await this.plugin.update(file,fields);
    }
    if(this.plugin.disposed)return;
    // Preserve project memberships on existing paper/result/annotation notes.
    for(const file of discover(this.plugin).markdown()){
      if(this.plugin.disposed)return;
      if(!discover(this.plugin).indexPath(file.path))continue;
      const m=this.plugin.fields(file);if(!['research-project','research-result','research-annotation','imported-annotation','research-note'].includes(m.type)&&!discover(this.plugin).scope.isReference(file.path))continue;
      if(!m.project||Array.isArray(m.projects))continue;
      await this.plugin.update(file,{projects:[m.project]});
    }
    if(this.plugin.disposed)return;
    if(!this.all().length){
      // A new vault starts with one user-editable project rather than a subject
      // hard-coded into every capture/import operation.
      await this.create('Research');
    }
    if(this.plugin.disposed)return;
    const selected=this.plugin.pdfAnnotations.data.activeProject;
    if(!selected||selected!=='*'&&!this.all().some(p=>p.id===selected))await this.select(this.all()[0]?.id || '*');
  }
  slug(title){return safe(title).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80) || 'project';}
  layout(){return '```research-library\nproject-overview\n```\n\n## Saved results\n\n```research-library\nproject-results\n```\n\n## Papers\n\n```research-library\nproject-papers\n```\n\n## Comments\n\n```research-library\nproject-comments\n```';}
  async create(title){
    const name=safe(title);if(!name)throw new Error('Enter a project name.');
    const projects=this.all(),same=projects.find(p=>p.title.toLowerCase()===name.toLowerCase());if(same)return same;
    const base=this.slug(name);let id=base,n=2;while(projects.some(p=>p.id===id))id=base+'-'+n++;
    const folder=discover(this.plugin).scope.paths.projects;
    let path=folder+'/'+name+'.md';n=2;while(Desktop.lookup(this.app.vault,path))path=folder+'/'+name+' ('+n+++').md';
    if(!this.app.vault.getAbstractFileByPath(folder))await libraryWrites(this.plugin).createFolder(folder);
    const fields={type:'research-project',project_id:id,title:name},file=await libraryWrites(this.plugin).create(path,frontmatter(fields)+'# '+name+'\n\n'+this.layout()+'\n\n## Project notes\n\n');this.known[file.path]=fields;return {id,title:name,path:file.path};
  }
  active(){return this.plugin.pdfAnnotations.data.activeProject || '*';}
  context(file){const m=this.plugin.fields(file);return m.project_id || this.active();}
  async select(id){if(id!=='*'&&!this.all().some(p=>p.id===id))throw new Error('Project not found.');this.plugin.pdfAnnotations.data.activeProject=id;await this.plugin.pdfAnnotations.deletions.save();}
  async assign(reference,ids){
    if(ids.some(id=>!this.all().some(p=>p.id===id)))throw new Error('One of the selected projects no longer exists.');
    const unique=[...new Set(ids)],paper=this.plugin.paperInfo(reference);
    await this.plugin.update(reference,{projects:unique,project:unique[0] || null});
    if(paper.path)for(const note of this.plugin.annotationWorkflow.annotations().filter(f=>this.plugin.fields(f).source_pdf===paper.path))await this.plugin.update(note,{projects:unique,project:unique[0] || null});
  }
  paperIds(pdf){const reference=this.plugin.references().find(f=>this.plugin.paperInfo(f).path===pdf);return reference?this.ids(this.plugin.fields(reference)):this.active()==='*'?[]:[this.active()];}
  paperFolderRoot(id){
    const {paths}=discover(this.plugin).scope;
    if(id==='*')return paths.papers;
    const project=this.all().find(item=>item.id===id);
    if(!project)throw Error('Choose an existing project.');
    return paths.papers+'/'+project.path.slice(paths.projects.length+1,-'.md'.length);
  }
  folderForPaper(file){
    const path=this.plugin.paperInfo(file).path||this.plugin.fields(file).source_pdf;
    return typeof path==='string'?path.substring(0,path.lastIndexOf('/')):'';
  }
  paperFolders(id,papers){
    const root=this.paperFolderRoot(id);
    const created=this.plugin.paperImport.paperFolders('reading').filter(path=>path.startsWith(root+'/'));
    const inUse=papers.map(file=>this.folderForPaper(file)).filter(Boolean);
    return [...new Set([...created,...inUse])].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  }
  async createPaperFolder(id,value){
    const name=String(value||'').trim().normalize('NFC');
    if(!name||Desktop.reserved(name)||name.startsWith('.')||name.endsWith('.')||/[\\/:*?"<>|#[\]\p{Cc}]/u.test(name)||Buffer.byteLength(name)>120){
      throw Error('Enter a shorter folder name without slashes or special filename characters.');
    }
    const root=this.paperFolderRoot(id);
    Desktop.room(this.app.vault,root+'/'+name,'.pdf');
    await this.plugin.naming.ensure(root);
    const parent=this.app.vault.getAbstractFileByPath(root);
    if(!Array.isArray(parent?.children))throw Error('The project’s paper folder is unavailable.');
    const key=text=>text.normalize('NFC').toLowerCase();
    const existing=parent.children.find(child=>key(child.name)===key(name));
    if(existing){
      if(Array.isArray(existing.children))return existing.path;
      throw Error('A file already uses that name.');
    }
    const path=root+'/'+name;
    const folder=await libraryWrites(this.plugin).createFolder(path);
    return folder?.path||path;
  }
  contains(file,id){return !id||id==='*'||this.ids(this.plugin.fields(file)).includes(id);}
  annotationContains(file,id){const m=this.plugin.fields(file),reference=this.plugin.references().find(f=>this.plugin.paperInfo(f).path===m.source_pdf);return !id||id==='*'||(reference?this.ids(this.plugin.fields(reference)):this.ids(m)).includes(id);}
  newModal(done){new NewProjectModal(this,done).open();}
  newPaperFolderModal(project,done){new NewPaperFolderModal(this,project,done).open();}
  paperModal(file){new PaperProjectsModal(this,file).open();}
};
