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
  return imageUrls.includes(currentImage)&&imageUrls.every((url,index)=>{
    if(typeof url!=='string'||!url.startsWith(root))return false;
    const match=receiptImage.exec(url.slice(root.length));
    if(!match||ids.has(match[1]))return false;
    // A reviewed book title must travel with its original cover, even after reordering.
    if (family.photoIds && family.photoIds[family.labels.indexOf(imageLabels[index])] !== match[1]) return false;
    ids.add(match[1]);return true;
  });
}

// Explicit saved words or exact SKU-bound supplier suffixes only. Angles and
// uncertain labels remain gallery photos, never invented stock variants.
// Use explicit names on completed shared-SKU receipts. A supplier letter
// identifies a photo within this family, never a new stock code.
const plainColours = ['Bronze', 'Copper', 'Violet', 'Lilac', 'Navy', 'Teal', 'Maroon', 'Coral', 'Mint', 'Aqua', 'Magenta', 'Fuchsia', 'Ivory', 'Lime Green'];
const cleanName = name => {
  if (!name || name.length > 80 || !/^[\p{L}\d][\p{L}\p{M}\d '&’()+.-]*$/u.test(name)
    || /\.(?:png|jpe?g|webp)$/i.test(name)
    || /^(?:front|back|side|top|detail|photo|angle|overview|packaging|alternate|rear)(?:\s+view)?(?:\s*#?\d+)?$/i.test(name)) return null;
  return name;
};

function namedChoice(sku, raw) {
  const text = raw.trim().replace(/ +/g, ' ');
  const explicit = /^(?:colou?r|fragrance|scent|design|pattern|style|flavou?r|variant)\s*:\s*(.+)$/i.exec(text);
  if (explicit) return cleanName(explicit[1]);
  const code = String(sku || '').trim().toUpperCase();
  if (code && text.toUpperCase().startsWith(code)) {
    const sachet = /^[A-Z]\s+(?:HOOK\s+)?([A-Z][A-Z '-]{0,55})\s+SACHET$/i.exec(text.slice(code.length));
    if (sachet) {
      const scent = sachet[1].toLowerCase().replace(/^jasmin$/, 'jasmine');
      return cleanName(scent.replace(/\b[a-z]/g, c => c.toUpperCase()));
    }
  }
  return plainColours.find(colour => colour.toLowerCase() === text.toLowerCase()) || null;
}

export function publicationColourLabel(sku, label) {
  if (typeof label !== 'string' || label.length > 500 || /[\u0000-\u001f\u007f]/.test(label)) return null;
  const named = namedChoice(sku, label);
  if (named || /^(?:colou?r|fragrance|scent|design|pattern|style|flavou?r|variant)\s*:/i.test(label.trim())) return named;
  return legacyColour(sku, label);
}

function legacyColour(sku, label) {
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
  const oldNames = new Map();
  for (let index = 0; index < imageUrls.length; index++) {
    const label = designs ? imageLabels[index].replace(/^978\d{10} \| /,'') : reviewedPhotos.find(photo=>photo.sku===sku&&photo.image===imageUrls[index])?.label || publicationColourLabel(sku, imageLabels[index]);
    if (!label) continue;
    // Only retain unambiguous old names for the same receipt photo.
    if (!designs && typeof imageLabels[index] === 'string' && imageLabels[index].length <= 500 && namedChoice(sku, imageLabels[index]) === label) {
      const old = legacyColour(sku, imageLabels[index]);
      if (old) {
        if (!oldNames.has(old)) oldNames.set(old, new Set());
        oldNames.get(old).add(label);
      }
    }
    const option = options.get(label);
    if (option) option.images.push(imageUrls[index]);
    else options.set(label, {label,image:imageUrls[index],images:[imageUrls[index]]});
  }
  const names = new Set([...options.keys()].map(name => name.toLowerCase()));
  for (const [old, targets] of oldNames) {
    if (targets.size !== 1 || names.has(old.toLowerCase())) continue;
    const [name] = targets;
    const option = options.get(name);
    option.aliases = [...(option.aliases || []), old];
  }
  return options.size > 1 ? {sku,currentImage,imageUrls:[...imageUrls],options:[...options.values()]} : null;
}
