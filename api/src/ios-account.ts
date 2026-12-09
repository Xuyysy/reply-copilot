import type {Env} from "./types";
import {sessionFor} from "./auth";
import {response} from "./http";
import {accountState} from "./account";
export async function iosMe(request:Request,env:Env):Promise<Response>{
 const {session}=await sessionFor(request,env);
 const state=await accountState(env,session);
 const user=await env.DB.prepare("SELECT username FROM users WHERE id=?").bind(session.user_id).first<{username:string|null}>();
 const [local,domain]=session.email.split("@");
 return response({user:{userId:session.user_id,username:user?.username??null,accountLabel:(local||"").slice(0,1)+"***@"+(domain||"")},availableNow:state.availableNow},200,env,request);
}
