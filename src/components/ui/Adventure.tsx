import { Reading } from './Reading';
import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

export function WindRose({ wax = false }: { wax?: boolean }) {
  return <svg className={wax ? 'wax' : 'wind-rose'} viewBox="-60 -60 120 120" aria-hidden="true" fill="none" stroke="currentColor">
    {wax && <path d="M1-55Q19-58 25-50T45-36Q55-28 55-14T57 6Q54 22 47 30T33 44Q19 58 2 55T-17 53Q-34 53-43 38T-53 16Q-60 2-54-14T-42-36Q-33-51-20-51Z" fill="var(--primary)" stroke="#802c18" strokeWidth="3"/>}
    <circle r="45" fill={wax ? '#ad3624' : '#edc375'} strokeWidth="2.5"/>
    <circle r="40" strokeWidth="1.2"/>
    <circle r="36" strokeDasharray="1 3.71" strokeWidth="4"/>
    <circle r="31" fill={wax ? '#a52e22' : '#f9e2a8'} />
    <g className="needle">
      {[0, 45, 90, 135, 180, 225, 270, 315].map(angle => {
        const point = angle % 90 ? 26 : 39;
        return <g key={angle} transform={`rotate(${angle})`}>
          <path d={`M0 0L-6-9 0-${point} 6-9Z`} fill={wax ? '#f5bc73' : angle === 0 ? '#bc3926' : '#fff0bc'} />
          <path d={`M0 0V-${point}L6-9Z`} fill={wax ? '#ce7539' : '#51361c'} />
        </g>;
      })}
      <circle r="5" strokeWidth="2" fill="#d99943" />
    </g>
    {!wax && <path d="M-4-48v-10l8 10v-10M49-3h7m-7 3h5m-5 3h7m-7-6v6M-55-4l1 8 3-6 2 6 1-8M3 49c-7-3-8 4-3 4s4 6-3 4" strokeWidth="1.7"/>}
  </svg>;
}

const soundKey = 'campus-quest-sound';
const notes = {
  correct: [523, 659, 784, 1047],
  wrong: [165, 123],
  unlock: [784, 1175, 1568],
  finish: [392, 523, 659, 784, 1047],
};
let audio: AudioContext | undefined;
let enabled = false;

function arm() {
  if (!enabled || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume().catch(() => {});
}

export function chime(cue: keyof typeof notes) {
  const context = audio;
  if (!enabled || !context || document.hidden) return;
  notes[cue].forEach((frequency, index) => {
    const start = context.currentTime + index * (cue === 'finish' ? .068 : .092);
    const duration = cue === 'finish' ? 1.1 : cue === 'wrong' ? .24 : .54;
    const voice = context.createOscillator();
    const envelope = context.createGain();
    voice.type = cue === 'finish' || cue === 'wrong' ? 'triangle' : 'sine';
    voice.frequency.value = frequency;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(.044, start + .018);
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    voice.connect(envelope).connect(context.destination);
    voice.start(start);
    voice.stop(start + duration);
    voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
  });
}

export function SoundButton({ compact = false }: { compact?: boolean }) {
  const [on, setOn] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem(soundKey) === 'on');
  useEffect(() => {
    enabled = on;
    if (!on) return;
    window.addEventListener('click', arm, true);
    return () => window.removeEventListener('click', arm, true);
  }, [on]);
  const Icon = on ? Volume2 : VolumeX;
  return <button type="button" className={`sound-button ${compact ? '' : 'btn-outline'}`} aria-label={`音效：${on ? '開' : '關'}`} aria-pressed={on} title={on ? '關閉音效' : '開啟音效'} onClick={() => {
    enabled = !on;
    localStorage.setItem(soundKey, enabled ? 'on' : 'off');
    setOn(enabled);
    if (enabled) { arm(); chime('unlock'); }
    else { void audio?.close(); audio = undefined; }
  }}><Icon size={19}/><span><Reading>音效{!compact && '：'}{on ? '開' : '關'}</Reading></span></button>;
}
