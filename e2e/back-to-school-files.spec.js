import {test,expect} from '@playwright/test';
import {catalogueProducts,installAccessibilityServices,signInCatalogue} from './helpers/accessibility-services.js';
const make=(sku,name,category,extra={})=>({...catalogueProducts[0],sku,id:sku,code:sku,barcode:sku,name,title:name,categoryPath:['Stationery'],schoolCollection:{ready:true,category,booksEligible:false},...extra});
const rows=[make('SYNTHETIC-DISPLAY','Synthetic display book A4 30 pages','accessories'),make('SYNTHETIC-POCKETS','Synthetic filing pockets A4 20PC','other',{unitsOfIssue:'20PC'}),make('SYNTHETIC-FOLDER','Synthetic button folder A4','accessories'),make('SYNTHETIC-UNKNOWN','Synthetic Unifile pockets of 100','other',{unitsOfIssue:'PACK 100',stockQty:null,stockOnHand:null,stockSource:'unavailable',stockCheckedAt:null}),make('SYNTHETIC-BOOK','Synthetic Freedom college exercise book A4 72 pages','books',{schoolCollection:{ready:true,category:'books',booksEligible:true}}),make('SYNTHETIC-OTHER-BOOK','Synthetic other college exercise book','books'),make('SYNTHETIC-DIVIDER','Synthetic file dividers',undefined),make('SYNTHETIC-COSMETIC','Synthetic foot file',undefined)];
test('Files menu retains filing packs, separates unknowns and clears search when changing product type',async({page,context})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await installAccessibilityServices(context,{products:rows});await signInCatalogue(page);
 if(page.viewportSize().width<901){await page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Categories',exact:true}).click();await page.getByRole('dialog',{name:'Browse categories'}).getByRole('button',{name:'Back to School',exact:true}).click();}
 else await page.locator('.header-nav').getByRole('button',{name:'Back to School',exact:true}).click();
 const nav=page.getByRole('navigation',{name:'School supply categories'}),grid=page.locator('.catalog-page');
 await nav.getByRole('button',{name:'Files',exact:true}).click();await expect(grid.locator('.product-card')).toHaveCount(3);
 for(const row of rows.slice(0,3))await expect(grid.getByRole('button',{name:`View ${row.name}`,exact:true})).toBeVisible();
 await expect(grid.locator('.product-card').filter({hasText:rows[1].name}).locator('.pc-order-quantity')).toContainText('20');
 for(const row of rows.slice(3))await expect(grid.getByRole('button',{name:`View ${row.name}`,exact:true})).toHaveCount(0);
 await page.getByRole('region',{name:'Back to School collection'}).getByRole('combobox').selectOption('needs-checking');await expect(grid.getByRole('button',{name:`View ${rows[3].name}`,exact:true})).toBeVisible();await expect(grid.locator('.product-card')).toHaveCount(1);
 await page.getByRole('region',{name:'Back to School collection'}).getByRole('combobox').selectOption('available');
 await page.goto('/#/?collection=back-to-school&schoolCategory=files&q=unmatched');await expect(page.getByRole('heading',{name:'No products match your current filters.'})).toBeVisible();
 await nav.getByRole('button',{name:'Books',exact:true}).click();await expect(page).not.toHaveURL(/q=/);await expect(grid.getByRole('button',{name:`View ${rows[4].name}`,exact:true})).toBeVisible();await expect(grid.getByRole('button',{name:`View ${rows[5].name}`,exact:true})).toHaveCount(0);
 await nav.getByRole('button',{name:'Files',exact:true}).click();await expect(grid.locator('.product-card')).toHaveCount(3);
 await page.getByRole('button',{name:'Reset school filters',exact:true}).click();await expect(nav.getByRole('button',{name:'All school supplies',exact:true})).toHaveAttribute('aria-pressed','true');expect(errors).toEqual([]);
});
