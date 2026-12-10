const words = ['Light Brown','Dark Brown','Sky Blue','Light Blue','Dark Blue','Light Green','Dark Green','Baby Pink','Bright Orange','Rose Gold','Turquoise','Burgundy','Purple','Orange','Yellow','Cream','Beige','Silver','Gold','Brown','Black','White','Green','Blue','Pink','Red','Grey','Gray'];
const abbreviations = {blk:'Black',blu:'Blue',brn:'Brown',bur:'Burgundy',whi:'White',red:'Red',yel:'Yellow',tur:'Turquoise',bei:'Beige',gry:'Grey',grn:'Green',pnk:'Pink',pur:'Purple',org:'Orange'};
const humanColour = new RegExp(`\\b(${words.join('|')})\\b`, 'gi');
const canonical = value => words.find(word => word.toLowerCase() === value.toLowerCase())?.replace('Gray','Grey');

import reviewedPhotos from './reviewed-publication-photo-labels.json' with { type:'json' };

// Owner-confirmed flavours share the one LONG Positill product and balance.
// Exact labels only: never turn arbitrary gallery captions into order choices.
const longFlavours = ['Honey BBQ','Sour Cream','Salt & Vinegar','Thai Sweet Chilli',
  'Cheese and Spring Onion','Prawn','Flaming Chili','Turkish Kebab'];

// Explicit saved words or exact SKU-bound supplier suffixes only. Angles and
// uncertain labels remain gallery photos, never invented stock variants.
export function publicationColourLabel(sku, label) {
  if (typeof label !== 'string' || label.length > 500 || /[\u0000-\u001f\u007f]/.test(label)) return null;
  if (sku === 'LONG') return longFlavours.find(flavour => flavour.toLowerCase() === label.trim().toLowerCase()) || null;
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
  const options = new Map();
  for (let index = 0; index < imageUrls.length; index++) {
    const label = reviewedPhotos.find(photo=>photo.sku===sku&&photo.image===imageUrls[index])?.label || publicationColourLabel(sku, imageLabels[index]);
    if (!label) continue;
    const option = options.get(label);
    if (option) option.images.push(imageUrls[index]);
    else options.set(label, {label,image:imageUrls[index],images:[imageUrls[index]]});
  }
  return options.size > 1 ? {sku,currentImage,imageUrls:[...imageUrls],options:[...options.values()]} : null;
}
