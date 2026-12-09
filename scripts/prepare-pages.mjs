import {readFile,rm,mkdir,cp,writeFile,lstat,access,mkdtemp} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=join(root,'public');
const runFile=promisify(execFile);

async function exists(path){try{await access(path);return true;}catch{return false;}}
async function locateLmcSource(){
  const configured=process.env.LMC_APP_SOURCE?resolve(process.env.LMC_APP_SOURCE):'';
  if(configured){if(!await exists(join(configured,'admin','index.html')))throw new Error('Invalid LMC_APP_SOURCE');return configured;}
  const checkout=await mkdtemp(join(tmpdir(),'lmc-app-'));
  await runFile('git',['clone','--depth','1','https://github.com/erdaosataillang/lmc-app.git',checkout]);
  return checkout;
}

async function copyLmcApp(){
  const source=await locateLmcSource();
  const appOutput=join(output,'lmc','app');
  await mkdir(appOutput,{recursive:true});
  for(const file of ['index.html','booking.html','manage.html','timetable.html','mypage.html','cue.html','userregist.html','newlmc.html','newmanage.html']){
    await cp(join(source,file),join(appOutput,file));
  }
  await cp(join(source,'admin'),join(appOutput,'admin'),{recursive:true});
  await cp(join(source,'js'),join(appOutput,'js'),{recursive:true});
  await cp(join(source,'css'),join(appOutput,'css'),{recursive:true});
  await cp(join(source,'assets'),join(appOutput,'assets'),{recursive:true});
  await cp(join(source,'css'),join(output,'css'),{recursive:true});
  await cp(join(source,'js'),join(output,'js'),{recursive:true});
  await cp(join(source,'assets','lmc-wave-loader.svg'),join(output,'assets','lmc-wave-loader.svg'));
  await cp(join(source,'image-cache-sw.js'),join(appOutput,'image-cache-sw.js'));
  // 旧版はドメイン全体をscopeにしていたため、既存端末の登録とキャッシュを安全に解除する。
  await writeFile(join(output,'image-cache-sw.js'),`self.addEventListener('install',event=>{self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{
  const names=await caches.keys();
  await Promise.all(names.filter(name=>name.startsWith('lmc-images-')).map(name=>caches.delete(name)));
  await self.registration.unregister();
  const clients=await self.clients.matchAll({type:'window'});
  for(const client of clients)client.navigate(client.url);
})());});
`);
}
const apps=JSON.parse(await readFile(join(root,'apps.json'),'utf8'));
async function buildSchedule(){
  const checkout=await mkdtemp(join(tmpdir(),'urakata-schedule-'));
  const source=process.env.SCHEDULE_APP_SOURCE?resolve(process.env.SCHEDULE_APP_SOURCE):checkout;
  if(!process.env.SCHEDULE_APP_SOURCE)await runFile('git',['clone','--depth','1','https://github.com/erdaosataillang/lmc-schedule.git',source]);
  await runFile('npm',['ci'],{cwd:source});
  await runFile('npm',['run','build'],{cwd:source,env:{...process.env,VITE_BASE_PATH:'/schedule/'}});
  await rm(join(root,'schedule'),{recursive:true,force:true});
  await cp(join(source,'dist'),join(root,'schedule'),{recursive:true});
}
await buildSchedule();
const seen=new Set();
for(const app of apps){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(app.id)||seen.has(app.id))throw new Error('Invalid or duplicate app id');
  seen.add(app.id);
  if(app.launchUrl!==undefined && (typeof app.launchUrl!=='string'||new URL(app.launchUrl).protocol!=='https:'))throw new Error('Invalid app launch URL');
  if(app.url){if(new URL(app.url).protocol!=='https:')throw new Error('Invalid app URL');continue;}
  if(app.path!==undefined && (typeof app.path!=='string'||app.path.toLowerCase()!==app.id))throw new Error('Invalid app path');
  if((await lstat(join(root,app.path??app.id))).isSymbolicLink())throw new Error('App directories cannot be symlinks');
  await readFile(join(root,app.path??app.id,'index.html'));
}
await rm(output,{recursive:true,force:true});await mkdir(output,{recursive:true});
for(const name of ['index.html','apps.json','CNAME','assets'])await cp(join(root,name),join(output,name),{recursive:true});
for(const app of apps.filter(app=>!app.url))await cp(join(root,app.path??app.id),join(output,app.path??app.id),{recursive:true});
await cp(join(root,'receipt-backend/functions/stage-catalog.json'),join(output,'stage-plan/catalog.json'));
await copyLmcApp();
await writeFile(join(output,'.nojekyll'),'');
console.log(`Prepared ${apps.length} apps: ${apps.map(app=>'/'+app.id+'/').join(', ')}`);
