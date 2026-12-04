import test from 'node:test';
import assert from 'node:assert/strict';
import {attachCatalogueColourControls,controlledColourOptions,selectedColourDetails} from '../lib/catalogue-colour-controls.mjs';
import {applyPublishedColourChoices} from '../api/send-order.js';
const blue='https://example.test/blue.png',green='https://example.test/green.png';
const base={sku:'ANY',name:'Product',image:blue,images:[blue,green],price:55,stockQty:21,unitsOfIssue:'5PC'};
const rows=[{sku:'ANY',currentImage:blue,controls:[{image:blue,description:'Blue finish',unavailable:true,revision:1},{image:green,description:'Green finish',unavailable:false,revision:1}]}];
const client={rpc(name){if(name==='website_showroom_listing_policy_v1')return Promise.resolve({data:[],error:null});assert.equal(name,'website_colour_controls_v1');return Promise.resolve({data:rows,error:null});}};
test('colour settings change descriptions and orderability without touching source identity/price/stock',async()=>{
 const [p]=await attachCatalogueColourControls([base],client,'website');
 const options=controlledColourOptions(p,[{label:'Blue',image:blue},{label:'Green',image:green}]);assert.equal(options[0].unavailable,true);assert.equal(options[1].description,'Green finish');
 const chosen=selectedColourDetails(p,'Blue');assert.equal(chosen.colourDescription,'Blue finish');assert.equal(chosen.colourUnavailable,true);assert.equal(chosen.price,55);assert.equal(chosen.stockQty,21);assert.equal(base.colourControls,undefined);
});
test('server checks authoritative selected images for unavailable choices while preserving other same-SKU lines',async()=>{
 const existing={product:{...base,image:blue},qty:2,preference:'Blue'},original=structuredClone(existing);
 await assert.rejects(applyPublishedColourChoices([existing],client),error=>error.status===409&&/Blue.*unavailable/.test(error.message));assert.deepEqual(existing,original);
 const allowed=await applyPublishedColourChoices([{product:{...base,image:green},qty:3,preference:'Green'}],client);assert.equal(allowed[0].product.image,green);assert.equal(allowed[0].product.description,'Green finish');assert.equal(allowed[0].qty,3);
});
test('stale-main controls are ignored in catalogue rendering and a failed colour check never invents availability',async()=>{
 assert.deepEqual(await attachCatalogueColourControls([{...base,image:'https://example.test/replaced.png',images:['https://example.test/replaced.png']}],client,'website',{includeSingle:true}),[{...base,image:'https://example.test/replaced.png',images:['https://example.test/replaced.png']}]);
 const offline={rpc(){return Promise.resolve({error:Error('offline')});}};
 await assert.rejects(applyPublishedColourChoices([{product:base,qty:2,preference:'Blue'}],offline),error=>error.status===503);assert.equal(base.stockQty,21);
});
