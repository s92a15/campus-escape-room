import { shore, trail, type Marker } from './cartography';
import type { ThemeId } from '../../../types/domain';
import { worlds } from './worlds';

export function Island({ nodes, theme = 'campus' }: { nodes: Marker[]; theme?: ThemeId }) {
  const coast = shore.map(pair => pair.join(',')).join(' ');
  const route = trail(nodes);
  if (theme !== 'campus') {
    const { strata, wood, brass, glow, accent } = worlds[theme];
    const terminal = theme === 'cyber';
    const dossier = theme === 'archive';
    const line = dossier ? wood : brass;
    const track = terminal ? nodes.map(({ point: [left, top] }, index) => index
      ? `H${left - 52}L${left} ${top}` : `M${left} ${top}`).join(' ') : route;
    return <svg className="island-art" aria-hidden="true" viewBox="0 0 640 440" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" width="1280" height="880" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <polygon id="coast" points={coast}/>
        <clipPath id="coastline"><use href="#coast"/></clipPath>
        <pattern id="ground" width={terminal ? 40 : 32} height={terminal ? 40 : 32} patternUnits="userSpaceOnUse" fill="none" stroke={line}>
          {terminal ? <path d="M0 0H40V40H0ZM17 20h6m-3-3v6"/> : dossier
            ? <path d="M0 0H32M0 6h14m3 0h8M3 12h21M0 20H32M0 26h9m6 0h8"/>
            : <path d="M16 0 32 16 16 32 0 16ZM16 9l4 7-4 7-4-7Z"/>}
        </pattern>
        <g id="plot" stroke={line} strokeWidth="1.8" fill={dossier ? glow : wood}>
          {terminal ? <><path d="M-21 0v-20l16-10 18 8V0L-3 10Z"/><path d="M-21-20-3-12 13-22M-3-12v22M-17-12l9 4m-9 3 9 4M1-7l7-4m-7 11 7-4"/></>
            : dossier ? <><path d="M-23 6v-20l23-14 23 14V6Z"/><path d="M-25-13h50M-18 2v-12m8 12v-12m10 12v-12m10 12v-12m8 12v-12M-26 6h52m-49 4h46"/><circle cy="-19" r="2" fill={accent}/></>
            : <><path d="M-9 5v-29L0-44l9 20V5l-9 4Z"/><path d="M-12-23 0-46l12 23Z" fill={accent}/><path d="M-2-5v-8l2-4 2 4v8Z" fill={glow}/></>}
        </g>
      </defs>
      <g data-flat="true"><use href="#coast" y="16" fill={strata[0]} stroke={line} strokeWidth="4"/><use href="#coast" y="9" fill={strata[1]} stroke={line} strokeWidth="2"/></g>
      <use href="#coast" fill={terminal ? '#103255' : dossier ? '#f2dba6' : '#583543'} stroke={line} strokeWidth="5"/>
      <g clipPath="url(#coastline)">
        <use href="#coast" fill="url(#ground)" opacity={terminal ? .39 : .17}/>
        {[.96, .92, .83, .74].map(scale => <use key={scale} href="#coast" fill="none" stroke={line} opacity={scale > .9 ? .8 : .34} strokeWidth={scale > .9 ? 2 : 1.2} transform={`translate(320 220) scale(${scale}) translate(-320 -220)`}/>)}
        {terminal ? <g fill="none" stroke={line} opacity=".7">
          {[42,65,88,111].map(radius => <circle key={radius} cx="322" cy="220" r={radius} strokeDasharray={radius === 88 ? '2 6' : 'none'}/>)}
          <path d="M322 220l-34-107a112 112 0 0 1 111 25Z" fill={brass} opacity=".24"/><path d="M322 50v340M42 220h575M107 171h108l41-41h125l49 49h171M31 290h211l42 42h198" strokeWidth="2"/>
        </g> : <g fill="none">
          <path id="channel" d="M280 12Q213 91 301 147T327 250Q268 294 413 409" stroke={line} strokeWidth="29"/>
          <use href="#channel" stroke={dossier ? '#8ab2ae' : '#1c2836'} strokeWidth="25"/><use href="#channel" stroke={glow} strokeWidth="2" strokeDasharray="16 8 4 5"/>
          <path d="M73 276 205 175 369 193 565 103M105 143 153 202 417 335 523 245 576 254" stroke={line} strokeWidth="3" opacity=".5"/>
        </g>}
        <path d={track} fill="none" stroke={dossier ? glow : wood} strokeWidth="15"/>
        <path d={track} fill="none" stroke={theme === 'manor' ? glow : accent} strokeWidth="5" strokeDasharray={terminal ? '20 5 3 5' : '8 10'}/>
        {nodes.map(({ point, stage }) => <circle key={stage.id} cx={point[0]} cy={point[1]} r="34" fill="none" stroke={line} strokeDasharray="3 5" strokeWidth="3"/>)}
        {[[91,196],[151,322],[261,115],[372,115],[431,232],[542,204],[406,336],[205,251]].map(([left, top]) => <use key={left} href="#plot" x={left} y={top}/>)}
      </g>
    </svg>;
  }
  return <svg className="island-art" aria-hidden="true" viewBox="0 0 640 440" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" width="1280" height="880" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <polygon id="coast" points={coast}/>
      <clipPath id="coastline"><use href="#coast"/></clipPath>
      <radialGradient id="earth"><stop stopColor="#f9dea2"/><stop offset=".66" stopColor="#e4cc80"/><stop offset=".91" stopColor="#9ba960"/><stop offset="1" stopColor="#d0a65c"/></radialGradient>
      <pattern id="meadow" width="79" height="67" patternUnits="userSpaceOnUse"><path d="M9 16l-3-5m6 5 2-7m2 7 3-3m36 39 8-1m-5 4h4" fill="none" stroke="#837035" strokeWidth="2" opacity=".55"/></pattern>
      <path id="brook" d="M348 34C265 99 405 111 333 183S212 236 245 300Q272 351 224 400" fill="none"/>
      <g id="spruce" stroke="#4a4726" strokeWidth="2"><ellipse cy="1" rx="17" ry="5" opacity=".28"/><path d="M-2 0v-18h4V0" fill="#84552f"/><path d="M0-54l12 26-5-2 9 20-16-4-16 4 10-19-6 2Z" fill="#396849"/><path d="M0-51l-10 22 6-3-9 20 12-5z" fill="#93a846" stroke="none"/></g>
      <g id="cloud" stroke="#b49a67" strokeWidth="1.4" fill="#fff4d2"><path d="M0 0q-3-16 18-16 16-34 36-5 21-7 25 10 23-1 17 11Z"/><path d="M8 6h62m8 0h8"/></g>
      <g id="bridge" stroke="#62371c" strokeWidth="2"><path d="M-30-11h60v22h-60z" fill="#d78b46"/><path d="M-20-10v20m10 0v-20M0-10v20m10 0v-20m10 0v20M-32 12h64m-64-25h64"/></g>
    </defs>
    <g data-flat="true">
      <use href="#coast" fill="none" stroke="#b8d1ae" strokeWidth="39"/>
      <use href="#coast" y="15" fill="#ab733d" stroke="#684327" strokeWidth="4"/>
      <use href="#coast" y="8" fill="#d6a055" stroke="#8d622d" strokeWidth="2"/>
    </g>
    <use href="#coast" fill="url(#earth)" stroke="#755026" strokeWidth="4"/>
    <g clipPath="url(#coastline)">
      <use href="#coast" fill="url(#meadow)"/>
      {[.95,.91,.875].map(scale => <use key={scale} href="#coast" fill="none" opacity=".38" stroke="#80602b" strokeWidth="1.5" transform={`translate(320 220) scale(${scale}) translate(-320 -220)`}/>)}
      <use href="#brook" stroke="#967240" strokeWidth="32"/><use href="#brook" stroke="#fff1bb" strokeWidth="29"/>
      <use href="#brook" stroke="#65ada9" strokeWidth="23"/><use href="#brook" stroke="#ceede1" strokeWidth="3" strokeDasharray="24 17 7 12"/>
      <path d={route} fill="none" stroke="#ffe4ac" strokeWidth="16"/>
      <path d={route} fill="none" stroke="#a53322" strokeWidth="4.5" strokeDasharray="9 10"/>
      <use href="#bridge" transform="translate(250 248) rotate(31)"/><use href="#bridge" transform="translate(350 161) rotate(30)"/>
    </g>
    <g data-flat="true">
      {[[70,203],[93,214],[159,329],[180,345],[276,108],[393,222],[417,210],[558,247],[581,231],[446,342],[420,334],[120,161]].map(([left,top]) => <use key={left} href="#spruce" transform={`translate(${left} ${top}) scale(${.5+left%8/16})`}/>)}
      <use href="#cloud" x="46" y="69"/><use href="#cloud" x="523" y="385"/>
    </g>
  </svg>;
}
