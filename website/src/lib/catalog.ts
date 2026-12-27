import data from '../generated/catalog.json';
export const catalog=data.components;
export const frameworkCommit=data.frameworkCommit;
export type Component=typeof catalog[number];
export const repository='https://github.com/zerostorypoints/domosenso';
export function evidenceLabel(homes:number|null):string{return homes===null?'Field evidence not recorded':homes===0?'Not field-tested':`Tested in ${homes} ${homes===1?'home':'homes'}`;}
export function componentName(id:string):string{return ({
 'ramka':'Ramka wall tablet','climate-air':'Climate & air','bermuda-presence':'Room presence',
 'awnings':'Awnings','backup':'Backups','plants':'Plant care','lights':'Lighting','media':'Connected audio',
 'weather':'Weather','calendar':'Calendar','gate-remote':'Gate remote','timers':'Timers','knob':'Knob',
 'pocket':'Pocket','roon':'Roon','floorplan':'Floorplan','ble-reception':'BLE reception',
 'live-sound':'Live sound','media-screen':'Media screen','music-bar':'Music bar','screen-host':'Screen Host','watchdog':'Watchdog','energy':'Energy'
} as Record<string,string>)[id]??id;}
// Shared by the component page and its markdown version, so both name requirement fields alike.
export const requirementLabels:Record<string,string>={recommend:'Recommended',via:'Connects through',count:'Quantity',note:'Setup note',app:'App',power:'Power',protocol:'Protocol',brand:'Brand'};
