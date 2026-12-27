import type {CSSProperties} from 'react';

function LiveSound({index,level}:{index:number;level:number}) {
 const rhythm=index===1;
 const fallback=index===2;
 const bands=[36,56,70,62,80,96,86,66,45,54,60,78,66,58,43,32,45,59,48,36,22,28,21,14];
 return <svg viewBox="0 0 264 202" width="264" style={{position:'relative',zIndex:1}} fill="currentColor">
  <text x="132" y="26" textAnchor="middle" fontSize="11" letterSpacing="2" fontFamily="var(--mono)">
   {rhythm?'BEAT TRACKER':fallback?'HA · SENSOR':'ESP32-S3 · LIVE'}
  </text>
  {rhythm?<g transform="translate(132 115)">
   <circle r="69" fill="none" stroke="#79966c"/>
   {Array.from({length:32},(_,i)=>
    <circle key={i} cy="-69" r={i%8===0?5:1.5} transform={`rotate(${i*11.25})`} fill={i%8===0?'currentColor':'#79966c'}/>)}
   <text textAnchor="middle" y="4" fontSize="39">112</text>
   <text textAnchor="middle" y="26" fontSize="11" letterSpacing="3">BPM</text>
  </g>:<>
   {bands.map((h,i)=>{
    const height=h*level/80;
    return <rect key={i} x={13+10*i} y={156-height} width="7" height={height} rx="2" fill={fallback?'#819184':'#527842'}/>;
   })}
   <path d="M12 162H252" stroke="currentColor"/>
   <g fontSize="10" letterSpacing="1" fontFamily="var(--mono)">
    <text x="12" y="180">BASS</text><text x="132" y="180" textAnchor="middle">MIDS</text><text x="252" y="180" textAnchor="end">TREBLE</text>
   </g>
  </>}
 </svg>;
}

/** Deliberately schematic: these visuals explain behavior, not a real HA dashboard. */
export function ComponentVisual({id,level=55,index=0}:{id:string;level?:number;index?:number}) {
 const bridgedVolume=id==='roon'&&index===2;
 const playerLabel=bridgedVolume?'+':['♫','Ⅱ','○'][index]??'♫';
 const stereoLabel=id==='media-screen'&&index===1?'24h':id==='music-bar'?'♫':playerLabel;
 return <div className={`component-visual visual-${id}`} style={{'--level':`${level}%`,'--strength':level/100} as CSSProperties} aria-hidden="true">
  {id==='ramka'?<div className={`visual-tablet ${index===3?'sleeping':''}`}><div className="tablet-top"><i/><span>DOMOSENSO</span><span>09:41</span></div><div className="tablet-body"><strong>{['21.4°','Controls','♫',''][index]??'21.4°'}</strong><div className="tablet-tiles"><i/><i/><i/></div></div><span className="tablet-dot"/></div>:
   id==='pocket'&&index>0?<div className="pocket-trend-visual" style={{backgroundPosition:index===1?'left top':'right top'}}/>:
   id==='plants'?<div className="plant-drawing"><div className="leaf leaf-a"/><div className="leaf leaf-b"/><div className="leaf leaf-c"/><div className="plant-stem"/><div className="plant-pot"><span style={{height:`${level}%`}}/></div><div className="plant-probe"/></div>:
   id==='awnings'?<div className="awning-house"><div className="awning-fabric" style={{height:`${25+level*.65}px`}}/><div className="house-window"/><span className="signal-dot"/></div>:
   id==='lights'?<div className="light-room"><div className="light-cone"/><div className="light-wire"/><div className="light-shade"/><div className="room-table"/></div>:
   id==='bermuda-presence'?<div className="presence-map"><span>Living room</span><span>Office</span><span>Hall</span><span>Bedroom</span><i className={`person-dot position-${index}`}/><b className="proxy-dot"/></div>:
   (id==='media'||id==='roon'||id==='media-screen'||id==='music-bar')?<div className={`record-player ${index===2&&!bridgedVolume?'record-off':''}`}><div className="vinyl"><i/></div><div className="record-label">{stereoLabel}</div><div className="sound-bars">{[14,25,42,31,48,22,14].map((h,i)=><i key={i} style={{height:index===0||bridgedVolume?h:6}}/>)}</div></div>:
   id==='calendar'?<div className="calendar-sheet"><span>YOUR DAY</span><strong>{index===0?'28':'29'}</strong><i/><i/><i/></div>:
   id==='backup'?<div className="backup-stack"><div/><div/><div/><strong>{index===0?'✓':'!'}</strong><span>{index===0?'RECORDED':'CHECK BACKUP'}</span></div>:
   id==='live-sound'?<LiveSound index={index} level={level}/>:
   id==='audio-sensor'?<div className={`sound-board ${index===2?'sound-offline':''}`}><div className="echo-board"><i/><span>ATOM ECHO</span></div>{index===0?<div className="spectrum">{[30,44,58,72,64,80,92,76,60,70,52,40,46,34,26,18].map((h,i)=><i key={i} style={{height:`${h*level/100}%`}}/>)}</div>:index===1?<div className="level-meter"><span style={{width:`${level}%`}}/><b>{level} dB</b></div>:<svg className="classic-wave" viewBox="0 0 160 40"><path d="M0 20 Q10 4 20 20 T40 20 T60 20 T80 20 T100 20 T120 20 T140 20 T160 20"/></svg>}</div>:
   (id==='floorplan'||id==='ble-reception')?<div className={`floor-sketch map-${index}`}><div className="fp-room fp-living"><span>Living</span><i className="fp-dot fp-a"/></div><div className="fp-room fp-kitchen"><span>Kitchen</span></div><div className="fp-room fp-office"><span>Office</span><i className="fp-dot fp-b"/></div><div className="fp-room fp-bed"><span>Bedroom</span></div><b className="fp-open"/></div>:
   id==='screen-host'?<div className={`visual-tablet ${index===1?'sleeping':''}`}><div className="tablet-top"><i/><span>SCREEN</span></div><div className="tablet-body"><strong>ON</strong></div><span className="tablet-dot"/></div>:
   id==='gate-remote'?<div className="gate-scene"><div className="gate-frame"><div className="gate-door" style={{height:`${100-level*.7}%`}}/>{index===2&&<strong className="gate-mark">≠</strong>}</div><div className={`gate-node ${index===1?'gate-sending':''}`}><i/><span>ATOM</span></div></div>:
   id==='knob'?<div className="knob-scene"><div className="knob-dial"><strong>{['32 %','60 %','21.4°'][index]??'32 %'}</strong><small>{['VOLUME','BRIGHTNESS','BEDROOM · AIR FAIR'][index]??'VOLUME'}</small></div><span className="knob-hint">{['turn: volume','turn: brightness · tap: scenes','turn: next room'][index]??'turn: volume'}</span></div>:
   id==='watchdog'?<div className={`watchdog-scene ${index===3?'watchdog-watched':''}`}><div className="watchdog-card"><b>!</b><div><strong>{['Balcony plant sensor silent','Hall motion sensor unavailable','Window contact battery 12 %','Bluetooth receiver not scanning'][index]??'Balcony plant sensor silent'}</strong><small>{['SILENT · 27 H','UNAVAILABLE · 7 H','BATTERY LOW · 15 %','WATCHED · 12 MIN'][index]??'SILENT · 27 H'}</small></div></div><span className="watchdog-hint">{index===3?'watched · every 5 min':'every sensor · every 60 min'}</span></div>:
   id==='energy'?<div className="energy-scene"><div className="energy-card"><small>{['THE HOME USES','WASHING AND DISHES','WASHING AND DISHES','COST TODAY'][index]??'THE HOME USES'}</small><strong>{['1.4 kW','Better wait until 22:00','Good moment now','1.84 EUR'][index]??'1.4 kW'}</strong>{index===0&&<div className="energy-split"><i/><i/></div>}</div><span className="energy-hint">{['sun 1.1 kW · battery 0.3 kW','saves 0.14 EUR','sun left over: 2.3 kW','without fixed fees'][index]??'sun 1.1 kW · battery 0.3 kW'}</span></div>:
   id==='timers'?<div className={`timer-scene ${index===2?'timer-paused':''}`}><div className="timer-dial"><strong>{['5:00','3:42','2:10'][index]??'5:00'}</strong><small>{['READY','ACTIVE','PAUSED'][index]??'READY'}</small></div><span className="timer-badge">General · {['5:00','3:42','2:10 · paused'][index]??'5:00'}</span></div>:
   id==='weather'?<div className="weather-scene"><div className="weather-sun"/>{index>0&&<><div className="weather-cloud"/><div className="weather-rain">╱ ╱ ╱</div></>}<span>{index===0?'18°':'13°'}</span></div>:
   <div className="climate-gauge"><div className="gauge-ring"><strong>{index===0?'21.4°':'780'}<small>{index===0?'TEMPERATURE':'CO₂ · PPM'}</small></strong></div><div className="gauge-dots"><i/><i/><i/><i/><i/></div></div>}
  <span className="visual-caption">{id==='ramka'?'A screen with a purpose':'ILLUSTRATIVE / SAMPLE DATA'}</span>
 </div>;
}
