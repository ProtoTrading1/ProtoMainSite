import families from '../../lib/reviewed-publication-design-families.json' with {type:'json'};
export const family=families.find(f=>f.sku==='JB00834');
const root=family.anchor.slice(0,family.anchor.lastIndexOf('/',family.anchor.lastIndexOf('/')-1)+1);
export const labels=[family.labels[3],...family.labels.filter((_,i)=>i!==3)];
export const images=[family.anchor,...Array.from({length:7},(_,i)=>root+`10000000-0000-4000-8000-${String(i).padStart(12,'0')}/`+'b'.repeat(64)+'.png')];
export const gallery={sku:family.sku,currentImage:images[0],imageUrls:images,imageLabels:labels};
