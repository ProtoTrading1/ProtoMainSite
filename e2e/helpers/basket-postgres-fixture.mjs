import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import process from 'node:process';

// Runs in the isolated Playwright child only. Everything written by SQL is in
// a fresh process-memory PostgreSQL instance; no socket or data files.
assert.ok(process.send, 'Start this fixture through Playwright IPC');
assert.ok(process.env.FIXTURE_AUTH_TOKEN, 'Missing synthetic fixture token');
const source = new URL('../../', import.meta.url);
function checkedFile(name, hash) {
  const bytes = readFileSync(new URL(name, source));
  const digest = value => createHash('sha256').update(value).digest('hex');
  if (digest(bytes) === hash) return bytes;
  // Git can convert an LF source to CRLF on Windows.
  const canonical = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'));
  assert.equal(digest(canonical), hash, name);
  return canonical;
}
const portal = 'https://basket-portal.example.invalid';
const stock = 'https://basket-stock.example.invalid';
process.env.VITE_SUPABASE_URL = portal;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-no-provider-key';
process.env.VITE_STOCK_SUPABASE_URL = stock;
process.env.VITE_STOCK_SUPABASE_KEY = 'fixture-no-stock-key';
process.env.BREVO_API_KEY = 'fixture-non-credential-required-by-handler';
process.env.VERCEL_ENV = 'development';
process.env.STOCK_SQL_BRIDGE_URL = 'https://basket-positill.example.invalid';
process.env.STOCK_SQL_BRIDGE_KEY = 'synthetic-read-only-key';

const user = { id: '00000000-0000-4000-8000-000000000210', email: 'accessibility-e2e@example.invalid' };
const bearer = 'Bearer ' + process.env.FIXTURE_AUTH_TOKEN;
const jwtPayload = JSON.parse(Buffer.from(process.env.FIXTURE_AUTH_TOKEN.split('.')[1], 'base64url').toString());
assert.equal(jwtPayload.sub, user.id);
assert.equal(jwtPayload.email, user.email);
const db = await PGlite.create();
const setupSql = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb not null default '{}',raw_app_meta_data jsonb not null default '{}',email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
`;
await db.exec(setupSql);
// Pin the reviewed handlers (including colour-photo order reconstruction) and boundary helpers. The shallow CI
// checkout need not contain the parent commit to verify these payloads.
// Source pins reviewed against main 8fd6ac9e2050f4dee2461dea5940b3d714ddd86d.
// Search-only candidate supplements and stone tokens re-reviewed for PR #352.
// Shared catalogue search interpretation re-reviewed for the 7 Dec search update.
for (const [file, hash] of [
  ['lib/showroom-listing-policy.mjs', 'daf4b8508df6aff63ef7a8d3242652e84e8410adf5322056172c9853966b371c'],
  ['lib/catalogue-colour-controls.mjs', '73b9f866ed9a0fadb122ca16bc2bd29a748da761949035889dad638dabcdeeb7'],
  ['api/_showroom-stock.js', '486d074a463434e4b46b8eecf9e0c3a25a7332d145a267347765beed6509b21b'],
  ['lib/showroom-live-stock.mjs', 'd091a76b92cb33fe3ccadbecdac950b2bb794927180287b6a42907993b3514d5'],
  ['lib/reviewed-showroom-unit-contracts.mjs', '51fe116949a7fea631cf68c1773dfcd87b4bb7fab945d71802d50cb04279365c'],
  ['lib/stock-unit-comparison.mjs', '7c9e2ad244f45728a1e0ab50eec713764775bb51c2d88d232862f38f378f38fe'],
  ['lib/positill-selling-unit.mjs', '7893db950e86d630eee2081e6b244abed0ae26907524a8fe714ee62100d363c1'],
  ['lib/selling-unit.mjs', 'd6d8d6ba8030d7ee7bccf53f79cce18d1c9e44f407d6b47af084b7157ec554ff'],
  ['lib/product-availability.mjs', '1dda4ddcada1c4191c6483cba69a463df7138c467e836d98aeba7d840d82f6e1'],
  ['api/account-cart.js', '87b0e3fb6816895c52ccc47317fada9295cb9c92fd696123cc211d969ff4c285'],
  ['api/send-order.js', '3d20e800b00be650d721eadf47b8505642da90b117a54ed282d1dc87686276d1'],
  ['api/_essential-sender.js', '7af84bb7b6a668188d4f2d41516168e5f8dbf36257c665f0aa16341a5f9b78d1'],
  ['lib/reviewed-colour-options.mjs', '6ac7a60e04b9075a1ce9433ca9f54c813e81da2d9cfaf7071059d4292e1d0868'],
  ['lib/reviewed-publication-colours.mjs', 'e59c79c95bd48b2723493633d61b8d555c2f910e15e484adf44b5dd525c1f0fa'],
  ['lib/basket-lines.mjs', 'd2ed55dc8ac3e714a53345f60ce2def9f47731b772b5f3035f7b1ebc83ab82ff'],
  ['lib/item-preference.mjs', '18348e39712ee5700ca5cf9b022c458eccd808ec1f72625db28b12cc296bf996'],
  ['api/_instore-catalogue.js', '8804596eeeb377e2094d85e370e7fe9883bdb36c48fac6ef974de4f791656b79'],
  ['lib/instore-website-content.mjs', '74eab68fb2673b6eeb280edc4558e74048e141ffe45208e3afce9f836914feb1'],
  ['api/_834-family.js', '4fd60aeb35701542f2a34e465c00af27c30fae054cc4fbe8d9f005d7a7a40f36'],
  ['lib/834-customer-gallery.mjs', 'b7f18b3060ef245657c1a200bfdcf83c1e2b31831e1b29f87b2289f49ce0a839'],
  ['lib/834-order.mjs', '043ceddb6baa176337096a8510b7ba4c46d6466409889103e253ff5c87934f39'],
  ['lib/834-reviewed-views.json', '6b8a9aa38341bf2bfaae60b5b5d14bdf2faee7115e9bc42917333f9eadcf203a'],
  ['api/_cat07-family.js', '78f64e96bdcea77212ac08465ee00c321bdffe53146622d20b3b097dad9dcb1d'],
  // Bound case-insensitive alias lookup re-reviewed for PR #375; other source pins unchanged.
  ['api/stock.js', 'e64f79f1aa11474749d9dfa20235911cf69b4bb317c61f193b57503d53627c55'],
  ['api/extended-range.js', 'f253ca45a98d4b67a7743b33f06fe85ad4f5c2ec9daf7b25cac807a444b16402'],
  ['lib/display-photos.mjs', 'd51c1e07f0edce8c7865d36ed64a63299dceea0a915cc2fe228136bf88709f9f'],
  ['lib/instore-secondary-galleries.mjs', 'f09793970e317e7120175f18275b7205904a14924c63fa5e568bc449cb041995'],
  ['lib/cat07-customer-gallery.mjs', 'e12a3999c7329b43ee42233bf3dc079e013ba5f8fbaea5a8e62359a9af08d4f4'],
  ['lib/cat07-order-preview.mjs', 'de3c4c8482e94234263fa4e6c645d265f1bc8635d864c8b9466403d9d148b688'],
  ['lib/cat07-reviewed-views.json', 'd9a65530c70e5ab021aa1cbf54ef2fed5a79daf79cb6416eab609852d092ee22'],
  ['lib/instore-option-search.mjs', '9c8643250ad4b9ef9c5eabe3df7ea3b2ca7904d43b81a20af53b296d6d7a9b90'],
  ['lib/instore-discovery.mjs', 'd11d065987f77685785a3ff6e84c7fdba79ce89a52cb4b6d9d71030515f71a0d'],
  ['lib/verified-product-search-terms.mjs', 'fbf6f4be2ff25e89c7f7caac7f8393b3382b9e33500df7a831dd889628418f17'],
  ['lib/instore-page.mjs', '4e4169b6cf2e82b5cc4f047a18c290e6e39352ce288b18ccc82fb8494b24e08f'],
  ['lib/search-language.mjs', '06faf2272108ecd40dcbd63d3ca9f71027808b57e51194dbdf0f1594969509ed'],
  ['lib/search-normalization.mjs', 'd7c2c71b3898be9654374bcc83e2ca0e17343d8c5d282f74136d3b19fd6c1d2c'],
  ['src/lib/identifierNormalize.js', '174a9190e4444e822f4766a204b8e0a9dc1ca8e04f51800343f875ba1588b144'],
  ['lib/stone-search.mjs', 'a8039bfaefd8ea281abf1b6a80e48f7cb17058f1064c2b6e14ce69ae733ab26a'],
  ['lib/reviewed-plate-gallery.mjs', 'dfbbdeb47c3129549e55c2fad822ba0227e04c041a4df6e500d01f0e5dd7ec6d'],
  ['lib/reviewed-plate-gallery.json', '52e6f819d6cd70b954af1837dd3416417ddbf09bd789e7ed56b651bb5c618887'],
  ['lib/sarongi-instore-gallery.mjs', '21cb6d176e4b280d982a8a62b2d5cd80928eda9ef44ab1dea4202a714988beda'],
  ['lib/reviewed-colour-labels.json', '6ece43b7608f60c337b99f37579ece228d08bcce4c5751c92e379736416d3cd7'],
  ['lib/supplier-stock-list-20261124.json', '5ff8c54a780d572779ddf2d9e018c660f1e0b92d48af036e1272cb94a96fc99d'],
  ['api/_auth.js', '4357c812bd63adb2496c8a753e14cc20bf0a711e7c2dbc990408b37b42a81e68'],
  ['api/_order-replay.js', 'ad4ad04c55272b32d96755d6095aaf85f2c1bb41350ffcba0c9db3e544899282'],
  ['lib/stock-supabase.mjs', '8255a4a64f20477622cb1cba45af091919cb8085444f2c84da63f6e72b2b64d2'],
]) checkedFile(file, hash);
for (const [file, hash] of [
  ['migrations/001_initial.sql', '09f3c6ff6f56e134627988f95fb0d298469e01ca584f608a3a6211b6a2f9545e'],
  ['migrations/003_admin_workflows.sql', '89c1211b2c16236ac405fc2ffdf9c17c0852c30da66a0984349738e2a0b033e5'],
  ['migrations/004_trade_request_fields.sql', 'd4ee39799b40a2188472d82f051ac0324bc1548edc3366908a4370aa0bb8ce35'],
  ['migrations/017_order_number_sequence.sql', '85ed3ea00367a3052101da0ba353023243e3783bcb918b34988bd389baeadead'],
  ['migrations/021_proto_active_customers.sql', '202f6fadb2900abcc3e5b6d0948849312dcc5d7398cfa588e106507cae48a3bb'],
  ['migrations/024_orders_delivery_method.sql', 'cb79b35640d47b418093a9139666663985b3cd164b99b2bd32ddda6d81f6adcf'],
  ['migrations/030_orders_client_ref.sql', '36ece23805ec9592498ea0c0f5a4fe8a4444c0856b15367dad6b4e0f0e1def53'],
  ['migrations/033_move_admin_helper_out_of_public_api.sql', 'fab18f51bd220054f4f76c2224cc6db54b375e14d88144f3e65b63ff78767da8'],
  ['migrations/034_server_only_customer_order_creation.sql', '50fd1e039736918cf9cda7a75f5306d554eaf1f6cd95eaacdd0483cc7c3d17de'],
  ['migrations/057_customer_account_cart.sql', '57f43163abd0d0df5dda6b5ad78173d1afc1aaf57aa28e202af1b5bfe65c25c7'],
  ['migrations/058_order_delivery_safety.sql', '44d908193465837975242e2942fd20d15392888c7161bea01d88798c188fcaa3'],
  ['supabase/migrations/20261003092259_order_replay_delivery_integrity.sql', 'cb152c9ae296fb3d21f45806cc380d44cd82aedd33db43b0985b647f75b02f2a'],
  ['supabase/migrations/20261003092306_customer_privilege_and_mailbox_security.sql', 'a88e7983a5a6a310dd4c7218e75ae71632ce667e444659047f0831b925cbda99'],
]) {
  try { await db.exec(checkedFile(file, hash).toString()); }
  catch (error) { throw Error('Fixture migration ' + file + ': ' + error.message, { cause: error }); }
}
await db.exec("grant usage on schema public to service_role; grant select, insert, update on public.customers, public.orders to service_role; grant select on public.proto_active_customers to service_role; grant usage on sequence public.order_number_seq to service_role;");
await db.query('insert into auth.users (id,email) values ($1,$2)', [user.id, user.email]);
await db.exec('set role service_role;');
await db.query("update public.customers set is_approved=true,business_name='Synthetic Checkout' where id=$1", [user.id]);
const query=async (sql,params)=> (await db.query(sql,params)).rows;
const write=async (mode,table,data,where=[],values=[])=>{
  const allowed = table==='orders'
    ? new Set('customer_id checkout_request_hash checkout_notification_snapshot items original_items final_items order_match total_ex_vat delivery_method customer_notes order_change_notes client_ref'.split(' '))
    : new Set('customer_id items activity_at revision updated_at'.split(' '));
  const entries=Object.entries(data);
  assert.ok(entries.every(([k])=>allowed.has(k)));
  let i=values.length;
  const col=entries.map(([k])=>k).join(',');
  const vals=entries.map(()=>'$'+(++i));
  const sql=mode==='insert'
    ? 'insert into public.'+table+' ('+col+') values ('+vals.join(',')+') returning *'
    : 'update public.'+table+' set '+entries.map(([k],n)=>k+'='+vals[n]).join(',')+' where '+where.join(' and ')+' returning *';
  const mapped=entries.map(([k,v])=>['items','original_items','final_items','checkout_notification_snapshot'].includes(k)?JSON.stringify(v):v);
  return query(sql,[...values,...mapped]);
};
const escapes = [];
let deniedDeliveryClaims=0;
const productRow = {sku:'SYNTHETIC-BLUE',barcode:'1234567890123',title:'Verified synthetic notebook blue',price:400,stock_qty:1,available_stock:1,units_of_issue:'EACH',min_order_qty:1,to_order:false};
const redRow={...productRow,sku:'SYNTHETIC-RED',title:'Verified synthetic notebook red',price:300};
function json(body,status=200) { return new Response(JSON.stringify(body), { status,headers:{'Content-Type':'application/json'} }); }
function filtered(rows,url) {
  return rows.filter(row=>[...url.searchParams].every(([k,v])=>['select','limit','offset','order'].includes(k) || (
    v.startsWith('eq.') ? String(row[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4,-1).split(',').map(s=>s.replaceAll('"','')).includes(String(row[k])) : false
  )));
}
globalThis.fetch = async (input,init={}) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init.method ?? (input instanceof Request ? input.method : 'GET');
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
  const body = init.body == null ? null : JSON.parse(init.body);
  function rows(data) {
    return json(headers.get('accept')?.includes('vnd.pgrst.object') ? data[0] ?? null : data);
  }
  if (url.origin === portal) {
    if (method==='GET' && url.pathname==='/auth/v1/user') {
      return headers.get('authorization')===bearer ? json(user) : json({message:'Unauthorized'},401);
    }
    if (method==='GET' && url.pathname==='/rest/v1/customers') return rows(await query('select * from public.customers where id=$1',[url.searchParams.get('id').slice(3)]));
    if (method==='GET' && url.pathname==='/rest/v1/proto_active_customers') return rows(await query('select * from public.proto_active_customers where email=$1',[url.searchParams.get('email').slice(3)]));
    try {
      if (url.pathname==='/rest/v1/customer_account_carts') {
        const customer = url.searchParams.get('customer_id')?.slice(3);
        if (method==='GET') return rows(await query('select * from public.customer_account_carts where customer_id=$1',[customer]));
        if (method==='POST' && body.customer_id===user.id) return rows(await write('insert','customer_account_carts',body));
        if (method==='PATCH') return rows(await write('update','customer_account_carts',body,['customer_id=$1','revision=$2'],[customer,url.searchParams.get('revision').slice(3)]));
      }
      if (url.pathname==='/rest/v1/orders') {
        if (method==='GET') return rows(await query('select * from public.orders where customer_id=$1 and client_ref=$2',[url.searchParams.get('customer_id').slice(3),url.searchParams.get('client_ref').slice(3)]));
        if (method==='POST' && body[0]?.customer_id===user.id) return rows(await write('insert','orders',body[0]));
      }
    } catch(e) {
      if(e.code==='23505') return json({code:e.code,message:e.message},409);
      throw e;
    }
    if (method==='POST' && url.pathname==='/rest/v1/rpc/order_delivery_schema_readiness')
      return json((await query('select public.order_delivery_schema_readiness() as ready'))[0].ready);
    if (method==='POST' && url.pathname==='/rest/v1/rpc/order_replay_schema_readiness')
      return json((await query('select public.order_replay_schema_readiness() as ready'))[0].ready);
    if (method==='POST' && url.pathname==='/rest/v1/rpc/claim_storefront_order_delivery') {
      assert.equal((await query('select count(*)::int as n from public.order_delivery_jobs where order_id=$1 and channel=$2 and status=$3',[body.p_order_id,body.p_channel,'pending']))[0].n,1);
      deniedDeliveryClaims++;
      return json({claimed:false, reason:'Notifications disabled in isolated rehearsal'});
    }
  }
  if (url.origin === 'https://basket-positill.example.invalid' && url.pathname === '/stmast' && method === 'POST') {
    assert.deepEqual(body, { sku: productRow.barcode });
    return json({ CODE: productRow.barcode, ONHAND: 1, BOOKED: 0, UNITS: 'EACH' });
  }
  if (url.origin===stock) {
    if (method==='GET' && url.pathname==='/rest/v1/website_stock') return rows(filtered([productRow,redRow],url));
    if (method==='GET' && url.pathname==='/rest/v1/extended_range_items') return rows([]);
    if (method==='POST' && url.pathname==='/rest/v1/rpc/get_website_product_availability') return json([]);
    if (method==='POST' && url.pathname==='/rest/v1/rpc/catalogue_shared_gallery_v1') {
      assert.equal(body.action,'read');
      assert.deepEqual(Object.keys(body.body).sort(),['destination','skus']);
      assert.equal(body.body.destination,'website');
      assert.ok(Array.isArray(body.body.skus)&&body.body.skus.length>0);
      assert.ok(body.body.skus.every(sku=>[productRow.sku,redRow.sku].includes(sku)));
      return json([]);
    }
    if (method==='POST' && ['/rest/v1/rpc/website_showroom_listing_policy_v1','/rest/v1/rpc/website_colour_controls_v1'].includes(url.pathname)) {
      // The synthetic products have no listing overrides or colour controls.
      // Keep the real checkout readers active and reject every write action.
      assert.equal(body.p_action,'read');
      const isColour=url.pathname.endsWith('/website_colour_controls_v1');
      assert.deepEqual(Object.keys(body.p_body).sort(),isColour?['destination','skus']:['skus']);
      if(isColour) assert.equal(body.p_body.destination,'website');
      assert.ok(Array.isArray(body.p_body.skus)&&body.p_body.skus.length>0);
      assert.ok(body.p_body.skus.every(sku=>[productRow.sku,redRow.sku].includes(sku)));
      return json([]);
    }
  }
  escapes.push(method+' '+url.origin+url.pathname);
  throw Error('Blocked unexpected fetch: '+escapes.at(-1));
};

const importer = name=>import(new URL(name, source).href);
const { default: accountCart } = await importer('api/account-cart.js');
const { createSendOrderHandler } = await importer('api/send-order.js');
let notifierInvocations=0;
const noNotifier=()=>{ notifierInvocations++; throw Error('Local safety assertion: notification handler called'); };
const orderHandler = createSendOrderHandler({
  // Keep authentication, PostgREST, authoritative-price/stock resolution, capture and replay real.
  resolveOrderNotifyRecipients: ()=>[],
  prepareItems: async items=>items,
  buildPdfBuffer: async ()=>Buffer.from('synthetic PDF, never delivered'),
  buildOrderPdfBuffer: noNotifier,
  sendTeamEmailWithRetry: noNotifier,
  sendCustomerOrderAck: noNotifier,
  runOrderTeamNotify: noNotifier,
  readOrderNotifyLog: async ()=>null,
  saveOrderNotifyLog: async ()=>{},
});
async function invoke({ path, method, authorization, body }) {
  assert.equal(authorization, bearer);
  const handler = path === '/api/account-cart' && ['GET', 'PUT', 'DELETE'].includes(method)
    ? accountCart : path === '/api/send-order' && method === 'POST' ? orderHandler : null;
  assert.ok(handler, 'Rejected fixture handler or method');
  const req = { method, headers: { host: '127.0.0.1', authorization }, body };
  const res = {
    statusCode: 200, setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

process.on('message', async ({ id, operation, payload }) => {
  try {
    let value;
    if (operation === 'invoke') value = await invoke(payload);
    else if (operation === 'receipt') {
      value = {
        orders: await query('select id,order_number,client_ref,items,checkout_request_hash from public.orders'),
        jobs: await query('select channel,source,status,attempt_count from public.order_delivery_jobs order by channel'),
        deniedDeliveryClaims, notifierInvocations, blockedOutbound: [...escapes],
      };
    } else if (operation === 'close') {
      await db.close();
      process.send({ id, value: true }, () => process.disconnect());
      return;
    } else throw Error('Unknown fixture IPC operation');
    process.send({ id, value });
  } catch (error) {
    process.send({ id, error: error.message });
  }
});
process.send({ ready: true });
