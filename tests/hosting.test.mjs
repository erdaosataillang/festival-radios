import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertApps} from '../scripts/verify-hosting.mjs';
test('rejects a build that omits an existing app',()=>assert.throws(()=>assertApps([{id:'mg12practice'}],[{id:'lmc-admin'}]),/mg12practice/));
test('rejects a changed app destination',()=>assert.throws(()=>assertApps([{id:'lightingconsole',path:'Lightingconsole'}],[{id:'lightingconsole'}]),/lightingconsole/));
test('allows additions and changed descriptions',()=>assert.doesNotThrow(()=>assertApps([{id:'mg12practice',title:'old'}],[{id:'mg12practice',title:'new'},{id:'new-app'}])));
