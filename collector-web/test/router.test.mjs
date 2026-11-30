import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogueUrl,createHandler} from '../worker/router.js';

test('fixed public routes reject pricing, writes, arbitrary destinations, repeated filters and oversize pages', async()=>{
  for(const path of ['/api/catalogue/prices','/api/catalogue/holdings','/api/catalogue/https://evil.test','/api/catalogue/search?limit=51','/api/catalogue/search?q=a&q=b','/api/catalogue/search?token=secret']) {
    assert.throws(()=>catalogueUrl(new URL('https://collector.test'+path)));
  }
  const response=await createHandler({})(new Request('https://collector.test/api/catalogue/search',{method:'POST'}));
  assert.equal(response.status,405);
});

test('public GET forwards only validated route and filters; strips all incoming credentials',async()=>{
  let called;
  const handler=createHandler({}, async(url,options)=>{
    called={url,options};return Response.json({data:{results:[]},meta:{pagination:{nextCursor:null}}});
  });
  const response=await handler(new Request('https://collector.test/api/catalogue/search?q=Mew&language=ja&limit=30',{headers:{Authorization:'Bearer private',Cookie:'session=private',Origin:'https://collector.test','X-Forwarded-Host':'evil.test'}}));
  assert.equal(response.status,200);
  assert.equal(called.url,'https://api.stackrtcg.com/v1/search?q=Mew&language=ja&limit=30');
  assert.deepEqual(called.options.headers,{Accept:'application/json'});
  assert.equal(called.options.redirect,'error');
});

test('account scopes are stable per site user and distinct; no identity or credential echoed',async()=>{
  const handler=createHandler({});
  const read=async(user)=>handler(new Request('https://collector.test/api/session',{headers:user?{'oai-authenticated-user-id':user}:{}}));
  assert.equal((await read()).status,401);
  const a=await(await read('owner-A')).json(); const a2=await(await read('owner-A')).json();const b=await(await read('owner-B')).json();
  assert.equal(a.storageScope,a2.storageScope);assert.notEqual(a.storageScope,b.storageScope);
  assert.equal(a.stackrAccountConnected,false);assert.equal(JSON.stringify(a).includes('owner-A'),false);
});

test('upstream failures and non-JSON remain failures, never fake empty catalogues',async()=>{
  for(const upstream of [new Response('denied',{status:403}),new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),Response.json({error:{message:'failed'}})]){
    const r=await createHandler({},async()=>upstream)(new Request('https://collector.test/api/catalogue/search?q=Mew'));
    assert.equal(r.status,502);assert.ok((await r.json()).error);
  }
});
