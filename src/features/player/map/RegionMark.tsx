import type { ThemeId } from '../../../types/domain';
import type { Region } from './regions';

function CampusMark({ region }: { region: Region }) {
  const { wood, masonry, roof, brass, glow, foliage } = region.world;
  switch (region.index) {
    case 0: return <>
      <path fill={masonry} d="M-54 30v-41H54v41Z"/><path fill={roof} d="M-60-10l10-13H50l10 13Z"/>
      {[-45,-31,23,37].map(left => <path key={left} fill={glow} d={`M${left} 0h8v15h-8Z`}/>)}
      <path fill={masonry} d="M-17 30v-58h34v58Z"/><path fill={roof} d="M-23-28 0-47l23 19Z"/>
      <circle cy="-13" r="10" fill={glow}/><path d="M0-19v6l5 2"/><path fill={wood} d="M-7 30V15a7 7 0 0 1 14 0v15Z"/>
    </>;
    case 1: return <>
      <path fill={masonry} d="M-54 24v-43l23-16 24 16v43Z"/><path fill={roof} d="M-60-16l29-25 29 25-7 2-22-17-22 17Z"/>
      <path d="M-43 24V2h15v22M-57 31h30m7 6h52m-19-6h45"/>
      <g transform="translate(17 -5)"><circle r="33" fill={brass}/><circle r="26" fill={region.world.water[1]}/>
        {Array.from({ length: 8 }, (_, index) => <path key={index} transform={`rotate(${45 * index})`} d="M0 0V-33m-6-2H6" strokeWidth="4"/>)}
        <circle r="7" fill={glow}/></g>
    </>;
    case 2: return <>
      <path fill={foliage[1]} d="M-62 32Q-30-7 19 17Q41-3 62 32Z"/>
      <path fill={masonry} d="M-21 35l8-57h26l8 57Z"/><path fill={roof} d="M-20-17 0-38l20 21Z"/>
      <path fill={wood} d="M-5 33V18H5v15"/>
      {[0,90,180,270].map(angle => <path key={angle} transform={`translate(0 -10) rotate(${angle + 34})`} fill={glow} d="M0 0V-44H13L8-14 0-9"/>)}<circle cy="-10" r="5" fill={brass}/>
    </>;
    case 3: return <>
      <path fill={masonry} d="M-36 31V1h72v30Z"/><path fill={roof} d="M-39 1a39 37 0 0 1 78 0Z"/>
      <path d="M-43 3h86M-40 32h80M-26 14h11m10 0H6m10 0h11"/>
      <g transform="rotate(-32)"><path fill={brass} d="M-2-20h54v16H-2Z"/><path fill={glow} d="M47-24h10V0H47Z"/></g>
      <circle cy="-10" r="10" fill={brass}/><path fill={glow} d="M-47-38l4 9 8 3-8 3-4 9-3-9-9-3 9-3Z"/>
    </>;
    default: return <>
      <path fill={foliage[0]} d="M-60 26l24-48 17 19L6-48l50 74Z"/><path fill={glow} d="M-11-18 6-48l23 34-15-5-8 10-7-12Z"/>
      <path fill={roof} d="M-42 36l24-40h39l24 40Z"/><path fill={brass} d="M-42 36l24-40L7 36Z"/><path fill={wood} d="M-28 35l10-21 11 21Z"/>
    </>;
  }
}

function ManorMark({ region }: { region: Region }) {
  const { wood, masonry, roof, brass, accent, glow } = region.world;
  switch (region.index) {
    case 0: return <>
      <path fill={masonry} d="M-21 35V-14h42v49Z"/><path fill={roof} d="M-29-14 0-55l29 41Z"/>
      <path d="M-26 34h52M-26-8h52"/><path fill={glow} d="M-7 19V6L0-2l7 8v13Z"/>
      <path fill={accent} d="M0-51v-13l26 6-26 5"/>
    </>;
    case 1: return <>
      <path fill={masonry} d="M-58 28v-48H58v48H32a32 32 0 0 0-64 0Z"/>
      <path d="M-60-15H60M-60-24H60M-46 26V14M46 26V14"/>
      {[-48,48].map(left => <g key={left} transform={`translate(${left} -24)`}><path fill={roof} d="M-9 0v-16L0-28l9 12V0Z"/><path stroke={glow} d="M0-7v-8"/></g>)}
    </>;
    case 2: return <>
      <path d="M-53 32v-65h37v10h-25v36h11M53-32v65H16V23h25v-36H31M-54 23h29v10M54-23H25v-10" strokeWidth="5"/>
      {Array.from({ length: 6 }, (_, index) => <path key={index} transform={`rotate(${60 * index})`} fill={accent} d="M0 0Q-31-29 0-35 31-29 0 0Z"/>)}
      <circle r="12" fill={roof}/><path d="M5 5Q-6 12-7 0T5-4L1 1"/>
    </>;
    case 3: return <>
      <path fill={glow} d="M17-44a39 39 0 1 0 20 57A32 32 0 0 1 17-44Z"/>
      <path fill={brass} d="M25-35l5 13 14 4-14 5-5 13-5-13-14-5 14-4Z"/>
      <path fill={wood} d="M-27 28h54l17 12h-88Z"/><path d="M-36 34h72"/>
    </>;
    default: return <>
      <path fill={roof} d="M-46 35v-48l12-27 12 27V0h44v-13l12-27 12 27v48Z"/>
      <path fill={masonry} d="M-23 35V-29h11v9h8v-9h9v9h8v-9h10v64Z"/>
      <path fill={wood} d="M-10 35V14L0 3l10 11v21Z"/><path stroke={glow} strokeWidth="5" d="M-34-6V9M34-6V9"/>
    </>;
  }
}

function CyberMark({ region }: { region: Region }) {
  const { wood, accent, glow } = region.world;
  switch (region.index) {
    case 0: return <>
      {[17,32,45].map(radius => <circle key={radius} r={radius}/>)}
      <path d="M-57 0H57M0-50V50" strokeDasharray="5 5"/><path fill={glow} fillOpacity=".48" d="M0 0l-7-45A46 46 0 0 1 39-24Z"/>
      <circle r="6" cx="21" cy="-20" fill={accent}/><circle r="4" cx="-25" cy="18" fill={glow}/>
    </>;
    case 1: return <>
      {[-42,42].map(left => <path key={left} transform={`translate(${left})`} fill={wood} d="M-10 31v-54l10-13 10 13v54Z M-10 18h20M-10 6h20M-10-6h20"/>)}
      <path fill={accent} d="M4-41h24L8-8h18L-13 43l7-35h-19Z"/>
    </>;
    case 2: return <>
      {[0,90,180,270].map(angle => <path key={angle} transform={`rotate(${angle})`} d="M-24-45v14m12-14v14M0-45v14m12-14v14m12-14v14"/>)}
      <rect x="-31" y="-31" width="62" height="62" fill={wood}/><rect x="-20" y="-20" width="40" height="40" fill={region.ground}/>
      <path fill={accent} d="M-11 0 0-11 11 0 0 11Z"/>
    </>;
    case 3: return <g transform="rotate(-28)">
      <path fill={wood} d="M-56-17H56v34H-56ZM-42-17v34m12-34v34m60-34v34m12-34v34M-56 0H56"/>
      <path fill={accent} d="M-13-24h26v48h-26Z"/><path d="M-22-33Q0-10 22-33ZM0-33v-14M0 24v16"/><circle cy="-46" r="4" fill={glow}/>
    </g>;
    default: return <>
      <path fill={wood} d="M-14 0l-13 15v17l13-9h28l13 9V15L14 0"/><path fill={glow} d="M-13 19v-38L0-50l13 31v38Z"/>
      <circle cy="-10" r="7" fill={wood}/><path fill={accent} d="M-8 26H8L0 46Z"/>
      <path d="M-46 37V-25h14v62M-45-12h13m-13 16h13m-13 16h13M33 37h18"/>
    </>;
  }
}

function ArchiveMark({ region }: { region: Region }) {
  const { masonry, wood, accent, brass } = region.world;
  switch (region.index) {
    case 0: return <>
      <path fill={masonry} d="M-48 31v-49L0-42l48 24v49Z"/><path d="M-53-17H53M-47-10h94M-47 22h94M-55 33H55"/>
      {[-36,-18,0,18,36].map(left => <path key={left} d={`M${left} -9v30`} strokeWidth="6"/>)}<circle cy="-27" r="6" fill={accent}/>
    </>;
    case 1: return <>
      <path fill={wood} d="M-55 13H54L31 33h-69Z"/><path stroke={brass} d="M-39 21h76"/>
      <path d="M0 13v-60"/><path fill={masonry} d="M-5-40Q-33-26-44 6h39ZM6-33 43 6H6Z"/>
      <path fill={accent} d="M0-48l25 6-25 6Z"/><path d="M-54 39h25m8 0h61"/>
    </>;
    case 2: return <>
      <path fill={brass} d="M-56 30 0-44l56 74Z"/><path fill={accent} d="M0-44 17 30h39Z"/>
      <path d="M-41 12h82M-28-6h56M-15-24h30M-62 36H62"/><path fill={wood} d="M-21 29V16h14v13Z"/>
    </>;
    case 3: return <>
      <g transform="rotate(-26)"><circle r="35" fill={masonry}/><ellipse rx="17" ry="35"/><ellipse rx="35" ry="13"/>
        <path d="M0-45V45M-35 0H35M0-42A42 42 0 0 1 0 42"/></g><path d="M0 36v10m-20 0h40"/>
    </>;
    default: return <>
      <path fill={masonry} d="M-21 35l9-56h24l9 56Z"/><path fill={accent} d="M-16 0l2-14 27 14 3 14ZM-20 26l2-14 37 16v7H0Z"/>
      <path fill={brass} d="M-15-22v-18h30v18Z"/><path fill={wood} d="M-20-40 0-52l20 12ZM-30 36h60"/><path d="M-25-31l-25-9m25 12-25 6m75-9 25-9m-25 12 25 6"/>
    </>;
  }
}

const marks = { campus: CampusMark, manor: ManorMark, cyber: CyberMark, archive: ArchiveMark };

export function RegionMark({ theme, region, pins }: { theme: ThemeId; region: Region; pins: number }) {
  const Mark = marks[theme];
  const ink = theme === 'manor' || theme === 'cyber' ? region.world.brass : region.world.wood;
  const position = pins === 4 ? 'translate(320 216)' : pins === 3
    ? (region.layout.three[1][1] < 220 ? 'translate(320 288)' : 'translate(320 179) scale(.72)')
    : pins === 2 ? 'translate(331 296)' : 'translate(457 175)';
  return <g transform={position} stroke={ink} strokeWidth="3.5" fill="none">
    <ellipse cy="34" rx="57" ry="10" fill={region.world.wood} opacity=".24" stroke="none"/>
    <Mark region={region}/>
  </g>;
}
