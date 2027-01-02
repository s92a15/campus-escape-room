import type { ThemeId } from '../../../types/domain';
import { trail, type Marker } from './cartography';
import { RegionMark } from './RegionMark';

export const markerRadius = 34;
import type { Region } from './regions';

export function Island({ nodes, theme, region }: { nodes: Marker[]; theme: ThemeId; region: Region }) {
  const { layout, ground, world } = region;
  const { strata, wood, brass, glow, accent, water, foliage } = world;
  const campus = theme === 'campus';
  const terminal = theme === 'cyber';
  const dossier = theme === 'archive';
  const line = dossier || campus ? wood : brass;
  const coast = layout.shore.map(pair => pair.join(',')).join(' ');
  const route = terminal ? nodes.map(({ point: [left, top] }, index) => {
    if (!index) return `M${left} ${top}`;
    const [priorLeft, priorTop] = nodes[index - 1].point;
    return Math.abs(priorLeft - left) > Math.abs(priorTop - top)
      ? `H${(left + priorLeft) / 2}L${left} ${top}` : `V${(top + priorTop) / 2}L${left} ${top}`;
  }).join(' ') : trail(nodes);
  const texture = campus ? 68 : terminal ? 40 : 32;
  return <svg className="island-art" aria-hidden="true" viewBox="0 0 640 440" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" width="1280" height="880" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <polygon id="coast" points={coast}/>
      <clipPath id="coastline"><use href="#coast"/></clipPath>
      <radialGradient id="earth"><stop stopColor={glow} stopOpacity=".32"/><stop offset=".6" stopColor={ground} stopOpacity="0"/><stop offset="1" stopColor={campus ? foliage[1] : wood} stopOpacity=".58"/></radialGradient>
      <radialGradient id="sea"><stop stopColor={water[1]} offset=".46"/><stop stopColor={water[0]} offset="1"/></radialGradient>
      <pattern id="ground" width={texture} height={texture} patternUnits="userSpaceOnUse" fill="none" stroke={line}>
        {campus ? <path d="M9 16l-3-5m6 5 2-7m2 7 3-3m36 39 8-1m-5 4h4" strokeWidth="2"/>
          : terminal ? <path d="M0 0H40V40H0ZM17 20h6m-3-3v6"/>
          : dossier ? <path d="M0 0H32M0 6h14m3 0h8M3 12h21M0 20H32M0 26h9m6 0h8"/>
          : <path d="M16 0 32 16 16 32 0 16ZM16 9l4 7-4 7-4-7Z"/>}
      </pattern>
      <g id="plot" stroke={line} strokeWidth="2" fill={dossier ? glow : wood}>
        {campus ? <><path d="M-2 0v-18h4V0" fill={wood}/><path d="M0-54l12 26-5-2 9 20-16-4-16 4 10-19-6 2Z" fill={foliage[0]}/><path d="M0-51l-10 22 6-3-9 20 12-5z" fill={foliage[2]} stroke="none"/></>
          : terminal ? <><path d="M-21 0v-20l16-10 18 8V0L-3 10Z"/><path d="M-21-20-3-12 13-22M-3-12v22M-17-12l9 4m-9 3 9 4M1-7l7-4m-7 11 7-4"/></>
          : dossier ? <><path d="M-23 6v-20l23-14 23 14V6Z"/><path d="M-25-13h50M-18 2v-12m8 12v-12m10 12v-12m10 12v-12m8 12v-12M-26 6h52m-49 4h46"/><circle cy="-19" r="2" fill={accent}/></>
          : <><path d="M-9 5v-29L0-44l9 20V5l-9 4Z"/><path d="M-12-23 0-46l12 23Z" fill={accent}/><path d="M-2-5v-8l2-4 2 4v8Z" fill={glow}/></>}
      </g>
      <path id="channel" d={layout.channel} fill="none"/>
      <g id="bridge" stroke={line} strokeWidth="2"><path d="M-29-10h58v20h-58z" fill={terminal ? wood : strata[1]}/><path d="M-20-10v20m10 0v-20M0-10v20m10 0v-20m10 0v20M-30 12h60m-60-24h60"/></g>
    </defs>
    <g data-flat="true">
      <rect width="640" height="440" fill="url(#sea)" opacity=".68"/>
      <use href="#coast" fill="none" stroke={water[1]} strokeWidth="39"/>
      <use href="#coast" y="16" fill={strata[0]} stroke={line} strokeWidth="4"/>
      <use href="#coast" y="9" fill={strata[1]} stroke={line} strokeWidth="2"/>
    </g>
    <use href="#coast" fill={ground} stroke={line} strokeWidth="5"/>
    <g clipPath="url(#coastline)">
      <use href="#coast" fill="url(#earth)"/>
      <use href="#coast" fill="url(#ground)" opacity={terminal || campus ? .35 : .17}/>
      {[.96,.91,.84,.75].map(scale => <use key={scale} href="#coast" fill="none" stroke={line} opacity={scale > .9 ? .6 : .24} strokeWidth={scale > .9 ? 2 : 1.2} transform={`translate(320 220) scale(${scale}) translate(-320 -220)`}/>)}
      <use href="#channel" stroke={line} strokeWidth={terminal ? 15 : 30}/>
      <use href="#channel" stroke={water[terminal ? 0 : 1]} strokeWidth={terminal ? 11 : 25}/>
      <use href="#channel" stroke={glow} strokeWidth="2.5" strokeDasharray={terminal ? '7 6' : '20 8 4 5'}/>
      {layout.bridges.map(([left, top, angle]) => <use key={`${left}-${top}`} href="#bridge" transform={`translate(${left} ${top}) rotate(${angle})`}/>)}
      <g data-flat="true">
        {layout.groves.map(([left, top]) => <use key={`${left}-${top}`} href="#plot" transform={`translate(${left} ${top}) scale(${.62 + left % 8 / 22})`}/>)}
      </g>
      <path d={route} fill="none" stroke={dossier || campus ? strata[2] : wood} strokeWidth="16"/>
      <path d={route} fill="none" stroke={theme === 'manor' ? glow : accent} strokeWidth="5" strokeDasharray={terminal ? '20 5 3 5' : '9 9'}/>
      <RegionMark theme={theme} region={region} pins={nodes.length}/>
      {nodes.map(({ point, stage }) => <circle key={stage.id} cx={point[0]} cy={point[1]} r={markerRadius} fill="none" stroke={line} strokeDasharray="3 5" strokeWidth="3"/>)}
    </g>
  </svg>;
}
