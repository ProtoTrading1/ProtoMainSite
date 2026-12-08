// A scoped catalogue must never replace or inherit the ordinary catalogue.
// Keep source proof strict; failures settle until an explicit user retry.
export function createSchoolCatalogueCache({fetchRows,scrub,isEligible,now=Date.now,maxAgeMs=30000}) {
  let rows=null,pending=null,deadline=0,failed=false,generation=0;
  function read({force=false}={}) {
    if(pending)return pending;
    if(!force&&failed)return Promise.reject(new Error('School collection unavailable'));
    if(!force&&rows&&deadline>now())return Promise.resolve(scrub(rows,now()));
    const actor=generation;
    const request=Promise.resolve().then(fetchRows).then(result=>{
      if(actor!==generation)throw Error('Catalogue request cancelled');
      if(!Array.isArray(result))throw Error('School collection unavailable');
      let until=now()+maxAgeMs;
      for(const row of result.flatMap(p=>p?.isVariantGroup?p.variants||[]:[p])){
        if(!isEligible(row)||row.stockSource!=='positill_live')continue;
        const stamp=Date.parse(row.stockCheckedAt);
        if(Number.isFinite(stamp))until=Math.min(until,stamp+maxAgeMs);
      }
      rows=scrub(result,now());deadline=until;
      if(until<=now())throw Error('School collection unavailable');
      failed=false;return rows;
    }).catch(()=>{
      if(actor!==generation)throw Error('Catalogue request cancelled');
      failed=true;
      throw Error('School collection unavailable');
    }).finally(()=>{if(pending===request)pending=null;});
    pending=request;return request;
  }
  return {read,invalidate(){generation++;rows=null;pending=null;deadline=0;failed=false;}};
}
