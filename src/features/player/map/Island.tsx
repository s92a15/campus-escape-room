import { shore, trail, type Marker } from './cartography';

export function Island({ nodes }: { nodes: Marker[] }) {
  const coast = shore.map(pair => pair.join(',')).join(' ');
  const route = trail(nodes);
  return <svg className="island-art" aria-hidden="true" viewBox="0 0 640 440" xmlns="http://www.w3.org/2000/svg" width="1280" height="880" strokeLinejoin="round" strokeLinecap="round">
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
