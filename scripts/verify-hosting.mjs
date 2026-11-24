import {readFile, access} from 'node:fs/promises';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function assertApps(expected,actual){
  for(const app of expected){
    const found=actual.find(candidate=>candidate.id===app.id);
    if(!found)throw new Error(`公開アプリが欠落しています: ${app.id}`);
    if((app.path??app.id)!==(found.path??found.id)||app.url!==found.url)throw new Error(`公開先が変更されています: ${app.id}`);
  }
}
export async function verify(){
  const source=JSON.parse(await readFile(join(root,'apps.json'),'utf8'));
  const built=JSON.parse(await readFile(join(root,'public/apps.json'),'utf8'));
  const required=JSON.parse(await readFile(join(root,'hosting-apps.json'),'utf8'));
  assertApps(required,source);assertApps(source,built);
  const response=await fetch('https://app.urakatabu.com/apps.json',{signal:AbortSignal.timeout(15000),cache:'no-store'});
  if(!response.ok)throw new Error(`公開アプリ一覧の確認に失敗: ${response.status}`);
  assertApps(await response.json(),built);
  for(const app of built.filter(app=>!app.url))await access(join(root,'public',app.path??app.id,'index.html'));
  for(const path of ['index.html','assets/portal.js','lmc/app/index.html','lmc/app/admin/index.html','mg12practice/panel-patching.js','stage-plan/catalog.json'])await access(join(root,'public',path));
  console.log(`Hosting verified: ${built.length} apps, LMC, and shared assets`);
}
if(process.argv[1]===fileURLToPath(import.meta.url))await verify();
