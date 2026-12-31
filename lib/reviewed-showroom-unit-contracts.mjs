// Reviewed 30 December 2026 against exact website listings and live Positill.
// These are selling-unit balances. The website label describes the contents
// of ONE packet, card, box or set. No quantity conversion or price change.
// Pins described only by weight deliberately remain outside this contract.
const contracts = new Map([
 // Confirmed 31 December: one EACH means the retail box of 27 sheets.
 ['MU146-3',['MU146-3','EACH','MOTARRO FLASH CARDS MULTIPLICATION 27-SH','27PC','27PC']],
 ['ME164-32',['ME164-32','10PC','MOTARRO HEARTS FIMO BEADS 10PC']],
 ['ME164-34',['ME164-34','10PC','MOTARRO FRUIT FIMO BEADS 10PC']],
 ['ME164-4',['ME164-4','±16PCS','MOTARRO APPLE FIMO BEADS +-16PC']],
 ['ME164-45',['ME164-45','±16PCS','MOTARRO LIPS FIMO BEADS +-16PC']],
 ['ME164-46',['ME164-46','±16PCS','MOTARRO PAW FIMO BEADS +-16PC']],
 ['ME164-5',['ME164-5','±16PCS','MOTARRO GRAPES FIMO BEADS +-16PC']],
 ['8640000125',['8640000125-LPNK','6PC','PARTY PAPER FANS 6PC']],
 ['8640000126',['8640000126-MIXB','6PC','PARTY PAPER FANS 6PC']],
 ['8640000127',['8640000127-RED','6PC','PARTY PAPER FANS 6PC']],
 ['8640000128',['8640000128-LBLU','6PC','PARTY PAPER FANS 6PC']],
 ['8640000129',['8640000129-GRN','6PC','PARTY PAPER FANS 6PC']],
 ['8640000130',['8640000130-YEL','6PC','PARTY PAPER FANS 6PC']],
 ['8640000131',['8640000131-DPNK','6PC','PARTY PAPER FANS 6PC']],
 ['8640000132',['8640000132-BLK','6PC','PARTY PAPER FANS 6PC']],
 ['8640000133',['8640000133-MIXA','6PC','PARTY PAPER FANS 6PC']],
 ['8640000134',['8640000134-DGRN','6PC','PARTY PAPER FANS 6PC']],
 ['PD2',['PD2','50PC','PAPER PLATES 50PC 230MM']],
 ['PTSA',['PTSA','10PC','TISSUE PAPER 10PCS BRIGHT/PASTEL']],
 ['MF01',['MF01','2PC','DISHCLOTH  MICROFIBER 2PC 40X48CM','2PCE','2PCE']],
 ['MF08',['MF08','2PC','DISHCLOTH MICROFIBER 2PCE','2PCE','2PCE']],
 ['66-0505',['66-0505','50 SETS','FILE FASTENER 80MM 50SETS TREELINE','50SETS','50SETS']],
 ['708-021',['708-021','5PC','WALDO BLADES 5PC','CARD,5','CARD 5']],
 ['XD2',['XD2','6PC','XMAS CRACKERS 6PC SMALL','BOX,6','BOX 6']],
 ['CANDNEO',['CANDNEO','10PC','CANDLES NEON COLOURS 10PC','CARD','CARD']],
]);

export function matchesReviewedShowroomUnit(product, sourceCode, websiteUnit, observation) {
 const contract=contracts.get(sourceCode);
 if(!contract||!observation)return false;
 const [sku,unit,description,raw='PKT',normalized='PACK']=contract;
 return String(product?.sku||'').trim().toUpperCase()===sku
  &&websiteUnit===unit&&observation.sourceCode===sourceCode
  &&observation.sourceUnitsRaw===raw&&observation.sourceUnits===normalized
  &&observation.sourceDescription===description;
}
