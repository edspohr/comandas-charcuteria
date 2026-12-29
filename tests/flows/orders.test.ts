import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { initializeApp as initializeAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { deleteApp, type FirebaseApp } from 'firebase/app';

import type { Client } from '../../app/src/domain/types';
const project='demo-comandas-qa';
const enabled=process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080';
const client:Client={id:'qa-client',name:'Cliente de otra cartera SPA',rut:'78.205.279-9',deliveryMode:'despacho',invoicingComplete:true};
const line={productId:'qa-product',productName:'Producto QA',formatId:'kg',formatLabel:'Kg',unit:'kg' as const,qty:3,format:{formatId:'kg',label:'Kg',unit:'kg' as const,pricePerKgCLP:1000}};
const input=(qty=3,stockSource:'fabrica'|'tienda'='fabrica')=>({client,stockSource,lines:[{...line,qty}],requestedDate:'2026-11-13',deliveryMode:'despacho' as const,deliveryWindow:{note:'En la mañana'},source:'app' as const});
let adm:ReturnType<typeof initializeAdmin>, db:ReturnType<typeof adminFirestore>;
const apps:FirebaseApp[]=[];
// Sello que verifyPin escribe en el servidor tras validar el PIN (DT-01).
const pin=(uid:string,action:string,ref='')=>db.doc(`pinProofs/${uid}`).set({action,ref,at:Timestamp.now(),expiresAt:Timestamp.fromMillis(Date.now()+180_000)});
async function session(uid:string){
 const mod=await import(`../../private/qa-runtime/bundles/${uid}.mjs`);
 await mod.qaAuth.signInWithEmailAndPassword(mod.auth,`${uid}@qa.invalid`,'qa-password-4827');
 if(!apps.includes(mod.db.app))apps.push(mod.db.app);
 return{orders:mod,store:mod.db,sdk:mod.qaSdk};
}

describe.skipIf(!enabled)('flujos reales del SDK contra emuladores, sin Bsale real',()=>{
 beforeAll(async()=>{
  if(!project.startsWith('demo-'))throw Error('Destino inseguro');
  process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
  adm=initializeAdmin({projectId:project});db=adminFirestore(adm);
  for(const [uid,role] of [['seller-a','vendedor'],['seller-b','vendedor'],['packer','despacho'],['admin','admin'],['driver','reparto']]){
   try{await adminAuth(adm).createUser({uid,email:`${uid}@qa.invalid`,password:'qa-password-4827'});}catch(e:any){if(e.code!=='auth/uid-already-exists'&&e.code!=='auth/email-already-exists')throw e;}
   await adminAuth(adm).setCustomUserClaims(uid,{role});
  }
 });
 beforeEach(async()=>{
  const old=await db.collection('orders').where('createdBy','in',['seller-a','seller-b']).get();
  const batch=db.batch();old.docs.forEach(d=>batch.delete(d.ref));await batch.commit();
  await db.doc('clients/qa-client').set({...client,ownerUid:'seller-b'});
  await db.doc('products/qa-product').set({id:'qa-product',name:'Producto QA',active:true,discontinued:false,category:'qa',formats:[line.format]});
  await db.doc('stock/qa-product__kg').set({productId:'qa-product',formatId:'kg',onHand:10,reserved:0,storeOnHand:8,storeReserved:0});
  await Promise.all(['seller-a','seller-b'].map(u=>pin(u,'crear_pedido')));
 });
 afterAll(async()=>{await Promise.all(apps.map(deleteApp));await deleteAdmin(adm);});
 it('un vendedor busca y toma pedidos de la cartera de otro; reserva sin rebajar Bsale',async()=>{
  const s=await session('seller-a');const clients=await s.sdk.getDocs(s.sdk.collection(s.store,'clients'));expect(clients.docs.some(d=>d.id==='qa-client')).toBe(true);
  const r=await s.orders.createOrder('seller-a',input());
  expect((await db.doc(`orders/${r.orderId}`).get()).data()).toMatchObject({clientId:client.id,status:'confirmado',stockSource:'fabrica',totalCLP:3000});
  expect((await db.doc('stock/qa-product__kg').get()).data()).toMatchObject({onHand:10,reserved:3,storeOnHand:8,storeReserved:0});
 });
 it('un pedido pegado o repetido sin precio recupera el formato del catálogo y queda valorizado',async()=>{
  const a=await session('seller-a');const {format,...withoutPrice}=line;
  const r=await a.orders.createOrder('seller-a',{...input(),source:'pasted',lines:[withoutPrice]});
  expect((await db.doc(`orders/${r.orderId}`).get()).data()).toMatchObject({totalCLP:3000,lines:[{productId:'qa-product',unitPriceSnapshotCLP:1000,subtotalCLP:3000}]});
 });
 it('un pedido a granel derivado (sin variante ni stock) queda por producir y valorizado; repetido sin formato lo recupera',async()=>{
  const a=await session('seller-a');
  await db.doc('products/qa-sachet').set({id:'qa-sachet',name:'Sachet QA',active:true,discontinued:false,category:'qa',formats:[{formatId:'sachet-200g',label:'Sachet 200 g',unit:'unidad',grams:200,priceCLP:4000}]});
  const bulk={productId:'qa-sachet',productName:'Sachet QA',formatId:'granel-kg',formatLabel:'Granel (kg)',unit:'kg' as const,qty:1.5};
  const r=await a.orders.createOrder('seller-a',{...input(),lines:[{...bulk,format:{formatId:'granel-kg',label:'Granel (kg)',unit:'kg' as const,pricePerKgCLP:20000,derived:true}}]});
  expect((await db.doc(`orders/${r.orderId}`).get()).data()).toMatchObject({status:'confirmado_parcial',totalCLP:30000,lines:[{formatId:'granel-kg',reservedQty:0,pendingProductionQty:1.5}]});
  const r2=await a.orders.createOrder('seller-a',{...input(),source:'pasted',lines:[bulk]});
  expect((await db.doc(`orders/${r2.orderId}`).get()).data()).toMatchObject({totalCLP:30000,lines:[{formatId:'granel-kg',unitPriceSnapshotCLP:20000}]});
 });
 it('trozos de peso exacto: dos gramajes reservan kilos de la pieza, se editan, se arman con peso real y liberan todo al eliminar',async()=>{
  const a=await session('seller-a');
  await db.doc('products/qa-pieza').set({id:'qa-pieza',name:'Guanciale QA',active:true,discontinued:false,category:'qa',formats:[{formatId:'pieza',label:'Pieza entera',unit:'unidad',pricePerKgCLP:22000,retailPricePerKgCLP:30000,avgWeightKg:1.5}]});
  await db.doc('stock/qa-pieza__pieza').set({productId:'qa-pieza',formatId:'pieza',onHand:1,reserved:0});
  const trozo=(g:number,n:number)=>({productId:'qa-pieza',productName:'Guanciale QA',formatId:'pieza',formatLabel:`Trozo ${g} g`,unit:'kg' as const,qty:g*n/1000,trozoGrams:g});
  // Sin formato, como un pedido repetido: el precio sale del catálogo.
  const r=await a.orders.createOrder('seller-a',{...input(),lines:[trozo(231,3),trozo(359,1)]});
  const get=async()=>(await db.doc(`orders/${r.orderId}`).get()).data()!;
  const reserved=async()=>(await db.doc('stock/qa-pieza__pieza').get()).get('reserved');
  expect(await get()).toMatchObject({status:'confirmado_parcial',totalCLP:15246+7898,lines:[{trozoGrams:231,qty:0.693,reservedQty:0.693,unitPriceSnapshotCLP:22000,subtotalCLP:15246},{trozoGrams:359,qty:0.359,pendingProductionQty:0.052}]});
  expect(await reserved()).toBeCloseTo(1,6);
  await pin('seller-a','modificar_pedido',r.orderId);
  await a.orders.editOrderLines(r.orderId,[trozo(231,2),trozo(359,1)],'seller-a');
  const edited=await get();
  expect(edited.lines).toMatchObject([{trozoGrams:231,qty:0.462,subtotalCLP:10164},{trozoGrams:359,qty:0.359}]);
  expect(edited.changes.at(-1).items).toMatchObject([{trozoGrams:231,before:0.693,after:0.462}]);
  const p=await session('packer');await p.orders.assignPacker(r.orderId,'packer');
  await p.orders.markArmado(r.orderId,[{productId:'qa-pieza',formatId:'pieza',trozoGrams:231,packedQty:0.47},{productId:'qa-pieza',formatId:'pieza',trozoGrams:359,packedQty:0.355}],'packer');
  expect((await get()).lines).toMatchObject([{trozoGrams:231,packedQty:0.47,subtotalCLP:10340},{trozoGrams:359,packedQty:0.355,subtotalCLP:7810}]);
  await pin('seller-a','eliminar_pedido',r.orderId);
  await a.orders.deleteOrder(r.orderId,'seller-a','prueba QA');
  expect(await reserved()).toBeCloseTo(0,6);
 });
 it('piezas con stock en kilos: 89,54 kg cubren 39 de 67; editar, trozo y eliminar cuadran en kilos',async()=>{
  const a=await session('seller-a');
  const format={formatId:'pieza',label:'Pieza entera',unit:'unidad' as const,pricePerKgCLP:19660,avgWeightKg:2.25};
  await db.doc('products/qa-angus').set({id:'qa-angus',name:'Angus QA',active:true,discontinued:false,category:'qa',formats:[format]});
  await db.doc('stock/qa-angus__pieza').set({productId:'qa-angus',formatId:'pieza',onHand:89.54,reserved:0,kgPerUnit:2.25});
  const pz=(qty:number)=>({productId:'qa-angus',productName:'Angus QA',formatId:'pieza',formatLabel:'Pieza entera',unit:'unidad' as const,qty,format});
  const reserved=async()=>(await db.doc('stock/qa-angus__pieza').get()).get('reserved');
  const r=await a.orders.createOrder('seller-a',{...input(),lines:[pz(67)]});
  const get=async()=>(await db.doc(`orders/${r.orderId}`).get()).data()!;
  expect(r.parcialLines).toMatchObject([{missing:28}]);
  expect(await get()).toMatchObject({status:'confirmado_parcial',totalCLP:2963745,lines:[{qty:67,reservedQty:39,reservedKg:87.75,pendingProductionQty:28}]});
  expect(await reserved()).toBe(87.75);
  // Queda 1,79 kg: ni una pieza más, pero sí un trozo de 500 g.
  await pin('seller-a','crear_pedido');
  const r2=await a.orders.createOrder('seller-a',{...input(),lines:[pz(1),{...pz(0.5),unit:'kg' as const,trozoGrams:500,formatLabel:'Trozo 500 g',format:{...format,unit:'kg' as const}}]});
  expect((await db.doc(`orders/${r2.orderId}`).get()).data()).toMatchObject({lines:[{reservedQty:0,pendingProductionQty:1},{reservedQty:0.5,pendingProductionQty:0}]});
  expect(await reserved()).toBe(88.25);
  await pin('seller-a','modificar_pedido',r.orderId);
  await a.orders.editOrderLines(r.orderId,[pz(10)],'seller-a');
  expect((await get()).lines).toMatchObject([{qty:10,reservedQty:10,reservedKg:22.5,pendingProductionQty:0}]);
  expect(await reserved()).toBe(23);
  await pin('seller-a','eliminar_pedido',r.orderId);
  await a.orders.deleteOrder(r.orderId,'seller-a','prueba QA');
  expect(await reserved()).toBe(0.5);
 });
 it('un trozo a precio detalle sin formato guardado usa la lista detalle',async()=>{
  const a=await session('seller-a');
  await db.doc('products/qa-pieza').set({id:'qa-pieza',name:'Guanciale QA',active:true,discontinued:false,category:'qa',formats:[{formatId:'pieza',label:'Pieza entera',unit:'unidad',pricePerKgCLP:22000,retailPricePerKgCLP:30000,avgWeightKg:1.5}]});
  const r=await a.orders.createOrder('seller-a',{...input(),priceList:'detalle' as const,lines:[{productId:'qa-pieza',productName:'Guanciale QA',formatId:'pieza',formatLabel:'Trozo 231 g',unit:'kg' as const,qty:0.231,trozoGrams:231}]});
  expect((await db.doc(`orders/${r.orderId}`).get()).data()).toMatchObject({totalCLP:6930,priceList:'detalle',lines:[{formatLabel:'Trozo 231 g',unitPriceSnapshotCLP:30000}]});
 });
 it('una creación con identidad falsa no se reintenta ni escribe datos',async()=>{
  const a=await session('seller-a');const before=(await db.doc('counters/orders-2026').get()).get('last');
  await expect(a.orders.createOrder('seller-b',input())).rejects.toThrow();
  expect((await db.doc('counters/orders-2026').get()).get('last')).toBe(before);
 });
 it('reintentar el mismo envío no duplica, ni en paralelo; si el borrador cambió, lo dice',async()=>{
  const a=await session('seller-a');const req={...input(),requestId:'req-1'};
  const [r1,r2]=await Promise.all([a.orders.createOrder('seller-a',req),a.orders.createOrder('seller-a',req)]);
  expect(r2.orderId).toBe(r1.orderId);
  expect((await a.orders.createOrder('seller-a',req)).orderId).toBe(r1.orderId);
  await expect(a.orders.createOrder('seller-a',{...input(4),requestId:'req-1'})).rejects.toThrow(r1.orderId);
  expect((await db.collection('orders').where('createdBy','==','seller-a').get()).size).toBe(1);
  expect((await db.doc('stock/qa-product__kg').get()).get('reserved')).toBe(3);
 });
 it('dos vendedores simultáneos no sobre-reservan tienda y la segunda sesión recibe la actualización',async()=>{
  const a=await session('seller-a'),b=await session('seller-b');
  const seen:number[]=[];const stop=b.sdk.onSnapshot(b.sdk.doc(b.store,'stock/qa-product__kg'),s=>seen.push(s.get('storeReserved')));
  try{
   const results=await Promise.all([a.orders.createOrder('seller-a',input(6,'tienda')),b.orders.createOrder('seller-b',input(6,'tienda'))]);
   expect(new Set(results.map(r=>r.orderId)).size).toBe(2);
   const s=(await db.doc('stock/qa-product__kg').get()).data()!;expect(s).toMatchObject({onHand:10,reserved:0,storeOnHand:8,storeReserved:8});
   const os=await db.collection('orders').where('createdBy','in',['seller-a','seller-b']).get();expect(os.docs.reduce((n,d)=>n+d.get('lines')[0].pendingProductionQty,0)).toBe(4);
   await vi.waitFor(()=>expect(seen).toContain(8));
  }finally{stop();}
 });
 it('editar y anular liberan sólo la reserva de la sucursal correcta',async()=>{
  const a=await session('seller-a');const r=await a.orders.createOrder('seller-a',input(3,'tienda'));
  await pin('seller-a','modificar_pedido',r.orderId);
  await a.orders.editOrderLines(r.orderId,[{...line,qty:1}],'seller-a');
  expect((await db.doc('stock/qa-product__kg').get()).data()).toMatchObject({reserved:0,storeReserved:1});
  await pin('seller-a','anular',r.orderId);
  await a.orders.anularOrder(r.orderId,'seller-a','prueba QA');
  expect((await db.doc('stock/qa-product__kg').get()).data()).toMatchObject({onHand:10,reserved:0,storeOnHand:8,storeReserved:0});
 });
 it('cambiar solo fecha, horario o comentario avisa a armado sin volver a empacar ni mover stock',async()=>{
  const a=await session('seller-a');const r=await a.orders.createOrder('seller-a',input());
  const p=await session('packer');await p.orders.assignPacker(r.orderId,'packer');
  await p.orders.markArmado(r.orderId,[{productId:'qa-product',formatId:'kg',packedQty:3}],'packer',{strictStock:true});
  await pin('seller-a','modificar_pedido',r.orderId);
  await a.orders.editOrderLines(r.orderId,[{...line,qty:3}],'seller-a','avisó el cliente',{requestedDate:'2026-11-14',window:{from:'10:00',to:'12:00'}});
  const o=(await db.doc(`orders/${r.orderId}`).get()).data()!;
  expect(o).toMatchObject({status:'armado',requestedDate:'2026-11-14',deliveryWindow:{from:'10:00',to:'12:00'},changeNotice:{for:'armado'}});
  expect(o.changes.at(-1)).toMatchObject({items:[],note:'avisó el cliente'});expect(o.changes.at(-1).details).toHaveLength(2);
  expect((await db.doc('stock/qa-product__kg').get()).get('reserved')).toBe(3);
  await pin('seller-a','modificar_pedido',r.orderId);
  await a.orders.editOrderLines(r.orderId,[{...line,qty:3,notes:'en trozos de 200 g'}],'seller-a');
  expect((await db.doc(`orders/${r.orderId}`).get()).data()).toMatchObject({status:'en_armado',lines:[{notes:'en trozos de 200 g',reservedQty:3}]});
 });
 it('el otro vendedor no puede modificar ni anular el pedido',async()=>{
  const a=await session('seller-a'),b=await session('seller-b');const r=await a.orders.createOrder('seller-a',input());
  await pin('seller-b','anular',r.orderId);
  await expect(b.orders.anularOrder(r.orderId,'seller-b','no autorizado')).rejects.toThrow();
  expect((await db.doc(`orders/${r.orderId}`).get()).get('status')).toBe('confirmado');
 });
 it('vendedor → armado → documento → despacho → entrega conserva la reserva hasta facturar',async()=>{
  const a=await session('seller-a');const r=await a.orders.createOrder('seller-a',input());
  const p=await session('packer');await p.orders.assignPacker(r.orderId,'packer');
  await p.orders.markArmado(r.orderId,[{productId:'qa-product',formatId:'kg',packedQty:3}],'packer',{strictStock:true});
  expect((await db.doc('stock/qa-product__kg').get()).get('reserved')).toBe(3);
  const admin=await session('admin');
  await db.doc('bsaleDocuments/test-invoice').set({id:'test-invoice',number:'FA-991001',officeId:1,clientRut:client.rut,clientName:client.name,type:'factura',totalCLP:3000,details:[],emittedAt:Date.now(),emissionDate:'2026-11-12'});
  await db.doc('stock/qa-product__kg').update({onHand:7});
  await admin.orders.vincularDocumento(r.orderId,{id:'test-invoice',number:'FA-991001'},'admin');
  expect((await db.doc('stock/qa-product__kg').get()).data()).toMatchObject({onHand:7,reserved:0});
  await p.orders.despacharOrder(r.orderId,'packer','driver');
  const driver=await session('driver');await driver.orders.entregarOrder(r.orderId,'driver','Recibido QA');
  expect((await db.doc(`orders/${r.orderId}`).get()).get('status')).toBe('entregado');
 });
 it('el alta con un RUT existente se detiene y no crea otro cliente',async()=>{
  const before=(await db.collection('clients').get()).size;const {orders:{createClientQuick}}=await session('seller-a');
  await expect(createClientQuick({fantasyName:'Otro local',rut:'78205279-9',deliveryMode:'despacho'},'seller-a')).rejects.toThrow('ya existe');
  expect((await db.collection('clients').get()).size).toBe(before);
 });
});
