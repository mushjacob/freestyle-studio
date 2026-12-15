/** The Browser's Current project folders redraw when what they list changes (library-browser.js refreshProjectTree):
 * in an FL-shaped project the footer counted FL's patterns live while the tree kept its count until a reload. */
import test from 'node:test';
import assert from 'node:assert/strict';

// A document just large enough for the folders: elements with children, classes, text and listeners.
class El{
 constructor(tag){this.tagName=tag;this.children=[];this.parent=null;this.className='';this.dataset={};this.listeners={};this.own='';}
 set textContent(value){this.own=String(value);this.children=[];}
 get textContent(){return this.own+this.children.map(child=>child.textContent).join('');}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 addEventListener(type,handler){(this.listeners[type]||=[]).push(handler);}
 replaceWith(node){const at=this.parent.children.indexOf(this);node.parent=this.parent;this.parent.children[at]=node;this.parent=null;}
 all(){return this.children.flatMap(child=>[child,...child.all()]);}
 querySelector(selector){const name=selector.replace(/^\./,'');return this.all().find(node=>node.className.split(' ').includes(name))||null;}
 querySelectorAll(selector){const name=selector.replace(/^\./,'');return this.all().filter(node=>node.tagName===name||node.className.split(' ').includes(name));}
}
const previous=globalThis.document;globalThis.document={createElement:tag=>new El(tag)};
const {CloudLibraryBrowser,projectTreeSignature}=await import('./library-browser.js');
test.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});

function fixture(){
 const h={patterns:[{id:'p1',name:'Pattern 1'},{id:'p2',name:'Pattern 2'}],channels:[{id:'c1',name:'Kick'}],automation:[],effects:[],selected:[]};
 const container=new El('section'),sounds=new El('div');sounds.className='library-list';
 h.browser=new CloudLibraryBrowser({container,getFeatureProject:()=>({patterns:[],channels:[]}),getProjectPatterns:()=>h.patterns,getRackChannels:()=>h.channels,getFlAutomation:()=>h.automation,getMixerEffects:()=>h.effects,onSelectPattern:id=>h.selected.push(id),call:async()=>({})});
 h.browser.mounted=true;container.append(h.browser.projectTree(),sounds);
 h.container=container;h.sounds=sounds;h.tree=()=>container.querySelector('.library-project-tree');
 h.summaries=()=>h.tree().querySelectorAll('summary').map(node=>node.textContent);return h;
}

test('the folders redraw when a pattern is added or deleted, and only then',()=>{
 const h=fixture(),first=h.tree();
 assert.deepEqual(h.summaries(),['Patterns (2)','Channels (1)','Automation (0)','Mixer effects (0)']);
 assert.equal(h.browser.refreshProjectTree(),false,'nothing changed: the same nodes stay');assert.equal(h.tree(),first);
 h.patterns=[...h.patterns,{id:'p3',name:'Pattern 3'}];
 assert.equal(h.browser.refreshProjectTree(),true);assert.notEqual(h.tree(),first);
 assert.deepEqual(h.summaries(),['Patterns (3)','Channels (1)','Automation (0)','Mixer effects (0)']);
 assert.equal(h.container.children[1],h.sounds,'the sound list beside the folders is not touched');assert.equal(h.container.children.length,2);
 h.patterns=h.patterns.slice(0,2);
 assert.equal(h.browser.refreshProjectTree(),true);assert.equal(h.summaries()[0],'Patterns (2)');
 assert.equal(h.browser.refreshProjectTree(),false);
});

test('channels, automation clips, names and mixer effects redraw too',()=>{
 const h=fixture();
 h.automation=[{id:'row-9',name:'Kick - Volume'}];assert.equal(h.browser.refreshProjectTree(),true);assert.equal(h.summaries()[2],'Automation (1)');
 h.automation=[];assert.equal(h.browser.refreshProjectTree(),true);assert.equal(h.summaries()[2],'Automation (0)');
 h.channels=[...h.channels,{id:'c2',name:'Clap'}];assert.equal(h.browser.refreshProjectTree(),true);assert.equal(h.summaries()[1],'Channels (2)');
 h.patterns=[{id:'p1',name:'Intro'},h.patterns[1]];assert.equal(h.browser.refreshProjectTree(),true);
 assert.ok(h.tree().querySelectorAll('button').some(node=>node.textContent==='Intro'),'a renamed pattern shows its new name');
 h.effects=[{key:'lane',name:'Insert 1',plugins:[{position:0,name:'Fruity Reeverb 2'}]}];assert.equal(h.browser.refreshProjectTree(),true);assert.equal(h.summaries()[3],'Mixer effects (1)');
});

test('an open folder stays open across a redraw, and nothing is drawn before the Browser is',()=>{
 const h=fixture(),folder=h.tree().querySelector('library-tree-patterns');
 folder.open=true;for(const handler of folder.listeners.toggle)handler();
 h.patterns=[...h.patterns,{id:'p3',name:'Pattern 3'}];h.browser.refreshProjectTree();
 assert.equal(h.tree().querySelector('library-tree-patterns').open,true);
 const empty=new CloudLibraryBrowser({container:new El('section'),getFeatureProject:()=>({patterns:[],channels:[]}),call:async()=>({})});
 assert.equal(empty.refreshProjectTree(),false,'not mounted');empty.mounted=true;assert.equal(empty.refreshProjectTree(),false,'no folders drawn yet: the next full render draws them');
});

test('the signature covers what the folders draw',()=>{
 const data={folders:{patterns:[{id:'p',name:'A'}],channels:[],automation:[]},lanes:[]};
 assert.equal(projectTreeSignature(data),projectTreeSignature(structuredClone(data)));
 assert.notEqual(projectTreeSignature(data),projectTreeSignature({...data,folders:{...data.folders,patterns:[{id:'p',name:'B'}]}}));
 assert.notEqual(projectTreeSignature(data),projectTreeSignature({...data,folders:{...data.folders,channels:[{id:'c',name:'A'}]}}));
});
