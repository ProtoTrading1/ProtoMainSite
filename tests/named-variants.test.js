import test from 'node:test';
import {attachArchivePublicationGalleries} from '../lib/archive-publication-galleries.mjs';
import {reviewedColourOptions,withReviewedColourPhoto} from '../lib/reviewed-colour-options.mjs';
import assert from 'node:assert/strict';
import { publicationColourGallery, publicationColourLabel } from '../lib/publication-colour-labels.mjs';

const sku = '100178';
const labels = ['Jasmine','Lemongrass','Rose','Ocean','Lavender','Lemon'];
const imageLabels = ["100178A HOOK JASMIN SACHET","100178B HOOK LEMONGRASS SACHET","100178C HOOK ROSE SACHET","100178D HOOK OCEAN SACHET","100178E HOOK LAVENDER SACHET","100178F HOOK LEMON SACHET"];
const imageUrls = labels.map((_, i) => 'https://admin.proto.co.za/api/archive-publication-image/' + 'a'.repeat(64) + '/10000000-0000-4000-8000-00000000000' + i + '/' + String(i).repeat(64) + '.png');
const currentImage = imageUrls[0];
const gallery = {sku,currentImage,imageUrls,imageLabels};

test('shared labels across SKUs distinguish named variants from views', () => {
  assert.equal(publicationColourLabel('001','001A HOOK WHITE ROSE SACHET'),'White Rose');
  assert.equal(publicationColourLabel('OTHER',imageLabels[0]),null);
  assert.equal(publicationColourLabel('002','Design: Blue birds'),'Blue birds');
  assert.equal(publicationColourLabel('002','Fragrance: Sweet Pea'),'Sweet Pea');
  assert.equal(publicationColourLabel('002','Colour: Petrol Blue'),'Petrol Blue');
  for(const label of ['Front view','Design: Back','Design: box.jpg','Photo 1','100236A GLASS VASE H15.5 W20CM']) assert.equal(publicationColourLabel('100236',label),null);
  assert.equal(publicationColourGallery(sku,currentImage,imageUrls,imageLabels.map(()=>imageLabels[0])),null);
  const variants=publicationColourGallery(sku,currentImage,imageUrls,imageLabels);
  assert.deepEqual(variants.options.map(o=>o.label),labels);
  assert.deepEqual(variants.options.map(o=>o.image),imageUrls);
});

test('all six scents keep the exact code, selling unit, stock and price', async()=>{
  const client={rpc(name){return {abortSignal:async()=>({data:name==='loader_archive_publication_galleries_v2'?[gallery]:[]})};}};
  const product={sku,image:currentImage,images:[currentImage],stockQty:23,price:14,unitsOfIssue:'EACH'};
  for(const destination of ['website','instore']){
    const [p]=await attachArchivePublicationGalleries([product],client,destination);
    assert.deepEqual(reviewedColourOptions(p).map(o=>o.label),labels);
    labels.forEach((label,i)=>{
      const choice=withReviewedColourPhoto(p,label);
      assert.equal(choice.image,imageUrls[i]);
      for(const key of ['sku','stockQty','price','unitsOfIssue'])assert.equal(choice[key],product[key]);
    });
  }
});

test('numbered views stay photos and old colour preferences retain unique identities', () => {
  const two = labels => publicationColourGallery('TEST',currentImage,imageUrls.slice(0,2),labels);
  assert.equal(two(['Design: Front view 1','Design: Back view 2']),null);
  const variants=two(['Colour: Gray','Colour: Petrol Blue']);
  assert.deepEqual(variants.options.map(o=>o.aliases),[['Grey'],['Blue']]);
  assert.ok(two(['Colour: Steel Blue','Colour: Petrol Blue']).options.every(o=>!o.aliases));
  const product={sku:'TEST',image:currentImage,images:variants.imageUrls,publicationColourGallery:variants};
  assert.equal(withReviewedColourPhoto(product,'Blue').image,imageUrls[1]);
});

import families from '../lib/reviewed-publication-design-families.json' with {type:'json'};
import photos from '../lib/reviewed-publication-photo-labels.json' with {type:'json'};

test('reviewed book choices require the complete set of matching covers',()=>{
  const books=families.filter(f=>f.photoIds);
  assert.ok(books.length>=22);
  for(const {sku,anchor,labels,photoIds} of books){
    const urls=photoIds.map(id=>anchor.replace(photoIds[0],id));
    const choices=(images,names)=>publicationColourGallery(sku,anchor,images,names);
    assert.deepEqual(choices(urls,labels).options.map(o=>o.label),labels.map(l=>l.slice(16)));
    assert.equal(choices(urls,[...labels].reverse()),null);
    assert.equal(choices(urls.slice(1),labels.slice(1)),null);
    assert.deepEqual(choices([...urls].reverse(),[...labels].reverse()).options.map(o=>o.image),[...urls].reverse());
  }
});

test('reviewed finishes and assortments are bound to the exact product photos',()=>{
  for (const code of ['100236','PTSA']){
    const rows=photos.filter(x=>x.sku===code);
    const images=rows.map(x=>x.image);
    const group=publicationColourGallery(code,images[0],images,['Photo 1','Photo 2']);
    assert.deepEqual(group.options.map(o=>o.label),rows.map(x=>x.label));
    assert.equal(publicationColourGallery('OTHER',images[0],images,['Photo 1','Photo 2']),null);
  }
  for(const [code,name] of [['20-3537','Clear'],['20-3541','Clear'],['20-3539','Lime'],['O-HFS3006','Blue']]){
    const url=photos.find(p=>p.sku===code&&p.label===name).image;
    assert.deepEqual(publicationColourGallery(code,url,[url,'other'],['Photo 1','White']).options.map(o=>o.label),[name,'White']);
  }
});
