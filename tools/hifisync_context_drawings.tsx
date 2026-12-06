import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { selectArchetype, type Face, type PhysicalFamily } from './app/_components/visual-model/archetype';
import type { DrawnModel, FaceInventory, VisualDriver } from './app/_components/visual-model/physical-identity';
import { cameraForView, orbitCamera, placedCamera, type Vec3 } from './app/_components/visual-model/draw/camera';
import { GenericObject, PlainBoxes } from './app/_components/visual-model/draw/GenericObject';
import { roomBounds, roomWorld, seatBoxes, worldPlacement } from './app/_components/visual-model/draw/room-projection';
import { objectHeightCm, projectedBounds, sizeCm, solidFor } from './app/_components/visual-model/draw/solid';
import type { RoomDimensions } from '@hifisync/lib';

type Drawing = {
  rackKind: string; widthCm?: number; heightCm?: number; depthCm?: number;
  floorstanding?: boolean; bassAlignment?: string;
  drivers?: {role: string; size: number; count: number; type?: string; face?: string}[];
};
type Equipment = {id: string; label: string; role: string; drawing?: Drawing};
type Placement = {role: string; xM: number; yM: number; rotationDeg: number | null};
type Part = {key: string; index: number; component?: Equipment; placement?: Placement; members?: Part[]};
type Room = {widthM: number; lengthM: number; heightM: number | null; placements: Placement[]};
type View = {
  page: 'system' | 'room'; name: string; parts: Part[]; focus: Part | null;
  rack: string[][]; room: Room | null; plan: boolean; yaw: number; zoom: number;
  panX: number; panY: number; listeners?: {xM: number; yM: number}[];
};

const faces: Face[] = ['front', 'rear', 'side', 'bottom', 'top', 'unknown'];
const portFaces: Record<string, Face> = {front_port: 'front', rear_port: 'rear', side_port: 'side', down_port: 'bottom'};

function modelFor(part: Part): DrawnModel {
  const item = part.component;
  const draw = item?.drawing;
  const role = item?.role ?? part.placement?.role;
  let family: PhysicalFamily = 'chassis';
  if (draw?.rackKind === 'spk' || role === 'speaker' || role === 'left' || role === 'right') {
    family = draw?.floorstanding ? 'floorstander' : 'bookshelf';
  } else if (draw?.rackKind === 'sub' || role === 'subwoofer') {
    family = 'subwoofer';
  } else if (role === 'headphones') {
    family = 'headphones';
  } else if (draw?.rackKind === 'tt') {
    family = 'turntable';
  }
  const dims: [number, number, number] | null = draw?.heightCm && draw.widthCm && draw.depthCm
    ? [draw.heightCm, draw.widthCm, draw.depthCm] : null;
  const drivers: VisualDriver[] = (draw?.drivers ?? []).map(driver => {
    const explicit = faces.find(face => face === driver.face);
    return {...driver, sizeKnown: true, faceSpecified: Boolean(explicit),
      face: explicit ?? (driver.role === 'passive_radiator' ? 'unknown' : 'front')};
  });
  const portFace = portFaces[draw?.bassAlignment ?? ''];
  const inventory: FaceInventory[] = faces.flatMap(face => {
    const here = drivers.filter(driver => driver.face === face);
    if (face !== 'front' && face !== portFace && !here.length) return [];
    return [{face, drivers: here.filter(driver => driver.role !== 'passive_radiator'),
      radiators: here.filter(driver => driver.role === 'passive_radiator'),
      distributionKnown: face !== 'side', ports: portFace === face ? 'unknown' : 0}];
  });
  const {archetype} = selectArchetype({
    family, dims, driverTypes: drivers.flatMap(driver => driver.type ? [driver.type] : []),
    tweeterType: drivers.find(driver => driver.role === 'tweeter')?.type,
    bassAlignment: draw?.bassAlignment, driverCount: drivers.reduce((sum, driver) => sum + driver.count, 0),
  });
  return {
    componentId: item?.id ?? part.key, instanceId: part.key, manufacturer: '', model: item?.label ?? '',
    family, archetype, drivers, faces: inventory,
    dims: dims ? {hwd: dims, basis: 'published'} : {hwd: null, basis: 'unknown'},
    mounting: family === 'bookshelf' ? 'stand_or_shelf' : 'unknown',
  };
}

function selected(view: View, key: string) {
  return view.focus?.members?.some(part => part.key === key) || view.focus?.key === key;
}

function opacity(view: View, key: string) {
  return view.focus && !selected(view, key) ? 0.45 : 1;
}

function SystemDrawing({view}: {view: View}) {
  const camera = cameraForView('front');
  const items = view.parts.map((part, index) => ({part, index, model: modelFor(part)}));
  const onFloor = (item: typeof items[number]) => ['speaker', 'subwoofer'].includes(item.part.component?.role ?? '');
  const left = items.filter(item => onFloor(item) && item.part.index % 2 === 0);
  const right = items.filter(item => onFloor(item) && item.part.index % 2 === 1);
  const stored = new Set(view.rack.flat());
  const shelfRows = view.rack.map((_, rowIndex) => items.filter(item =>
    !onFloor(item) && view.rack.findIndex(shelf => shelf.includes(item.part.component!.id)) === rowIndex));
  shelfRows.push(...items.filter(item => !onFloor(item) && !stored.has(item.part.component!.id)).map(item => [item]));
  const rows = shelfRows.filter(row => row.length);
  const positioned: {item: typeof items[number]; x: number; y: number; stand: boolean}[] = [];
  let cursor = 0;
  let minY = -36;
  const add = (item: typeof items[number], x: number, y: number, stand: boolean) => {
    positioned.push({item, x, y, stand});
    const [h, w] = sizeCm(item.model);
    const bounds = projectedBounds(solidFor(item.model, {stand, detail: 'rack'}), camera, 1, {h, w});
    minY = Math.min(minY, y + bounds.minY);
    return bounds.maxX;
  };
  const floor = (group: typeof items) => {
    for (const item of group) cursor += add(item, cursor, 0, true) + 11;
  };
  floor(left);
  const rackStart = cursor;
  let rackWidth = 0;
  let height = 5;
  const shelfLines: number[] = [];
  for (const row of rows.toReversed()) {
    shelfLines.push(-height + 2);
    let x = rackStart + 5;
    for (const item of row) x += add(item, x, -height, false) + 5;
    rackWidth = Math.max(rackWidth, x - rackStart + 2);
    height += Math.max(...row.map(item => objectHeightCm(item.model, false))) + 9;
  }
  if (rackWidth) cursor += rackWidth + 10;
  floor(right);
  const width = Math.max(80, cursor);
  return <svg viewBox={`-8 ${minY - 8} ${width + 16} ${-minY + 22}`} role="img" aria-label={view.name}>
    <path className="context-grid" d={`M-5 2H${width}M-2 8H${width - 3}`}/>
    {rackWidth > 0 && <path className="context-grid"
      d={`M${rackStart} 0V${shelfLines.at(-1)}M${rackStart + rackWidth} 0V${shelfLines.at(-1)}` +
        shelfLines.map(y => `M${rackStart} ${y}h${rackWidth}`).join('')}/>}
    {positioned.map(({item, x, y, stand}) => <g key={item.part.key} opacity={opacity(view, item.part.key)}
      data-context-part={item.index} role="button" tabIndex={0} aria-label={item.part.component!.label}>
      <GenericObject model={item.model} detail="rack" camera={camera}
        selected={selected(view, item.part.key)} pxPerCm={1} {...{x, y, stand}}/>
    </g>)}
  </svg>;
}

function RoomDrawing({view, room}: {view: View; room: Room}) {
  const plan = view.plan || room.heightM === null;
  const camera = plan ? orbitCamera(0, 90) : orbitCamera(view.yaw, 28);
  const dimensions = {width: room.widthM, length: room.lengthM, height: plan ? 0 : room.heightM!} as RoomDimensions;
  const {floor, height} = roomWorld(dimensions);
  const p = (world: Vec3) => { const point = camera.project(world); return `${point.x},${point.y}`; };
  const points = (vertices: Vec3[]) => vertices.map(p).join(' ');
  const wall = (a: Vec3, b: Vec3) => points([a, b, {...b, z: height}, {...a, z: height}]);
  const bounds = roomBounds(dimensions, camera, 1);
  const padding = Math.max(12, Math.min(70, Math.max(room.widthM, room.lengthM) * 9));
  const w = (bounds.maxX - bounds.minX + padding * 2) / view.zoom;
  const h = (bounds.maxY - bounds.minY + padding * 2) / view.zoom;
  const panX = view.panX * (w * (view.zoom - 1)) / 2;
  const panY = view.panY * (h * (view.zoom - 1)) / 2;
  const box = `${(bounds.minX + bounds.maxX - w) / 2 - panX} ${(bounds.minY + bounds.maxY - h) / 2 - panY} ${w} ${h}`;
  const world = (point: {xM: number; yM: number}) => ({x: point.xM * 100, y: (room.lengthM - point.yM) * 100, z: 0});
  const seat = room.placements.find(point => point.role === 'listening');
  const positions = (view.focus?.members ?? (view.focus ? [view.focus] : []))
    .flatMap(part => part.placement ? [{key: part.key, point: world(part.placement)}] : []);
  const markerSize = Math.max(11, Math.min(30, Math.max(room.widthM, room.lengthM) * 2.8));
  const cabinets = view.parts.map((part, index) => ({part, index, model: modelFor(part), position: world(part.placement!)}));
  const objects = [...cabinets, ...(seat ? [{part: null, position: world(seat)}] : [])]
    .sort((a, b) => camera.depth(b.position) - camera.depth(a.position));
  return <svg viewBox={box} role="img" aria-label={view.name}>
    <polygon points={points(floor)} className="context-floor"/>
    {!plan && <>
      <polygon points={wall(floor[3]!, floor[2]!)} className="context-wall"/>
      {view.yaw > 0 && <polygon points={wall(floor[0]!, floor[3]!)} className="context-wall" data-side-wall="left"/>}
      {view.yaw < 0 && <polygon points={wall(floor[2]!, floor[1]!)} className="context-wall" data-side-wall="right"/>}
    </>}
    {Array.from({length: 5}, (_, index) => {
      const x = room.widthM * 100 * (index + 1) / 6;
      const y = room.lengthM * 100 * (index + 1) / 6;
      return <path key={index} className="context-grid" d={`M${p({x,y:0,z:0})}L${p({x,y:room.lengthM * 100,z:0})}M${p({x:0,y,z:0})}L${p({x:room.widthM * 100,y,z:0})}`}/>;
    })}
    {seat && positions.map(({key, point}) =>
      <path key={key} className="context-range" d={`M${p(world(seat))}L${p(point)}`}/>)}
    {objects.map(item => {
      if (!('model' in item)) return <PlainBoxes key="seat" boxes={seatBoxes()} pxPerCm={1}
        camera={placedCamera(camera, worldPlacement(dimensions,
          {cx:seat!.xM, cy:seat!.yM, rotation:seat!.rotationDeg ?? 0, w:.7, d:.7, z:0}))}/>;
      const {part, model, index} = item;
      const [, w, d] = sizeCm(model);
      const point = part.placement!;
      const placed = placedCamera(camera, worldPlacement(dimensions,
        {cx:point.xM, cy:point.yM, rotation:point.rotationDeg ?? 0, w:w / 100, d:d / 100, z:0}));
      return <g data-context-position={index} data-context-part={index} key={part.key} opacity={opacity(view, part.key)}
        role="button" tabIndex={0} aria-label={part.component?.label ?? point.role}>
        <GenericObject model={model} detail="room" camera={placed} selected={selected(view, part.key)} pxPerCm={1} stand/>
      </g>;
    })}
    {(view.listeners ?? []).map((person, index) => {
      const location = camera.project(world(person));
      return <circle className="context-listener" key={`listener-${index}`} cx={location.x} cy={location.y}
        r={Math.max(7, Math.min(16, Math.max(room.widthM, room.lengthM) * 1.6))}/>;
    })}
    {positions.length > 1 && positions.map(({key, point}, index) => {
      const location = camera.project(point);
      return <g className="position-marker" key={key} transform={`translate(${location.x} ${location.y + markerSize})`}>
        <circle r={markerSize * .72}/><text fontSize={markerSize}>{index + 1}</text>
      </g>;
    })}
  </svg>;
}

export function mountContextDrawing(host: HTMLElement) {
  const root = createRoot(host);
  return {
    update(view: View) {
      flushSync(() => root.render(view.page === 'system'
        ? <SystemDrawing view={view}/>
        : view.room ? <RoomDrawing view={view} room={view.room}/> : null));
    },
    dispose() { root.unmount(); },
  };
}
