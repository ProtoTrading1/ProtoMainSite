// NEVER MERGE: a two-product Test adapter. The Test project's key stays inside its Edge Function.
export const TEST_GATEWAY='https://pyrwimlmmruxtuxhdsom.supabase.co/functions/v1/showroom-visibility-test-20261204';
export function showroomTestGateway(authorization,apikey,transport=fetch){
 const request=async(body,signal)=>{const response=await transport(TEST_GATEWAY,{method:'POST',headers:{authorization,'x-auth-apikey':apikey,'content-type':'application/json'},body:JSON.stringify(body),signal:signal||AbortSignal.timeout(15000),redirect:'error'});const result=await response.json();if(!response.ok)throw Object.assign(Error(result.error?.message||result.error||'Test gateway unavailable'),{status:response.status});return result;};
 return {rpc(name,args){let signal;return {abortSignal(value){signal=value;return this;},then(resolve,reject){return request({kind:'rpc',name,args},signal).then(resolve,reject);}};},from(table){let field='sku',skus=[];return {select(){return this;},in(k,values){field=k;skus=values;return this;},eq(k,v){field=k;skus=[v];return this;},limit(){return this;},then(resolve,reject){return request({kind:'rows',table,field,skus}).then(resolve,reject);}};}};
}
