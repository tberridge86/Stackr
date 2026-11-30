import test from 'node:test';
import assert from 'node:assert/strict';
import {isMissing,versionProgress,terminalPage,completeSetChecklist} from '../src/checklist-view.js';
test('master missing includes partly owned versions and unassigned physical copies',()=>{
  const card={cardId:'a',variants:[{variantId:'holo'},{variantId:'reverse'}]};
  const holdings=[{cardId:'a',variantId:'holo',quantity:4},{cardId:'a',variantId:null,quantity:2}];
  assert.equal(isMissing(card,holdings,false),false);assert.equal(isMissing(card,holdings,true),true);
  assert.deepEqual(versionProgress(card,holdings),{owned:1,total:2});
  assert.equal(isMissing(card,[...holdings,{cardId:'a',variantId:'reverse',quantity:1}],true),false);
  assert.equal(isMissing({cardId:'a',variants:[]},holdings,true),true);
});
test('a complete set needs explicit terminal pagination and enough known printings',()=>{
  assert.equal(terminalPage({meta:{}}),false);assert.equal(terminalPage({}),false);
  assert.equal(terminalPage({meta:{pagination:{nextCursor:'opaque'}}}),false);
  assert.equal(terminalPage({meta:{pagination:{nextCursor:null}}}),true);
  assert.equal(completeSetChecklist({set:{total:7},cards:[],finished:true}),false);
  assert.equal(completeSetChecklist({set:{total:7},cards:[1,2,3,4,5,6],finished:true}),false);
  assert.equal(completeSetChecklist({set:{total:7},cards:[1,2,3,4,5,6,7],finished:false}),false);
  assert.equal(completeSetChecklist({set:{total:null},cards:[1],finished:true}),false);
  assert.equal(completeSetChecklist({set:{total:1},cards:[1],finished:true}),true);
});
