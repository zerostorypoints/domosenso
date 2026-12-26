import {renderToStaticMarkup} from 'react-dom/server';
import {editorial} from '../lib/content';
import {ComponentVisual} from './component-visual';

test('Live sound illustrates the current feed, optional rhythm and Home Assistant fallback',()=>{
 const entry=editorial.find(c=>c.id==='live-sound');
 expect(entry).toBeDefined();
 const examples=entry!.scenario.states.map(({level},index)=>
  renderToStaticMarkup(<ComponentVisual id="live-sound" level={level} index={index}/>));
 expect(examples[0]).toContain('ESP32-S3');
 expect(examples[1]).toContain('BPM');
 expect(examples[2]).toContain('HA · SENSOR');
 for(const example of examples) expect(example).not.toContain('climate-gauge');
});
