const {test}=require('node:test'),assert=require('node:assert/strict'),View=require('../src/stable-note-view');
class Element{
 constructor(){this.attrs=new Map();this.childNodes=[];this.replacements=0;}
 get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
 get innerHTML(){return this.childNodes.map(n=>n.html).join('');}
 cloneNode(){const n=new Element();n.attrs=new Map(this.attrs);return n;}
 hasAttribute(n){return this.attrs.has(n);}getAttribute(n){return this.attrs.get(n);}setAttribute(n,v){this.attrs.set(n,v);}removeAttribute(n){this.attrs.delete(n);}
 replaceChildren(...nodes){this.childNodes=nodes;this.replacements++;}
}
const draw=text=>async el=>{el.childNodes=[{html:text}];};
test('Identical updates retain existing controls and their interactive state',async()=>{const el=new Element(),v=new View(el);await v.render(draw('More'),'same');const node=el.childNodes[0];node.expanded=true;await v.render(draw('More'),'same');assert.equal(el.childNodes[0],node);assert(node.expanded);assert.equal(el.replacements,1);});
test('Visible changes and changed action metadata update controls',async()=>{const el=new Element(),v=new View(el);await v.render(draw('Open'),'one');await v.render(draw('Resolved'),'one');assert.equal(el.innerHTML,'Resolved');await v.render(draw('Resolved'),'new source link');assert.equal(el.replacements,3);});
test('Late async renders cannot overwrite a newer state',async()=>{const el=new Element(),v=new View(el);let release;const old=v.render(async s=>{await new Promise(r=>release=r);await draw('old')(s);},'old');await v.render(draw('new'),'new');release();await old;assert.equal(el.innerHTML,'new');});
test('Disposing a view prevents a pending render from changing its DOM',async()=>{const el=new Element(),v=new View(el);let release;const work=v.render(async s=>{await new Promise(r=>release=r);await draw('old')(s);},'old');v.dispose();release();await work;assert.equal(el.replacements,0);});
