import type { Env } from "./types";
import { ApiFailure } from "./types";
import { requireIosRequest, iosOptions } from "./ios-policy";
import { requestDeviceCode, exchangeDevice } from "./device";
import { iosMe, entitlements } from "./account";
import { logout } from "./auth";
import { generate } from "./ai";
import { recoverGeneration } from "./quota";
import { reportDisplayOutcome } from "./display-outcome";

export async function routeIos(request:Request,env:Env):Promise<Response>{
  if(request.method==="OPTIONS")return iosOptions(request,env);
  const route=requireIosRequest(request,env);
  switch(route.action){
    case "issue":return requestDeviceCode(request,env,"ios");
    case "exchange":return exchangeDevice(request,env,"ios");
    case "me":return iosMe(request,env);
    case "entitlements":return entitlements(request,env);
    case "logout":return logout(request,env);
    case "generate":return generate(request,env);
    case "active":return recoverGeneration(request,env);
    case "recover":return recoverGeneration(request,env,route.id);
    case "abandon":return recoverGeneration(request,env,route.id,true);
    // Same owner-scoped display telemetry, atomic release and debit as Chrome.
    // No iOS-specific accounting service, no direct /delivered route.
    case "display":return reportDisplayOutcome(request,env,route.id!);
    default:throw new ApiFailure(404,"NOT_FOUND","接口不存在。");
  }
}
