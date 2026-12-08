import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const apps=[['invoice','invoice','invoice'],['recipt','AUTHORIZE','receipt'],['stage-plan','authorize','stage'],['festival-radios','config','festival-radio'],['shipping','authorize','stage']];
test('all portal app login routes use the shared account entry and retain code/PKCE exchange',async()=>{
 for(const [app] of apps){
  const source=await readFile(new URL(`../${app}/${app==='festival-radios'?'config':'session'}.js`,import.meta.url),'utf8');
  const target=source.match(/(?:AUTHORIZE|authorize)\s*[:=]\s*['"]([^'"]+)['"]/)?.[1];
  assert.equal(target,'https://account.urakatabu.com/',app);
  assert.ok(!source.includes('-authorize.html'),app+' must not use a legacy LIFF callback');
  const clientSource=app==='festival-radios'?await readFile(new URL('../festival-radios/app.js',import.meta.url),'utf8'):source;
  for(const parameter of ['response_type','client_id','redirect_uri','state','code_challenge','code_challenge_method'])assert.ok(clientSource.includes(parameter),app+' '+parameter);
  assert.ok(clientSource.includes('S256'),app+' must retain PKCE');
 }
});
