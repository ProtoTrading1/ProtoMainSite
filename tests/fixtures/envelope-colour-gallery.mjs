const sku='20-3537',root='https://admin.proto.co.za/api/archive-publication-image/806b56cb9efcac67af4769c00513b842c1bb74d797fba66dbf7506df06fe4592/';
const ids=['04acd515-cf43-4790-b53a-a3c5a6434be7','100e2689-3f31-44c5-a156-878adc7a71e4','6cb199f3-7ed2-4531-abe3-6beb12dfd0ff','2ef3c002-044f-4c23-8e18-2e707fa16e77'];
const hashes=['9bdcfaac0ab3fea95339d1aec03467d54c4b55a6c12fcac3f14e48df47a7a40e','b3c99436e6a02591d49b16c92abd82e2994672647e3818df027b72e16ee711fb','4559b9cdb0fa20f4b0c30ce6864ba8e451c655e3c16010155fd72d988c407826','0d78e5c6121b5ad71354b9e235f45b12e50924b9caecf36191d2686b948a8107'];
const images=ids.map((id,i)=>root+id+'/'+hashes[i]+'.png');
const labels=['Blue','Clear','Green','Red'];
const gallery={sku,currentImage:images[0],imageUrls:images,imageLabels:labels.map((c,i)=>`BSC-${100+i} | 20-3537-${['02','40','04','03'][i]} | ${c} A5 Plastic Envelope with Stud`)};

export {sku,images,labels,gallery};
