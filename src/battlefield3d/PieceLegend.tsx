import {PIECE_TYPES} from '../game/pieces';
import {Portrait} from '../ui/FieldGuide';
import {PieceFace} from '../ui/PieceFace';
import {identity} from './identity';
import {officerLook} from './regalia';
const hints={
  general:'たすきと金の飾緒',lieutenantGeneral:'厚い肩章・白手袋の指示',majorGeneral:'短い飾緒・胸元に手',
  colonel:'高く掲げる剣',lieutenantColonel:'白い手袋で遠くを指す',major:'斜めの革帯と短い指示',
  captain:'革の腰袋・前に構えた剣',lieutenant:'斜めの帯と腰の剣',secondLieutenant:'直立・胸の縦帯',
  aircraft:'広い翼とプロペラ',tank:'低い車体と履帯',engineer:'工具とシャベル',cavalry:'馬と騎手',
  spy:'笠と黒い覆面',mine:'円形の金属盤',flag:'紺地に金の房'
} as const;
const families = {
  3: {label:'将官', color:'金色', mark:'⬡'},
  2: {label:'佐官', color:'銀色', mark:'●'},
  1: {label:'尉官', color:'水色', mark:'■'},
} as const;

export function PieceLegend() {
  return <div className="piece-legend" role="list" aria-label="駒の種類と見分け方">
    {PIECE_TYPES.map(type => {
      // These are public reference pieces; use the renderers' shared rank mapping.
      const {rank} = identity({type, unknown:false, owner:1, position:'HQ-P1'});
      const {family, tier, accent} = officerLook(rank);
      const insignia = family ? families[family as keyof typeof families] : null;
      return <div className="piece-legend-entry" role="listitem" key={type}>
        <Portrait type={type}/><strong><PieceFace type={type}/></strong>
        {insignia && <span className={`piece-legend-insignia piece-legend-insignia--${accent}`} role="img" aria-label={`${insignia.label}・${insignia.color}の印${tier}個`}>
          <span className="piece-legend-marks" aria-hidden="true">{insignia.mark.repeat(tier)}</span>
          <span aria-hidden="true">{insignia.label}・印{tier}個</span>
        </span>}
        <span className="piece-legend-hint">{hints[type]}</span>
      </div>;
    })}
  </div>;
}
