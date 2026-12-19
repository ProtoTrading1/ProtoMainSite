import { createShowroomStockReader } from './showroomStockObservation.js';
import { captureAuthIdentity, assertAuthIdentity, authenticatedGetJson } from './authHeaders';

export const readShowroomStock=createShowroomStockReader({session:captureAuthIdentity,assertSession:assertAuthIdentity,load:async(target,{signal})=>{const {response,data}=await authenticatedGetJson(`/api/stock?sku=${encodeURIComponent(target.sourceCode)}&website_sku=${encodeURIComponent(target.sku)}`,{cache:'no-store',signal,timeoutMs:25000});if(!response.ok)throw Error('Current stock unavailable');return data;}});
