import type { ReactNode } from 'react';
import type { SceneKey } from '@/lib/scene';

/** Bundled destination scenery. Colours come from the --scene-* tokens, so every theme repaints it. */
const f = (name: string) => `var(--scene-${name})`;

function Skyline({ from, to, base, seed, tall, fill = 'city' }: { from: number; to: number; base: number; seed: number; tall: number; fill?: string }) {
  const blocks: ReactNode[] = [];
  for (let x = from, i = 0; x < to; i++) {
    const width = 18 + (i * 13 + seed * 7) % 22, height = tall * (0.35 + ((i * 37 + seed * 11) % 60) / 92);
    blocks.push(<g key={i} transform={`translate(${x} ${base - height})`}>
      <rect width={width} height={height} fill={f(i % 3 ? fill : `${fill}-2`)} />
      {Array.from({ length: Math.floor(height / 13) }, (_, j) => (i * 5 + j * 3 + seed) % 4 ? <rect key={j} x={4 + (j % 2) * (width / 2 - 2)} y={6 + j * 13} width={width / 2 - 6} height={3} fill={f('light')} opacity={(i + j) % 5 ? .55 : 1} /> : null)}
    </g>);
    x += width + 2;
  }
  return <>{blocks}</>;
}
const Water = ({ y }: { y: number }) => <>
  <rect y={y} width="1200" height={420 - y} fill={f('water')} />
  {Array.from({ length: 34 }, (_, i) => <rect key={i} x={(i * 137) % 1180} y={y + 8 + (i * 23) % (408 - y)} width={16 + (i * 7) % 46} height="2" rx="1" fill={f('glint')} opacity=".55" />)}
</>;
/** Tiled eaves used by palaces and gates. */
const Eaves = ({ x, y, w }: { x: number; y: number; w: number }) => <g transform={`translate(${x} ${y})`}>
  <path d={`M${-w / 2 - 22} 0Q${-w / 2 + 6} -6 ${-w / 2 + 26} -30H${w / 2 - 26}Q${w / 2 - 6} -6 ${w / 2 + 22} 0L${w / 2} 8H${-w / 2}Z`} fill={f('roof')} />
  <rect x={-w / 2 + 22} y="-35" width={w - 44} height="6" rx="3" fill={f('roof')} />
  <rect x={-w / 2 + 2} y="8" width={w - 4} height="5" fill={f('accent')} />
</g>;

const near: Record<SceneKey, ReactNode> = {
  seoul: <>
    <path d="M560 330Q700 300 790 236Q850 196 912 238Q1000 304 1200 312V420H560Z" fill={f('mid')} />
    <g transform="translate(852 218)"><rect x="-4" y="-104" width="8" height="106" fill={f('tower')} /><rect x="-1.5" y="-164" width="3" height="62" fill={f('accent')} />
      <path d="M-18-104h36l-5 14h-26ZM-14-88h28l-7 9h-14Z" fill={f('tower-2')} /><rect x="-12" y="-110" width="24" height="7" rx="2" fill={f('tower')} /></g>
    <Skyline from={400} to={1200} base={352} seed={3} tall={92} />
    <path d="M0 356Q420 330 760 350T1200 344V420H0Z" fill={f('near')} />
    <Eaves x={1010} y={322} w={196} /><rect x="928" y="335" width="164" height="42" fill={f('wall')} />
    {[936, 966, 996, 1026, 1056, 1080].map(x => <rect key={x} x={x} y="335" width="7" height="42" fill={f('accent')} />)}
    <rect x="902" y="377" width="216" height="10" fill={f('stone')} />
    <path d="M740 420Q790 372 852 392Q892 366 934 400L960 420ZM1090 420Q1120 376 1200 384V420Z" fill={f('leaf')} />
  </>,
  busan: <>
    <Skyline from={820} to={1200} base={300} seed={5} tall={150} />
    <path d="M760 304Q930 274 1200 292V320H760Z" fill={f('leaf')} />
    <Water y={312} />
    <g fill="none" stroke={f('tower')} strokeWidth="4"><path d="M330 296H1200" strokeWidth="7" /><path d="M330 292Q470 290 520 176Q650 330 780 176Q910 330 1040 176Q1080 280 1200 288" stroke={f('accent')} /></g>
    {[520, 780, 1040].map(x => <g key={x} fill={f('tower-2')}><rect x={x - 10} y="166" width="6" height="170" /><rect x={x + 4} y="166" width="6" height="170" /><rect x={x - 10} y="204" width="20" height="5" /></g>)}
    {Array.from({ length: 28 }, (_, i) => <path key={i} d={`M${350 + i * 30} ${262 - Math.abs(((i * 30 + 90) % 260) - 130) * .5}V292`} stroke={f('tower')} opacity=".5" />)}
    <path d="M620 420Q860 372 1200 384V420Z" fill={f('sand')} />
    <g transform="translate(980 392)"><path d="M-34 0Q0-42 34 0Z" fill={f('accent')} /><path d="M0-30V22" stroke={f('tower-2')} strokeWidth="3" /><path d="M-11 0Q0-38 11 0Z" fill={f('light')} /></g>
  </>,
  tokyo: <>
    <path d="M430 330 660 150Q690 136 720 150L980 330Z" fill={f('mid')} /><path d="M604 194 660 150Q690 136 720 150L782 193Q752 210 736 190Q712 218 690 190Q660 216 644 192Q628 208 604 194Z" fill={f('snow')} />
    <Skyline from={420} to={1200} base={360} seed={8} tall={120} />
    <g transform="translate(976 372)"><path d="M-46 0Q-12-96-5-214H5Q12-96 46 0H32Q18-40 0-40T-32 0Z" fill={f('accent')} /><path d="M-26-62H26M-17-108H17M-10-150H10" stroke={f('light')} strokeWidth="5" /><rect x="-24" y="-84" width="48" height="13" rx="2" fill={f('wall')} /><rect x="-13" y="-162" width="26" height="9" rx="2" fill={f('wall')} /><path d="M0-214v-34" stroke={f('accent')} strokeWidth="4" /></g>
    <path d="M0 368Q520 346 1200 362V420H0Z" fill={f('near')} />
    {[620, 690, 1080, 1140].map((x, i) => <g key={x} transform={`translate(${x} ${378 + i % 2 * 8})`}><path d="M0 0v34" stroke={f('stone')} strokeWidth="6" /><circle r="25" fill={f('bloom')} /><circle cx="-16" cy="9" r="16" fill={f('bloom')} /><circle cx="17" cy="8" r="17" fill={f('bloom')} /></g>)}
  </>,
  taipei: <>
    <path d="M380 336Q560 214 690 262Q800 190 930 250Q1060 200 1200 262V420H380Z" fill={f('mid')} />
    <Skyline from={440} to={1200} base={360} seed={2} tall={84} />
    <g transform="translate(946 364)" fill={f('tower')}><rect x="-26" y="-60" width="52" height="60" />{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${-18 - (i % 1)} ${-60 - i * 17}h36l5-17h-46Z`} fill={f(i % 2 ? 'tower' : 'tower-2')} />)}<rect x="-10" y="-210" width="20" height="16" /><path d="M-3-210 0-258 3-210Z" /></g>
    <path d="M0 366Q500 344 1200 360V420H0Z" fill={f('near')} /><path d="M600 420Q720 368 850 396Q980 366 1200 392V420Z" fill={f('leaf')} />
  </>,
  coast: <>
    <path d="M360 330Q560 190 700 250Q820 176 960 250Q1080 206 1200 270V420H360Z" fill={f('mid')} />
    <Water y={318} />
    <path d="M700 420Q820 330 960 322T1200 296V420Z" fill={f('leaf')} /><path d="M800 420Q900 352 1200 334V352Q960 368 880 420Z" fill={f('stone')} /><path d="M842 420Q930 356 1200 343" fill="none" stroke={f('light')} strokeWidth="3" strokeDasharray="16 13" />
    <g transform="translate(1082 306)"><path d="M-15 0-9-84H9L15 0Z" fill={f('wall')} /><path d="M-13-28h26l1.5 14h-29ZM-10.5-64h21l1 14h-23Z" fill={f('accent')} /><rect x="-12" y="-94" width="24" height="10" fill={f('roof')} /><rect x="-8" y="-108" width="16" height="14" fill={f('light')} /><path d="M-11-108 0-122 11-108Z" fill={f('accent')} /></g>
    <g transform="translate(962 362) rotate(-12)"><rect x="-28" y="-21" width="56" height="20" rx="6" fill={f('accent')} /><path d="M-17-21-9-35H13L22-21Z" fill={f('light')} /><circle cx="-15" r="6" fill={f('roof')} /><circle cx="16" r="6" fill={f('roof')} /></g>
  </>,
};

export function Landscape({ scene, className = '' }: { scene: SceneKey; className?: string }) {
  return <svg className={`scene ${className}`} data-scene={scene} aria-hidden="true" focusable="false" viewBox="0 0 1200 420" preserveAspectRatio="xMaxYMax slice">
    <rect width="1200" height="420" className="scene-sky" />
    <rect y="150" width="1200" height="270" className="scene-haze" />
    <g className="scene-stars" fill={f('light')}>{Array.from({ length: 46 }, (_, i) => <circle key={i} cx={(i * 191) % 1200} cy={(i * 67) % 210} r={i % 7 ? 1.2 : 2.2} />)}</g>
    <g className="scene-aurora" fill="none" strokeLinecap="round"><path d="M-40 150Q220 20 480 110T1240 40" stroke={f('aurora')} strokeWidth="46" /><path d="M-40 196Q300 90 620 150T1240 96" stroke={f('aurora-2')} strokeWidth="26" /></g>
    <circle cx="690" cy="120" r="44" fill={f('sun')} />
    <g className="scene-clouds" fill={f('cloud')}><path d="M470 92q34-6 48-20 34-22 68 6 34-4 46 14Z" /><path d="M1002 74q26-4 36-16 30-18 56 6 28-2 38 10Z" /><path d="M250 150q22-3 32-13 24-14 46 5 22-2 30 8Z" /></g>
    <path d="M0 330 170 236 300 290 450 206 600 286 740 230 900 292 1060 214 1200 270V420H0Z" fill={f('far')} />
    <path d="M0 420V352Q180 300 380 340T760 350V420Z" fill={f('mid')} />
    {near[scene]}
  </svg>;
}
