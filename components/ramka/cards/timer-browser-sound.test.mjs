import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TimerBrowserSound} from './timer-browser-sound.js';

function audioGraph(){
 const stops=[],levels=[];let starts=0,disconnects=0,closed=0;
 const oscillator={frequency:{},connect(){},start(){starts++;},stop(at){stops.push(at);},disconnect(){disconnects++;}};
 const gain={gain:{setValueAtTime:(value,at)=>levels.push([value,at])},connect(){},disconnect(){disconnects++;}};
 const context={state:'suspended',currentTime:10,destination:{},async resume(){this.state='running';},createOscillator:()=>oscillator,createGain:()=>gain,async close(){closed++;this.state='closed';}};
 return {context,stops,levels,oscillator,stats:()=>({starts,disconnects,closed})};
}
test('audio is created only on unlock; the graph pulses beeps and bounds a longer request to 5 minutes',async()=>{
 const graph=audioGraph();let creates=0;const sound=new TimerBrowserSound(()=>{creates++;return graph.context;});
 assert.equal(sound.play(),false);assert.equal(creates,0);
 assert.equal(await sound.unlockAudioContext(),true);assert.equal(sound.play(900),true);
 assert.deepEqual(graph.stops,[310]);
 assert.deepEqual(graph.levels.slice(0,3),[[0,10],[0.12,10],[0,10.12]]);
 const on=graph.levels.filter(([level])=>level>0);
 assert.equal(on.length,250*3);assert.ok(on.every(([,at])=>at<310));
 sound.close();assert.equal(graph.stats().closed,1);assert.ok(graph.stats().disconnects>=2);
 assert.equal(sound.play(),false);
});
test('a short request ends with its last whole beep',async()=>{
 const graph=audioGraph();const sound=new TimerBrowserSound(()=>graph.context);
 await sound.unlockAudioContext();sound.play(1);
 assert.deepEqual(graph.stops,[11]);assert.equal(graph.levels.filter(([level])=>level>0).length,3);
});
test('detach during audio unlock cannot revive a closed context',async()=>{
 const graph=audioGraph();let resolve;graph.context.resume=()=>new Promise(r=>{resolve=r;});
 const sound=new TimerBrowserSound(()=>graph.context),unlock=sound.unlockAudioContext();
 sound.close();resolve();assert.equal(await unlock,false);assert.equal(sound.play(),false);
});
