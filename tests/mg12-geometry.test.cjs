const assert=require('node:assert/strict'),G=require('../mg12practice/patch-geometry.js');let count=0;function test(name,fn){fn();count++;console.log('PASS '+name)}
const targets=[{id:'ch1',x:520,y:80,rect:{left:510,right:756,top:62,bottom:98}},{id:'ch2',x:800,y:80,rect:{left:790,right:1036,top:62,bottom:98}}];
test('CH2 drop accepts a near miss at the pin',()=>assert.equal(G.pick(781,80,targets,30).id,'ch2'));
test('full terminal row is usable for dropping',()=>assert.equal(G.pick(990,84,targets,30).id,'ch2'));
test('unrelated empty space does not connect',()=>assert.equal(G.pick(670,150,targets,30),null));
test('closest pin wins between adjacent physical inputs',()=>assert.equal(G.pick(65,60,[{id:'ch1',x:50,y:60},{id:'ch2',x:82,y:60}],24).id,'ch1'));
const source={id:'sm58',x:24,y:24,width:270,height:100},front={id:'CH 1',x:510,y:24,width:246,height:108},back={id:'CH 2',x:790,y:24,width:246,height:108};
const route=G.route({x:275,y:80},{x:809,y:80},source,back,[source,front,back]);
test('a routed path reaches CH2 past CH1',()=>{assert.ok(route);assert.deepEqual(route.at(-1),{x:809,y:80})});
function crosses(a,b,r){const samples=80;for(let i=0;i<=samples;i++){const x=a.x+(b.x-a.x)*i/samples,y=a.y+(b.y-a.y)*i/samples;if(x>r.x&&x<r.x+r.width&&y>r.y&&y<r.y+r.height)return true}return false}
test('CH2 cable does not pass through the CH1 block',()=>{for(let i=1;i<route.length;i++)assert.equal(crosses(route[i-1],route[i],front),false)});
test('rounded routing produces a drawable SVG path',()=>assert.match(G.rounded(route),/^M .* Q /));
test('moving a block changes obstacle routing',()=>{const moved={...front,y:150};const p=G.route({x:275,y:80},{x:809,y:80},source,back,[source,moved,back]);assert.notDeepEqual(p,route)});
console.log(`${count}/${count} passed`);
