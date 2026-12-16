import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
const names=['Red','Blue','Green','Yellow','Orange','Purple','Brown','Black','White','Grey'];
const client=row=>({rpc:name=>({abortSignal:async()=>({data:name.startsWith('loader_archive_publication_galleries')?[row]:[],error:null})})});
function fixture(count){
 const root='https://admin.proto.co.za/api/archive-publication-image/'+'a'.repeat(64)+'/';
 const images=Array.from({length:count},()=>root+randomUUID()+'/'+'b'.repeat(64)+'.png');
 return {product:{sku:'SYNTHETIC-GALLERY',image:images[0],images:[images[0]],price:12.5,stockQty:70,unitsOfIssue:'EACH'},row:{sku:'SYNTHETIC-GALLERY',currentImage:images[0],imageUrls:images,imageLabels:names.slice(0,count)}};
}
for(const count of [8,10])for(const destination of ['website','instore'])test(`${count}-photo synthetic ${destination} gallery preserves one product and label/image pairs`,async()=>{
 const f=fixture(count),[result]=await attachArchivePublicationGalleries([f.product],client(f.row),destination);
 assert.equal(result.images.length,count);assert.equal(result.sku,f.product.sku);assert.equal(result.stockQty,70);assert.equal(result.price,12.5);assert.equal(result.unitsOfIssue,'EACH');
 assert.deepEqual(result.publicationColourGallery.options.map(p=>p.label),names.slice(0,count));
 assert.deepEqual(result.publicationColourGallery.options.map(p=>p.image),f.row.imageUrls);
});
test('over-limit or duplicate receipt photos remain held',async()=>{
 const f=fixture(10);f.row.imageUrls.push(f.row.imageUrls[0]);f.row.imageLabels.push('Extra');
 assert.deepEqual(await attachArchivePublicationGalleries([f.product],client(f.row),'website'),[f.product]);
 f.row.imageUrls.pop();f.row.imageLabels.pop();f.row.imageUrls[9]=f.row.imageUrls[0];
 assert.deepEqual(await attachArchivePublicationGalleries([f.product],client(f.row),'website'),[f.product]);
});
test('hidden products and changed primary photos keep existing visibility and images',async()=>{
 const f=fixture(10),hidden={...f.product,imageStatus:'hidden'};
 assert.deepEqual(await attachArchivePublicationGalleries([hidden],client(f.row),'website'),[hidden]);
 const changed={...f.product,image:'https://synthetic.invalid/changed.png',images:['https://synthetic.invalid/changed.png']};
 assert.deepEqual(await attachArchivePublicationGalleries([changed],client(f.row),'website'),[changed]);
});

