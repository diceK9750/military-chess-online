import type { FieldTheme } from './events';
/** Theme affects visuals only: no board coordinates, pieces or rules. */
export const STAGE_DESIGN = {
  dawn: { grass:'#b8ac75',alternate:'#9ba36c',path:'#d4bc91',river:'#689a9e',frame:'#403123',soil:'#534532',sun:'#ffe1a6',sky:'#697777',hemi:'#e0be90',decor:'#7e8452',accent:'#d9ad67',art:'dawn.webp',landmark:'trees' },
  storm: { grass:'#809b87',alternate:'#6b8277',path:'#b0afa1',river:'#527b82',frame:'#34414b',soil:'#3b4948',sun:'#d8e6ed',sky:'#657b83',hemi:'#b0d1df',decor:'#82929a',accent:'#b7c9cf',art:'storm.webp',landmark:'bastions' },
  night: { grass:'#748d92',alternate:'#5f7886',path:'#b0b2ac',river:'#526d91',frame:'#242941',soil:'#263548',sun:'#a9c7ff',sky:'#25324f',hemi:'#a9c3e8',decor:'#546c8b',accent:'#b5c4e1',art:'night.webp',landmark:'beacons' },
} as const satisfies Record<FieldTheme,Record<string,string>>;
export type PiecePresentation='anime'|'sculpted';
export function readPiecePresentation():PiecePresentation {try{return localStorage.getItem('military-chess:piece-presentation')==='sculpted'?'sculpted':'anime';}catch{return 'anime';}}
export function stageArt(theme:FieldTheme){return `${import.meta.env.BASE_URL}cinematic/${STAGE_DESIGN[theme].art}`;}
