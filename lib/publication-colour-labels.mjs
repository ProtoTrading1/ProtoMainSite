const words = ['Light Brown','Dark Brown','Sky Blue','Light Blue','Dark Blue','Light Green','Dark Green','Baby Pink','Bright Orange','Rose Gold','Turquoise','Burgundy','Purple','Orange','Yellow','Cream','Beige','Silver','Gold','Brown','Black','White','Green','Blue','Pink','Red','Grey','Gray'];
const abbreviations = {blk:'Black',blu:'Blue',brn:'Brown',bur:'Burgundy',whi:'White',red:'Red',yel:'Yellow',tur:'Turquoise',bei:'Beige',gry:'Grey',grn:'Green',pnk:'Pink',pur:'Purple',org:'Orange'};
const humanColour = new RegExp(`\\b(${words.join('|')})\\b`, 'gi');
const canonical = value => words.find(word => word.toLowerCase() === value.toLowerCase())?.replace('Gray','Grey');

import reviewedPhotos from './reviewed-publication-photo-labels.json' with { type:'json' };
import reviewedDesigns from './reviewed-publication-design-families.json' with { type:'json' };

// Design names are explicit reviews of an immutable publication, not guesses
// from arbitrary captions. Require the exact anchor, complete label set and
// distinct receipt-bound photos; changed or partial galleries stay unapproved.
function reviewedDesignFamily(sku, currentImage, imageUrls, imageLabels) {
  const family = reviewedDesigns.find(f=>f.sku===sku&&f.anchor===currentImage);
  if (!family || imageLabels.length!==family.labels.length
    || new Set(imageLabels).size!==family.labels.length
    || imageLabels.some(label=>!family.labels.includes(label))
    || new Set(imageUrls).size!==family.labels.length) return false;
  const root=currentImage.slice(0,currentImage.lastIndexOf('/',currentImage.lastIndexOf('/')-1)+1);
  const receiptImage=/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\/[a-f0-9]{64}\.png$/;
  const ids=new Set();
  return imageUrls.includes(currentImage)&&imageUrls.every(url=>{
    if(typeof url!=='string'||!url.startsWith(root))return false;
    const match=receiptImage.exec(url.slice(root.length));
    if(!match||ids.has(match[1]))return false;
    ids.add(match[1]);return true;
  });
}

// Explicit saved words or exact SKU-bound supplier suffixes only. Angles and
// uncertain labels remain gallery photos, never invented stock variants.
export function publicationColourLabel(sku, label) {
  if (typeof label !== 'string' || label.length > 500 || /[\u0000-\u001f\u007f]/.test(label)) return null;
  const text = label.split('|').at(-1).trim();
  const colours = [...new Set([...text.matchAll(humanColour)].map(match => canonical(match[1])))];
  if (colours.length === 1) return colours[0];
  if (colours.length > 1) return null;
  const stem = text.replace(/^Photo\s+\d+:\s*/i,'').replace(/\.[a-z]{3,4}$/i,'').replace(/\s*\([^)]*\)/g,'').replace(/\.\d+$/,'').replace(/[^a-z0-9]/gi,'').toUpperCase();
  const code = String(sku || '').replace(/[^a-z0-9]/gi,'').toUpperCase();
  return code && stem.startsWith(code) ? abbreviations[stem.slice(code.length).toLowerCase()] || null : null;
}

export function publicationColourGallery(sku, currentImage, imageUrls, imageLabels) {
  if (!Array.isArray(imageUrls) || !Array.isArray(imageLabels) || imageLabels.length !== imageUrls.length) return null;
  const designs=reviewedDesignFamily(sku,currentImage,imageUrls,imageLabels);
  if(reviewedDesigns.some(f=>f.sku===sku)&&!designs)return null;
  const options = new Map();
  for (let index = 0; index < imageUrls.length; index++) {
    const label = designs ? imageLabels[index] : reviewedPhotos.find(photo=>photo.sku===sku&&photo.image===imageUrls[index])?.label || publicationColourLabel(sku, imageLabels[index]);
    if (!label) continue;
    const option = options.get(label);
    if (option) option.images.push(imageUrls[index]);
    else options.set(label, {label,image:imageUrls[index],images:[imageUrls[index]]});
  }
  return options.size > 1 ? {sku,currentImage,imageUrls:[...imageUrls],options:[...options.values()]} : null;
}
