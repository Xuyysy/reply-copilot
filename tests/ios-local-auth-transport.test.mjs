import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createLocalAuthTransport, FIXTURE_DEVICE, FIXTURE_TOKEN, FIXTURE_SESSION} from './ios-userscript/local-auth-transport.mjs';

async function server(t, handler) {
  const s = createServer(handler);
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(async () => { s.closeAllConnections(); await new Promise(resolve => s.close(resolve)); });
  return `http://127.0.0.1:${s.address().port}`;
}
const exchange = {op:2, method:'POST', path:'/v1/extension/exchange', body:{deviceToken:FIXTURE_TOKEN}};
const json = (res, value) => { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(value)); };

test('local auth transport sends only exact fixture device flow descriptors', async t => {
  const requests = [];
  const origin = await server(t, async (req,res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    requests.push({path:req.url, method:req.method, body:body ? JSON.parse(body) : null,
      authorization:req.headers.authorization, cookie:req.headers.cookie, referer:req.headers.referer});
    json(res, {ok:true});
  });
  const send = createLocalAuthTransport(origin);
  const commands = [
    {op:1,method:'POST',path:'/v1/extension/device-code',body:{deviceId:FIXTURE_DEVICE}},
    exchange,
    {op:3,method:'GET',path:'/v1/me',bearer:FIXTURE_SESSION},
    {op:4,method:'POST',path:'/v1/auth/logout',body:{},bearer:FIXTURE_SESSION}
  ];
  for (const c of commands) assert.deepEqual(await send(c), {ok:true});
  assert.deepEqual(requests.map(r=>[r.method,r.path,r.body,r.authorization]), [
    ['POST','/v1/extension/device-code',{deviceId:FIXTURE_DEVICE},undefined],
    ['POST','/v1/extension/exchange',{deviceToken:FIXTURE_TOKEN},undefined],
    ['GET','/v1/me',null,'Bearer '+FIXTURE_SESSION],
    ['POST','/v1/auth/logout',{},'Bearer '+FIXTURE_SESSION]
  ]);
  assert.ok(requests.every(r=>r.cookie===undefined && r.referer===undefined));
});

test('reject nonlocal or noncanonical origins before dispatch', () => {
  for (const origin of ['https://fixture.invalid','http://localhost:8000','http://127.0.0.1:80','http://127.0.0.1:8000/','http://127.0.0.1:8000@evil.invalid','http://127.0.0.1:99999']) {
    assert.throws(()=>createLocalAuthTransport(origin), {code:'LOCAL_ONLY'});
  }
});

test('reject arbitrary paths, values, headers and nonfixture credentials without network', async t => {
  let hits=0;
  const send=createLocalAuthTransport(await server(t, (_req,res)=>{hits++;json(res,{});}));
  for (const bad of [{...exchange,path:'/v1/extension/exchange?x=1'}, {...exchange,path:'//evil.invalid'},
    {...exchange,method:'GET'}, {...exchange,body:{deviceToken:'c'.repeat(64)}}, {...exchange,headers:{Cookie:'synthetic'}},
    {...exchange,body:{deviceToken:FIXTURE_TOKEN,extra:'unexpected'}}, {op:1,method:'GET',path:'/v1/me',bearer:'c'.repeat(64)}]) {
    await assert.rejects(send(bad), {code:'INVALID_FIXTURE_COMMAND'});
  }
  assert.equal(hits,0);
});

for (const status of [301,302,303,307,308]) {
  test(`redirect ${status} is rejected before any second-server request`, async t => {
    let landingHits=0, sourceHits=0;
    const landing=await server(t, (_req,res)=>{landingHits++;json(res,{});});
    const source=await server(t, async (req,res)=>{
      let body='';for await (const chunk of req) body+=chunk;
      sourceHits++;
      assert.deepEqual(JSON.parse(body), exchange.body);
      res.writeHead(status,{Location:landing+'/unexpected'});res.end();
    });
    await assert.rejects(createLocalAuthTransport(source)(exchange), {code:'TRANSPORT_UNCERTAIN'});
    assert.equal(sourceHits,1);assert.equal(landingHits,0);
  });
}

test('same-origin redirect is also rejected before reaching another path', async t => {
  const hits=[];
  const origin=await server(t,(req,res)=>{hits.push(req.url);res.writeHead(307,{Location:'/unexpected'});res.end();});
  await assert.rejects(createLocalAuthTransport(origin)(exchange), {code:'TRANSPORT_UNCERTAIN'});
  assert.deepEqual(hits,[exchange.path]);
});

test('malformed, oversized, and non-200 responses are uncertain and errors are redacted', async t => {
  const cases=[[200,'application/json','not-json'],[200,'application/json',JSON.stringify({big:'x'.repeat(17000)})],
    [200,'text/html','<html>'],[403,'application/json',JSON.stringify({secret:FIXTURE_TOKEN})]];
  for (const [status,type,body] of cases) {
    const origin=await server(t,(_req,res)=>{res.writeHead(status,{'Content-Type':type});res.end(body);});
    await assert.rejects(createLocalAuthTransport(origin)(exchange), err=>err.code==='TRANSPORT_UNCERTAIN' && err.message==='TRANSPORT_UNCERTAIN');
  }
});
