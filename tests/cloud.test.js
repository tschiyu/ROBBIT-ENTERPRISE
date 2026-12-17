import test from 'node:test';
import assert from 'node:assert/strict';
import {Cloud} from '../cloud.js';
test('reject non-Supabase, HTTP, secret and legacy service role keys',()=>{
 assert.throws(()=>new Cloud('http://demo.supabase.co','key'));
 assert.throws(()=>new Cloud('https://supabase.co.evil.test','key'));
 assert.throws(()=>new Cloud('https://demo.supabase.co','sb_secret_test'));
 let jwt='abc.'+btoa(JSON.stringify({role:'service_role'}))+'.xyz';
 assert.throws(()=>new Cloud('https://demo.supabase.co',jwt));
});
test('auth, authenticated backup list and restore request shapes (mock network)',async()=>{
 const original=globalThis.fetch, calls=[];
 globalThis.fetch=async(url,options)=>{
  calls.push({url,options});
  if(url.includes('/auth/v1/token'))return Response.json({user:{id:'u1',email:'test@example.test'},access_token:'token'});
  if(options.method==='POST')return new Response(null,{status:201});
  if(url.includes('select=data'))return Response.json([{data:{schema:1,active:null,cycles:[]}}]);
  return Response.json([{id:'fake',label:'test',created_at:'2026-12-16T00:00:00Z'}]);
 };
 try{let cl=new Cloud('https://demo.supabase.co','sb_publishable_test');
 await assert.rejects(()=>cl.list());
 assert.equal(await cl.login('test@example.test','test-password'),'test@example.test');
 assert.equal((await cl.list())[0].id,'fake');
 await cl.backup({schema:1,active:null,cycles:[]},'test');
 assert.equal(JSON.parse(calls[2].options.body).user_id,'u1');
 assert.equal(calls[2].options.headers.Authorization,'Bearer token');
 assert.equal((await cl.restore('fake')).schema,1);
 cl.logout();await assert.rejects(()=>cl.list());
 }finally{globalThis.fetch=original}
});
