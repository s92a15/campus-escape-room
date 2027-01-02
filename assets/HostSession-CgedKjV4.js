import{c as n,r as t,j as i,H as c,N as k}from"./index-C2S1gfqT.js";import{b as p}from"./backend-xnG-rNZJ.js";/**
 * @license lucide-react v0.475.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const u=[["path",{d:"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",key:"ih7n3h"}],["polyline",{points:"7 10 12 15 17 10",key:"2ggqvy"}],["line",{x1:"12",x2:"12",y1:"15",y2:"3",key:"1vk2je"}]],y=n("Download",u);/**
 * @license lucide-react v0.475.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]],x=n("Plus",f);function v({page:a,children:r}){const[e,d]=t.useState();return t.useEffect(()=>p.subscribeHostSession(o=>{d(s=>s?.kind==="redirect"?s:o?s?s.identity===o?s:{kind:"redirect",to:"/host"}:{kind:"active",identity:o}:{kind:"redirect",to:s?"/":"/host"})}),[]),e?e.kind==="redirect"?i.jsx(k,{to:e.to,replace:!0}):r:i.jsx(c,{page:a})}export{y as D,v as H,x as P};
