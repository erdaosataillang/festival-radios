'use strict';
const {initializeApp}=require('firebase-admin/app');
initializeApp();
const {onRequest}=require('firebase-functions/v2/https');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,Timestamp,FieldValue}=require('firebase-admin/firestore');
const {randomBytes}=require('node:crypto');
const {safeEqual,sha256Base64Url,validPkceChallenge,validPkceVerifier}=require('./pkce');
const {fail,validId,profile,validate,publicRadio,validateImport}=require('./radio-validation');
const REDIRECT='https://app.urakatabu.com/festival-radios/';
const ACCOUNT_ORIGIN='https://lmc-mobile.sorairosystem.com';
const redirects=new Set([REDIRECT,'https://erdaosataillang.github.io/festival-radios/','https://lmc-festival-radios.brisk-puppy-2157.chatgpt.site/']);
const allowed=new Set([ACCOUNT_ORIGIN,...[...redirects].map(u=>new URL(u).origin),'http://localhost:5173','http://127.0.0.1:5173']);
async function identity(req){let claims;try{claims=await getAuth().verifyIdToken((req.get('authorization')||'').replace(/^Bearer\s+/i,''),true);}catch{fail(401,'アカウントでログインしてください。');}if(claims.line!==true||claims.registered!==true)fail(403,'登録アカウントが必要です。');const s=await getFirestore().doc(`users/${claims.uid}`).get();const p=s.exists?profile(claims.uid,s.data()):null;if(!p)fail(403,'このアカウントは利用できません。');return p;}
exports.festivalRadioApi=onRequest({region:'asia-northeast1',memory:'256MiB',timeoutSeconds:30,maxInstances:10},async(req,res)=>{
 const origin=req.get('origin');res.set('Cache-Control','no-store');if(allowed.has(origin)){res.set('Access-Control-Allow-Origin',origin);res.set('Vary','Origin');}res.set('Access-Control-Allow-Headers','Content-Type, Authorization');res.set('Access-Control-Allow-Methods','GET, POST, PATCH, OPTIONS');
 if(req.method==='OPTIONS'){res.status(allowed.has(origin)?204:403).send('');return;}if(origin&&!allowed.has(origin)){res.status(403).json({error:'許可されていない接続元です。'});return;}
 const db=getFirestore(),body=req.body||{};
 try{
  if(req.method==='POST'&&req.path==='/auth/code'){
   if(origin!==ACCOUNT_ORIGIN||body.clientId!=='festival-radio'||!redirects.has(body.redirectUri)||body.codeChallengeMethod!=='S256'||!validPkceChallenge(body.codeChallenge))fail(400,'認証要求が正しくありません。');
   const p=await identity(req),code=randomBytes(32).toString('base64url');await db.doc(`radioAuthorizationCodes/${sha256Base64Url(code)}`).create({uid:p.id,redirectUri:body.redirectUri,codeChallenge:body.codeChallenge,expiresAt:Timestamp.fromMillis(Date.now()+60000)});res.json({code});return;
  }
  if(req.method==='POST'&&req.path==='/auth/exchange'){
   if(typeof body.code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(body.code)||!validPkceVerifier(body.codeVerifier)||!redirects.has(body.redirectUri))fail(400,'認証情報が正しくありません。');
   const ref=db.doc(`radioAuthorizationCodes/${sha256Base64Url(body.code)}`);const uid=await db.runTransaction(async t=>{const s=await t.get(ref);if(!s.exists||s.get('redirectUri')!==body.redirectUri||!s.get('expiresAt')||s.get('expiresAt').toMillis()<=Date.now()||!safeEqual(sha256Base64Url(body.codeVerifier),s.get('codeChallenge')))fail(401,'ログインの有効期限が切れました。再度ログインしてください。');t.delete(ref);return s.get('uid');});const s=await db.doc(`users/${uid}`).get();if(!s.exists||!profile(uid,s.data()))fail(403,'利用可能なアカウントがありません。');res.json({customToken:await getAuth().createCustomToken(uid,{line:true,registered:true})});return;
  }
  if(req.method==='GET'&&req.path==='/channel-plan'){const s=await db.doc('festivalRadioSettings/channelPlan').get();res.json({channels:s.exists?s.get('channels')||[]:[]});return;}
  // 公開読み取りはユーザー情報コレクションと分離する。
  if(req.method==='GET'&&req.path==='/radios'){const s=await db.collection('festivalRadios').orderBy('__name__').limit(1000).get();res.json({radios:s.docs.map(publicRadio)});return;}
  const match=req.path.match(/^\/radios\/([A-Z0-9][A-Z0-9_-]{0,29})$/);
  if(match&&req.method==='GET'){const s=await db.doc(`festivalRadios/${match[1]}`).get();if(!s.exists)fail(404,'機器が見つかりません。');res.json({radio:publicRadio(s)});return;}
  const p=await identity(req);
  if(req.method==='GET'&&req.path==='/me'){res.json({profile:p});return;}
  if(req.path==='/radios/import'&&req.method==='POST'){
   const rows=validateImport(body),refs=rows.map(r=>db.doc(`festivalRadios/${r.id}`));let created=0,updated=0;
   await db.runTransaction(async t=>{const snapshots=await t.getAll(...refs);created=0;updated=0;
    snapshots.forEach((s,i)=>{const r=rows[i];if(body.mode==='create'&&s.exists)fail(409,`${r.id}は登録済みです。再読み込みして確認してください。`);if(s.exists?(r.version!==s.get('version')):(r.version!==null))fail(409,`${r.id}が他の人に更新されています。プレビューをやり直してください。`);});
    snapshots.forEach((s,i)=>{const r=rows[i],version=s.exists?s.get('version')+1:1,updatedAt=FieldValue.serverTimestamp();if(s.exists)updated++;else created++;r.data.model=body.rows[i].model??(s.exists?s.get('model'):'')??'';t.set(refs[i],{...r.data,version,updatedAt});t.create(refs[i].collection('history').doc(),{...r.data,version,actorId:p.id,actorName:p.name,source:'csv',updatedAt});});
   });res.json({ok:true,created,updated});return;
  }
  if(match&&['POST','PATCH'].includes(req.method)){
   if(!validId(match[1])||body.id!==match[1])fail(400,'管理番号を確認してください。');const data=validate(body),ref=db.doc(`festivalRadios/${match[1]}`),event=ref.collection('history').doc();
   await db.runTransaction(async t=>{const s=await t.get(ref);if(req.method==='POST'&&s.exists)fail(409,'この管理番号は登録済みです。');if(req.method==='PATCH'&&!s.exists)fail(404,'機器が見つかりません。');if(req.method==='PATCH'&&(!Number.isInteger(body.version)||s.get('version')!==body.version))fail(409,'他の人が更新しています。画面を再読み込みしてから編集してください。');const version=s.exists?s.get('version')+1:1;const updatedAt=FieldValue.serverTimestamp();data.model=body.model??(s.exists?s.get('model'):'')??'';t.set(ref,{...data,version,updatedAt});t.create(event,{...data,version,actorId:p.id,actorName:p.name,updatedAt});});res.status(req.method==='POST'?201:200).json({ok:true});return;
  }
  fail(404,'操作が見つかりません。');
 }catch(e){if(e.status)res.status(e.status).json({error:e.message});else{console.error('Radio API error',{code:e.code});res.status(503).json({error:'保存または読み込みに失敗しました。もう一度お試しください。'});}}
});

exports.lightingShowApi = onRequest({
 region: 'asia-northeast1', memory: '256MiB', timeoutSeconds: 30, maxInstances: 5,
}, async (req, res) => {
 const origin = 'https://app.urakatabu.com';
 res.set('Cache-Control', 'no-store');
 res.set('Vary', 'Origin');
 if (req.get('origin') && req.get('origin') !== origin) {
  res.status(403).json({error: '許可されていない接続元です。'});
  return;
 }
 res.set('Access-Control-Allow-Origin', origin);
 res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
 res.set('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
 if (req.method === 'OPTIONS') {
  res.status(204).send('');
  return;
 }
 try {
  const owner = await identity(req);
  const shows = getFirestore().collection('lightingShowOwners').doc(owner.id).collection('shows');
  if (req.method === 'GET' && req.path === '/shows') {
   const snapshot = await shows.orderBy('updatedAt', 'desc').limit(100).select('name', 'mode').get();
   res.json({shows: snapshot.docs.map(doc => ({id: doc.id, name: doc.get('name'), mode: doc.get('mode')}))});
   return;
  }
  const id = req.path.match(/^\/shows\/([a-zA-Z0-9_-]{8,64})$/)?.[1];
  if (!id) fail(404, 'ショーファイルが見つかりません。');
  const ref = shows.doc(id);
  if (req.method === 'GET') {
   const snapshot = await ref.get();
   if (!snapshot.exists) fail(404, 'ショーファイルが見つかりません。');
   const {data, revision} = snapshot.data();
   res.json({show: JSON.parse(data), revision});
   return;
  }
  if (req.method !== 'PUT') fail(405, '許可されていない操作です。');
  const {show, revision} = req.body || {};
  if (!show || typeof show.name !== 'string' || !show.name.trim() || show.name.length > 100 ||
      !['gopage', 'console'].includes(show.mode) || !Array.isArray(show.legends) ||
      show.legends.length !== 40 || !Array.isArray(show.patch) ||
      (revision !== null && (!Number.isInteger(revision) || revision < 1))) {
   fail(400, 'ショーファイルの形式を確認してください。');
  }
  const paneIds = new Set(['fixtureWindow', 'goWorkspace', 'studioWorkspace', 'patchWindow', 'monitorWindow', 'colorWindow']);
  function cleanLayout(layout) {
   if (!Array.isArray(layout) || layout.length > paneIds.size ||
       layout.some(pane => !pane || !paneIds.has(pane.id) || typeof pane.wide !== 'boolean' ||
         (pane.cols !== undefined && (!Number.isInteger(pane.cols) || pane.cols < 3 || pane.cols > 12)) ||
         (pane.rows !== undefined && (!Number.isInteger(pane.rows) || pane.rows < 2 || pane.rows > 16)) ||
         ((pane.x !== undefined || pane.y !== undefined) &&
           (!Number.isInteger(pane.x) || pane.x < 0 || !Number.isInteger(pane.y) || pane.y < 0 ||
             !Number.isInteger(pane.cols) || !Number.isInteger(pane.rows) || pane.x + pane.cols > 12 || pane.y + pane.rows > 16)) ||
         (pane.buttonSize !== undefined && !['small', 'medium', 'large'].includes(pane.buttonSize))) ||
       new Set(layout.map(pane => pane.id)).size !== layout.length) {
    fail(400, 'ワークスペースの配置を確認してください。');
   }
   return layout.map(({id, wide, cols, rows, x, y, buttonSize}) => ({id, wide, cols, rows, x, y, buttonSize}));
  }
  function cleanAssignments(assignments) {
   if (assignments === undefined) return undefined;
   if (!Array.isArray(assignments) || assignments.length !== 9 ||
       assignments.some(item => item !== null && (!item || !Number.isInteger(item.page) || item.page < 1 ||
         item.page > 40 || !Number.isInteger(item.playback) || item.playback < 1 || item.playback > 15))) {
    fail(400, 'フェーダーのPlayback割り当てを確認してください。');
   }
   return assignments.map(item => item === null ? null : ({page: item.page, playback: item.playback}));
  }
  function cleanFaderLegends(legends) {
   if (legends === undefined) return undefined;
   if (!Array.isArray(legends) || legends.length !== 9 ||
       legends.some(legend => typeof legend === 'string' ? legend.length > 24 :
         !legend || typeof legend.text !== 'string' || legend.text.length > 24 ||
         typeof legend.img !== 'string' || (legend.img && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(legend.img)))) {
    fail(400, 'フェーダー名を確認してください。');
   }
   return legends.map(legend => typeof legend === 'string' ? legend : ({text: legend.text, img: legend.img}));
  }
  let faderPages;
  if (show.faderPages !== undefined) {
   const pages = show.faderPages;
   if (!pages || typeof pages !== 'object' || Array.isArray(pages)) fail(400, 'フェーダーページを確認してください。');
   faderPages = {};
   for (const [page, entry] of Object.entries(pages)) {
    if (!/^(?:[1-9]|[1-3][0-9]|40)$/.test(page) || !entry || !Array.isArray(entry.assignments) || !Array.isArray(entry.legends)) {
     fail(400, 'フェーダーページを確認してください。');
    }
    faderPages[page] = {assignments: cleanAssignments(entry.assignments), legends: cleanFaderLegends(entry.legends)};
   }
  }
  const workspacePage = show.workspacePage;
  if (workspacePage != null && (!Number.isInteger(workspacePage) || workspacePage < 1 || workspacePage > 40)) {
   fail(400, '保存するワークスペースのページを確認してください。');
  }
  const workspaceLegend = show.workspaceLegend;
  if (workspaceLegend !== undefined && (typeof workspaceLegend !== 'string' ||
      (workspaceLegend && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(workspaceLegend)))) {
   fail(400, 'ワークスペースの画像ラベルを確認してください。');
  }
  const data = JSON.stringify({name: show.name.trim(), mode: show.mode, legends: show.legends, patch: show.patch,
    layout: show.layout === undefined ? undefined : cleanLayout(show.layout),
    savedLayout: show.savedLayout == null ? show.savedLayout : cleanLayout(show.savedLayout),
    playbackAssignments: cleanAssignments(show.playbackAssignments),
    faderLegends: cleanFaderLegends(show.faderLegends), faderPages, workspacePage, workspaceLegend});
  if (Buffer.byteLength(data) > 900000) fail(413, 'ショーの容量が上限を超えています。画像ラベルを減らしてください。');
  const nextRevision = await getFirestore().runTransaction(async transaction => {
   const snapshot = await transaction.get(ref);
   const current = snapshot.exists ? snapshot.get('revision') : null;
   if (current !== revision) fail(409, '別の端末で更新されています。クラウドから最新版を開いてください。');
   const next = (current ?? 0) + 1;
   transaction.set(ref, {name: show.name.trim(), mode: show.mode, data, revision: next, updatedAt: FieldValue.serverTimestamp()});
   return next;
  });
  res.json({revision: nextRevision});
 } catch (error) {
  if (error.status) res.status(error.status).json({error: error.message});
  else {
   console.error('Lighting show request failed', {code: error.code});
   res.status(503).json({error: 'ショーファイルの保存または読み込みに失敗しました。'});
  }
 }
});
