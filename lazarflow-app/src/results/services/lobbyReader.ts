import alphabet from '../../../assets/lobbyOcr/chars.json';
import { decodeCard, tensor, type Pixels, type Inference } from './scorecardReader';

export type LobbySlot = { team_number: number; players: string[]; url: string };
type Rect = { left: number; top: number; right: number; bottom: number };
const { round, min, max } = Math;

function brightness(p: Pixels, x: number, y: number) {
  const k = (y*p.width+x)*p.channels;
  return p.channels < 3 ? p.data[k] : max(p.data[k],p.data[k+1],p.data[k+2]);
}

function region(p:Pixels,map:Float32Array,slot:number): Rect | undefined {
  const {width:w,height:h}=p;
  let x0=384,y0=160,x1=-1,y1=-1,n=0;
  for(let y=slot?40*slot-39:58;y<(slot?40*slot-1:102);y++)
    for(let x=slot?96:1;x<(slot?302:37);x++) if(map[y*384+x]>.25){
      n++; x0=min(x,x0);x1=max(x,x1);y0=min(y,y0);y1=max(y,y1);
    }
  if(n<6 && slot) return;
  // Slot numbers can be too small for DB. Check the fixed left cell too.
  const d=.35*(y1-y0+1);
  const l=n<6?round(.01*w):max(0,round((x0-d)*w/384)-round(.03*w));
  const r=n<6?round(.097*w):min(w,round((x1+1+d)*w/384)+round(.03*w));
  const t=n<6?round(.36*h):max(0,round((y0-d)*h/160)-round(.05*h));
  const b=n<6?round(.64*h):min(h,round((y1+1+d)*h/160)+round(.05*h));
  const hist=new Int32Array(256);
  for(let y=t;y<b;y++) for(let x=l;x<r;x++) hist[brightness(p,x,y)]++;
  let median=0,half=(b-t)*(r-l)/2;
  while(median<255 && (half-=hist[median])>=0) median++;
  const threshold=max(77,median+27);
  let banner=false;
  if(slot===4 && l<.42*w){
    let sum=0,count=0;
    for(let y=round(h*.9);y<h;y++) for(let x=round(w*.24);x<round(w*.33);x++){
      sum+=brightness(p,x,y);count++;
    }
    banner=sum>90*count;
  }
  x0=r;y0=b;x1=-1;y1=-1;n=0;
  for(let y=t;y<b;y++) for(let x=l;x<r;x++){
    if(banner && y>=round(h*.825) && x<round(w*.42)) continue;
    if(brightness(p,x,y)<=threshold) continue;
    n++;x0=min(x0,x);x1=max(x1,x);y0=min(y0,y);y1=max(y1,y);
  }
  if(n<6)return;
  const pad=max(2,round(h*.013));
  return {left:max(0,x0-pad),top:max(0,y0-pad),right:min(w,x1+1+pad),bottom:min(h,y1+1+pad)};
}

export function decodeName(scores:Float32Array) {
  if(scores.length!==40*alphabet.length) throw Error('Unexpected lobby recognizer output');
  let text='',last=-1;
  for(let i=0;i<scores.length;i+=alphabet.length){
    let best=0;
    for(let c=1;c<alphabet.length;c++) if(scores[i+c]>scores[i+best])best=c;
    if(best && best!==last) text+=alphabet[best];
    last=best;
  }
  return text.trim();
}

export async function readLobbyCard(bytes: Uint8Array, url: string, infer: Inference): Promise<LobbySlot | undefined> {
  const card = decodeCard(bytes);
  if (card.width < 96 || card.height < 40) throw Error('Invalid lobby card');
  const map = await infer('detector', tensor(card, 160, 384, 384), 160, 384);
  if (map.length !== 384 * 160) throw Error('Unexpected lobby detector output');

  // Row zero is the printed team number. Keep gaps in the four player rows.
  const text = ['', '', '', '', ''];
  for (let row = 0; row <= 4; row++) {
    const rect = region(card, map, row);
    if (!rect) continue;
    const width = min(320, round(48 * (rect.right - rect.left) / (rect.bottom - rect.top)));
    text[row] = decodeName(await infer('recognizer', tensor(card, 48, 320, width, rect), 48, 320));
  }
  if (!/^[1-9][0-9]?$/.test(text[0])) return;
  return { team_number: Number(text[0]), players: text.slice(1), url };
}
