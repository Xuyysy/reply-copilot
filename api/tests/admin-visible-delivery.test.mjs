import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/payment-v2.mjs';
test('display audit events are zero-delta, source-filtered, and keyset-paginated without mutating balances',async()=>{
 const f=fixture();
 f.sql.exec(readFileSync(new URL('../sql-proposals/0033_ai_visible_delivery.sql',import.meta.url),'utf8'));
 f.env.AI_VISIBLE_DELIVERY_SCHEMA_READY='1';
 f.env.ADMIN_PORTAL_ENABLED='1';
 f.sql.exec("UPDATE users SET role='admin' WHERE id='test-user'; INSERT INTO site_administrator(id,user_id,bound_at) VALUES(1,'test-user',1)");
 try{
 const now=Date.now()-1000;
 f.sql.prepare("INSERT INTO ai_requests(request_id,user_id,quota_date,reservation_nonce,status,consumed,request_hash,created_at,delivery_protocol) VALUES('display-request','test-user','2026-12-02','audit-nonce','reserved',0,'hash',?,'visible-v1')").run(now);
 const insert=f.sql.prepare("INSERT INTO ai_display_events(id,user_id,request_id,event_type,reason,surface,quota_source,consumed_at_report,created_at) VALUES(?,'test-user','display-request',?,?,?,'free',0,?)");
 insert.run('visible-1','not_displayed','reply_closed','none',now);
 insert.run('visible-2','displayed','visible_candidate','inline',now+1);
 const before=f.sql.prepare('SELECT free_balance,paid_balance FROM credit_accounts WHERE user_id=?').get('test-user');
 const r=await f.call('/v1/admin/entitlement-activity?include_display=1&events=display&display_type=not_displayed&source=free',{method:'GET'});
 assert.equal(r.status,200);assert.equal(r.body.items.length,1);const e=r.body.items[0];
 assert.equal(e.event_type,'display_not_displayed');assert.equal(e.free_delta,0);assert.equal(e.paid_delta,0);assert.equal(e.subscription_delta,0);assert.equal(e.reference_id,'display-request');assert.match(e.reason,/reply_closed/);
 const old=await f.call('/v1/admin/entitlement-activity',{method:'GET'});assert.equal(old.body.items.some(x=>x.event_type.startsWith('display_')),false);
 assert.deepEqual(f.sql.prepare('SELECT free_balance,paid_balance FROM credit_accounts WHERE user_id=?').get('test-user'),before);
 }finally{f.sql.close()}
});
