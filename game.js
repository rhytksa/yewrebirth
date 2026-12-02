const gameWidth = 320;
const gameHeight = 240;
const tileSize = 16;
const columns = gameWidth / tileSize;
const rows = gameHeight / tileSize;

async function createPointCursorPatterns(cursorBlob) {
  const bitmap = await createImageBitmap(cursorBlob);
  const sheet = document.createElement('canvas');
  sheet.width = bitmap.width;
  sheet.height = bitmap.height;
  const context = sheet.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  // These are the cross and magnifying glass frames of YEW's cursor sheet.
  const patterns = new Map();
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 3; column++) {
      const colors = context.getImageData(column * 24, row * 32, 24, 32).data;
      const white = [];
      const gaps = [];
      for (let y = 13; y < 30; y++) {
        for (let x = 3; x < 22; x++) {
          const i = (y * 24 + x) * 4;
          if (colors[i] === 255 && colors[i+1] === 255 && colors[i+2] === 255) white.push([x,y]);
          else if (colors[i] === 32 && colors[i+1] === 160 && colors[i+2] === 0) gaps.push([x,y]);
        }
      }
      if (white.length < 15) continue;
      const key = JSON.stringify(white);
      if (!patterns.has(key)) patterns.set(key, {white, gaps:gaps.filter((_, i) => i % 5 === 0)});
    }
  }
  return [...patterns.values()];
}

let frameWidth;
let frameHeight;
let pixelColumns;
let pixelRows;

function preparePointFrame({width,height}) {
  if (width === frameWidth && height === frameHeight) return;
  frameWidth = width;
  frameHeight = height;
  pixelColumns = Array.from({length:gameWidth}, (_, x) => 4 * Math.floor((x + .5) * width / gameWidth));
  pixelRows = Array.from({length:gameHeight}, (_, y) => 4 * width * Math.floor((y + .5) * height / gameHeight));
}

function cursorMatch(frame, patterns, left, top) {
  const {data} = frame;
  let best = 0;
  for (const {white,gaps} of patterns) {
    const [sampleX,sampleY] = white[0];
    const at = pixelRows[top + sampleY] + pixelColumns[left + sampleX];
    if (!Number.isFinite(at) || Math.min(data[at],data[at+1],data[at+2]) < 38) continue;
    const same = ([dx,dy]) => {
      const k = pixelRows[top + dy] + pixelColumns[left + dx];
      return Math.abs(data[k] - data[at]) <= 3 && Math.abs(data[k+1] - data[at+1]) <= 3 && Math.abs(data[k+2] - data[at+2]) <= 3;
    };
    if (!white.slice(0,6).every(same)) continue;
    const hits = white.filter(same).length;
    if (hits < white.length * .95) continue;
    const contrast = gaps.filter(point => !same(point)).length / gaps.length;
    if (contrast >= .75) best = Math.max(best,hits * contrast);
  }
  return best;
}

function findPointCursor(frame, patterns) {
  if (!frame?.width || !frame.height) return null;
  preparePointFrame(frame);
  let found;
  let best = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const score = cursorMatch(frame,patterns,x * tileSize - 4,y * tileSize - 16);
      if (score > best) {
        found = {x,y};
        best = score;
      }
    }
  }
  return found || null;
}

function movingFrom(frame, patterns, origin, direction) {
  const dir = pointDirections.find(item => item.code === direction);
  const left = origin.x * tileSize - 4;
  const top = origin.y * tileSize - 16;
  preparePointFrame(frame);
  for (let travel = 2; travel <= 3 * tileSize; travel++) {
    if (cursorMatch(frame,patterns,left + dir.x * travel,top + dir.y * travel)) return true;
  }
  return false;
}

function hasGameWindow(frame) {
  // The original message and choice windows draw a long, solid pale border.
  preparePointFrame(frame);
  const {data} = frame;
  for (let y = 0; y < gameHeight; y++) {
    const row = pixelRows[y];
    let run = 0;
    for (let x = 8; x < gameWidth - 8; x += 4) {
      const at = row + pixelColumns[x];
      if (data[at] > 165 && data[at+1] > 165 && data[at+2] > 165) {
        if (++run >= 67) return true;
      } else run = 0;
    }
  }
  return false;
}


// Locate the pale rectangular selection outline in the original 320x240 frame.
// Message text alone is not sufficient evidence of a selectable menu.
function findChoiceOutline(image) {
  if (!image?.width || !image.height) return null;
  preparePointFrame(image);
  const d=image.data;
  // The selection outline is pale lavender, unlike the blue window borders.
  const pale=(x,y)=>{
    const k=pixelRows[y]+pixelColumns[x], r=d[k],g=d[k+1],b=d[k+2];
    return r>=155 && g>=135 && b>=155 && r>=g-4 && b>=g-4 && Math.abs(r-b)<65;
  };
  const lines=[];
  for(let y=0;y<gameHeight;y++){
    let start=-1;
    for(let x=0;x<=gameWidth;x++){
      if(x<gameWidth && pale(x,y)){if(start<0)start=x;}
      else if(start>=0){if(x-start>=20)lines.push({y,left:start,right:x-1});start=-1;}
    }
  }
  let best=null;
  for(const a of lines)for(const b of lines){
    const h=b.y-a.y;
    if(h<8||h>30||Math.abs(a.left-b.left)>2||Math.abs(a.right-b.right)>2)continue;
    let l=0,rr=0;
    for(let y=a.y;y<=b.y;y++){
      if(pale(a.left,y)||pale(Math.min(a.left+1,319),y))l++;
      if(pale(a.right,y)||pale(Math.max(a.right-1,0),y))rr++;
    }
    if(l<(h+1)*.65||(a.right<318&&rr<(h+1)*.65))continue;
    const k=pixelRows[a.y]+pixelColumns[Math.floor((a.left+a.right)/2)];
    const lavender=d[k]+d[k+2]-2*d[k+1];
    const score=lavender*20+l+rr+Math.min(60,a.right-a.left);
    if(!best||score>best.score)best={left:a.left,right:a.right,top:a.y,bottom:b.y,score};
  }
  return best;
}

function saveSlotBands(image) {
  if(!image)return [];
  preparePointFrame(image);
  const d=image.data, lines=[];
  for(let y=0;y<gameHeight;y++){
    let n=0;
    for(let x=4;x<316;x+=4){
      const k=pixelRows[y]+pixelColumns[x];
      if(d[k]>160&&d[k+1]>180&&d[k+2]>180)n++;
    }
    if(n>=65){if(lines.length&&y-lines[lines.length-1].end<=3)lines[lines.length-1].end=y;else lines.push({start:y,end:y});}
  }
  const bands=[];
  for(let i=0;i+1<lines.length;i++){
    const top=lines[i].end+1,bottom=lines[i+1].start-1;
    if(bottom-top>=46&&bottom-top<=76)bands.push({top,bottom});
  }
  if(bands.length&&gameHeight-lines[lines.length-1].end>=24){
    const top=lines[lines.length-1].end+1;
    if(gameHeight-top<=76)bands.push({top,bottom:gameHeight-1});
  }
  return bands.length>=2?bands:[];
}

let choiceTimer;
function cancelChoiceTap(){clearTimeout(choiceTimer);choiceTimer=undefined;}
function tapChoice(x,y){
  const first=findChoiceOutline(frame);
  if(!first)return false;
  cancelChoiceTap();
  const bands=saveSlotBands(frame);
  const mid=r=>(r.top+r.bottom)/2;
  const bandAt=(v)=>bands.findIndex(b=>v>=b.top&&v<=b.bottom);
  const saveMode=bandAt(mid(first))>=0 && first.right-first.left<100;
  const targetBand=saveMode?bandAt(y):-1;
  if(saveMode?targetBand<0:(x<first.left||x>first.right))return true;
  const pitch=first.bottom-first.top+1;
  if(!saveMode&&(y<first.top-pitch*3||y>first.bottom+pitch*3))return true;
  const direction=(saveMode?targetBand<bandAt(mid(first)):y<first.top)?'ArrowUp':'ArrowDown';
  let attempts=0;
  function advance(r){
    if(saveMode?bandAt(mid(r))===targetBand:y>=r.top&&y<=r.bottom){pulseKey('Space');return;}
    if(++attempts>3)return;
    const above=saveMode?targetBand<bandAt(mid(r)):y<r.top;
    if(above!==(direction==='ArrowUp'))return;
    const version=frameVersion,deadline=performance.now()+750;
    pulseKey(direction,75);
    function observe(){
      if(performance.now()>deadline)return;
      const next=findChoiceOutline(frame);
      if(next&&frameVersion>version&&Math.abs(mid(next)-mid(r))>=8){
        const delta=mid(next)-mid(r);
        if((direction==='ArrowUp'?delta>0:delta<0)||Math.abs(delta)>(saveMode?80:pitch*1.65)||Math.abs(next.left-first.left)>3||Math.abs(next.right-first.right)>3)return;
        choiceTimer=setTimeout(()=>advance(next),90);
      }else choiceTimer=setTimeout(observe,35);
    }
    choiceTimer=setTimeout(observe,90);
  }
  advance(first);
  return true;
}

// Transparent dialogue windows have no long horizontal border. Detect the
// game's blue-white glyph clusters in the lower message area.
function hasDialogueText(image){
  if(!image)return false;
  preparePointFrame(image);
  const d=image.data;
  for(let top=116;top<225;top+=4){
    let bright=0,blue=0,groups=0,inGroup=false;
    for(let x=8;x<312;x++){
      let hit=false;
      for(let y=top;y<Math.min(top+16,240);y++){
        const k=pixelRows[y]+pixelColumns[x],r=d[k],g=d[k+1],b=d[k+2];
        if(r>115&&g>130&&b>150&&b>=r-5){bright++;hit=true;}
        if(b>105&&b-r>12&&g-r>4){blue++;hit=true;}
      }
      if(hit&&!inGroup)groups++;
      inGroup=hit;
    }
    if(bright>=12&&blue>=5&&groups>=3)return true;
  }
  return false;
}

const pointDirections = [
  {x:1,y:0,code:'ArrowRight'}, {x:-1,y:0,code:'ArrowLeft'},
  {x:0,y:1,code:'ArrowDown'}, {x:0,y:-1,code:'ArrowUp'},
];
const pointCell = ({x,y}) => y * columns + x;
const pointEdge = (cell, code) => `${pointCell(cell)}:${code}`;

function nextPointDirection(origin, target, blocked) {
  const queue = [{...origin, first:null}];
  const visited = new Set([pointCell(origin)]);
  for (let index = 0; index < queue.length; index++) {
    const cell = queue[index];
    for (const dir of pointDirections) {
      const next = {x:cell.x + dir.x, y:cell.y + dir.y, first:cell.first || dir.code};
      if (next.x < 0 || next.x >= columns || next.y < 0 || next.y >= rows) continue;
      if (visited.has(pointCell(next)) || blocked.has(pointEdge(cell,dir.code))) continue;
      if (pointCell(next) === pointCell(target)) return next.first;
      visited.add(pointCell(next));
      queue.push(next);
    }
  }
  return null;
}

function createPointInput({patterns, readFrame, readFrameVersion, holdKey, releaseKey}) {
  let journey;
  let timer;

  function releaseDirection() {
    if (!journey?.direction) return;
    releaseKey(journey.direction, false);
    journey.direction = null;
  }

  function cancel() {
    clearTimeout(timer);
    releaseDirection();
    if (journey?.confirming) releaseKey('Space', false);
    journey = null;
  }

  function step() {
    const frame = readFrame();
    const version = readFrameVersion();
    const now = performance.now();
    if (!journey || !frame || now > journey.deadline) return cancel();
    if (journey.confirming) {
      if (version !== journey.confirmVersion || now >= journey.confirmDeadline) return cancel();
      timer = setTimeout(step, 22);
      return;
    }
    if (hasGameWindow(frame) || hasDialogueText(frame)) return cancel();
    if (journey.direction) {
      const moved = movingFrom(frame,patterns,journey.previous,journey.direction);
      if (!moved && now - journey.sent < 420) {
        timer = setTimeout(step,22);
        return;
      }
      if (!moved) journey.blocked.add(pointEdge(journey.previous,journey.direction));
      releaseDirection();
      timer = setTimeout(step,105);
      return;
    }
    const cursor = findPointCursor(frame,patterns);
    if (!cursor) {
      journey.arrivalVersion = null;
      if (now - journey.lastSeen > 750) cancel();
      else timer = setTimeout(step,35);
      return;
    }
    journey.lastSeen = now;
    if (pointCell(cursor) === pointCell(journey.target)) {
      // The cursor can look aligned on its last animation frame. Wait for it
      // to settle before sending a single decision through the game's input.
      journey.arrivalVersion ??= version;
      if (version - journey.arrivalVersion >= 2) {
        journey.confirming = true;
        journey.confirmVersion = version;
        journey.confirmDeadline = now + 120;
        holdKey('Space');
      }
      timer = setTimeout(step, 22);
      return;
    }
    journey.arrivalVersion = null;
    const direction = nextPointDirection(cursor,journey.target,journey.blocked);
    if (!direction) return cancel();
    journey.previous = cursor;
    journey.direction = direction;
    journey.sent = now;
    holdKey(direction);
    timer = setTimeout(step,22);
  }

  return {
    cancel,
    tap(x,y) {
      const frame = readFrame();
      if (!frame || hasGameWindow(frame) || hasDialogueText(frame) || !findPointCursor(frame,patterns)) return false;
      const now = performance.now();
      journey = {
        target:{x:Math.min(columns - 1,Math.max(0,Math.floor(x / tileSize))), y:Math.min(rows - 1,Math.max(0,Math.floor(y / tileSize)))},
        blocked:new Set(),
        deadline:now + 10000,
        lastSeen:now,
      };
      step();
      return true;
    },
  };
}

// LCF stores fields as variable-length IDs followed by byte counts. Preserve
// the original map and append one input adapter that calls its move event.
function lcfInteger(reader) {
  let value = 0;
  for (let i = 0; i < 5 && reader.offset < reader.bytes.length; i++) {
    const byte = reader.bytes[reader.offset++];
    value = value * 128 + (byte & 127);
    if (byte < 128) return value;
  }
  throw new Error('Invalid LCF integer');
}

function lcfNumber(value) {
  const bytes = [value & 127];
  while (value >= 128) {
    value = Math.floor(value / 128);
    bytes.unshift((value & 127) | 128);
  }
  return bytes;
}

function lcfFields(reader) {
  const fields = new Map();
  for (let id = lcfInteger(reader); id; id = lcfInteger(reader)) {
    const size = lcfInteger(reader);
    const end = reader.offset + size;
    if (end > reader.bytes.length) throw new Error('Invalid LCF field size');
    fields.set(id,reader.bytes.subarray(reader.offset,end));
    reader.offset = end;
  }
  return fields;
}

function lcfObjects(bytes) {
  const reader = {bytes, offset:0};
  const count = lcfInteger(reader);
  return Array.from({length:count}, () => {
    const id = lcfInteger(reader);
    return [id,lcfFields(reader)];
  });
}

function lcfFieldNumber(fields,id) {
  const bytes = fields.get(id);
  return bytes ? lcfInteger({bytes,offset:0}) : 0;
}

function appendFields(output,fields) {
  for (const [id,bytes] of fields) {
    output.push(...lcfNumber(id),...lcfNumber(bytes.length));
    for (const byte of bytes) output.push(byte);
  }
  output.push(0);
}

function lcfArray(objects) {
  const output = lcfNumber(objects.length);
  for (const [id,fields] of objects) {
    output.push(...lcfNumber(id));
    appendFields(output,fields);
  }
  return output;
}


 // Only edit the string payload of Show Message and Message Continuation.
 // Keep event opcodes, parameters, branches, page conditions and switches intact.
const dialogueRules = 'b5b5b5a5c3bc:b5b5b4ebc3bc b6b3beeec6aeb8b0b0cd:b6b3beeeb6dfb8b020b0cd b2a8b8b2c1f7:b2a8b8b2c4a2 c0e1b0dcc0d6b4c2b4d9:c0e1b0dc20c0d6b4d9 c0e1b0dcc0d6:c0e1b0dc20c0d6 bfadb7c1c0d6:bfadb7c120c0d6 beb2b7afc1aec0d6:beb2b7afc1ae20c0d6 b5e9beeec0d6:b5e9beee20c0d6 b5c7beeec0d6:b5c7beee20c0d6 b0c9b7c1c0d6:b0c9b7c120c0d6 b2a8c1aec0d6:b2a8c1ae20c0d6 bab0b4d9b8a5b0c7:bab0b4d9b8a520b0c7 bec8bab8c0ceb4d9:bec820bab8c0ceb4d9 bef8b4c2b0cd:bef8b4c220b0cd c7cabfe4c7d1b0cd:c7cabfe4c7d120b0cd c0d2c0bab0cd:c0d2c0ba20b0cd c1d7c0bab0cd:c1d7c0ba20b0cd bfc0b4c2b0cdb0b0:bfc0b4c220b0cd20b0b0 b0a3b0cdb0b0:b0a320b0cd20b0b0 b0cdb0b0:b0cd20b0b0 b9abbdbcc0cf:b9abbdbc20c0cf b8bbc1bb:b8bb20c1bb bfd6c0ccb7a1:bfd620c0ccb7a1 bfd6c0fab7b1:bfd620c0fab7b1 b5c8b0c5:b5c820b0c5 b5c8b0c7:b5c820b0c7 beeeb5f0b0acbeee:beeeb5f020b0acbeee c7d2bcf6:c7d220bcf6 becbbcf6:becb20bcf6 c8b9b5e620c7cfbfb4bdc0b4cfb4d9:c8b9b5e6c7dfbdc0b4cfb4d9 c8b9b5e6c7cfbfb4bdc0b4cfb4d9:c8b9b5e6c7dfbdc0b4cfb4d9 bdc0b5e6c7cfbfb4bdc0b4cfb4d9:bdc0b5e6c7dfbdc0b4cfb4d9 b9b0b0c720c0d4b4cfb4d9:b9b0b0c7c0d4b4cfb4d9 baf1b9d0b9f8c8a320c0ceb0cd:baf1b9d0b9f8c8a3c0ce20b0cd b4a9b0a120c0ccb7b1c1fe:b4a9b0a120c0ccb7b120c1fe bfadbce820c0ccb4d9:bfadbce8c0ccb4d9 c0e1b0dcc1f820bcadb6f8:c0e1b1e420bcadb6f8 c0a2c1f6:bfd8c1f6 bcb6b5e6:bcb6b6e0 b3aac5b820b3c0b4cfb4d9:b3aac5b8b3c0b4cfb4d9 bcbcb0b3c0c7:bcbc20b0b3c0c7 bcbcb0b3b8a6:bcbc20b0b3b8a6 bfb9b8a6b5e9beee:bfb9b8a620b5e9beee b8eec0cf:b8e7c4a5 b0cd20b0b0bed6:b0cd20b0b0bec6 b8f0bdc020b0b0bed6:b8f0bdc020b0b0bec6 b3adb0fcbfa1bcad20b6b3beeec1f6b8e9:b3adb0a3bfa1bcad20b6b3beeec1f6b8e9 bec6b9ab20b0cdb5b5:bec6b9abb0cdb5b5 89e7:b5c6'.split(' ').map(pair=>pair.split(':').map(hex=>hex.match(/../g).map(v=>parseInt(v,16))));
function polishDialogueCommands(bytes){
  const reader={bytes,offset:0},output=[];
  let changed=false;
  while(reader.offset<bytes.length){
    const begin=reader.offset;
    const op=lcfInteger(reader);
    lcfInteger(reader);
    const lengthAt=reader.offset;
    const len=lcfInteger(reader),start=reader.offset,end=start+len;
    if(end>bytes.length)throw Error('Invalid message length');
    reader.offset=end;
    const count=lcfInteger(reader);
    for(let i=0;i<count;i++)lcfInteger(reader);
    if(op!==10110&&op!==20110){for(const b of bytes.subarray(begin,reader.offset))output.push(b);continue;}
    const edited=[];
    let modified=false;
    for(let i=start;i<end;){
      const rule=dialogueRules.find(([from])=>i+from.length<=end&&from.every((b,j)=>bytes[i+j]===b));
      if(rule){edited.push(...rule[1]);i+=rule[0].length;modified=true;}
      else {const width=bytes[i]>=128&&i+1<end?2:1;for(let j=0;j<width;j++)edited.push(bytes[i++]);}
    }
    if(!modified){for(const b of bytes.subarray(begin,reader.offset))output.push(b);continue;}
    changed=true;
    for(const b of bytes.subarray(begin,lengthAt))output.push(b);
    output.push(...lcfNumber(edited.length),...edited);
    for(const b of bytes.subarray(end,reader.offset))output.push(b);
  }
  return changed?Uint8Array.from(output):null;
}
function polishMapDialogue(buffer){
  const bytes=new Uint8Array(buffer),start=bytes[0]+1;
  const map=lcfFields({bytes,offset:start});
  if(!map.has(0x51))return buffer;
  const events=lcfObjects(map.get(0x51));let changed=false;
  for(const [,event] of events){
    if(!event.has(5))continue;
    const pages=lcfObjects(event.get(5));let pageChanged=false;
    for(const [,page] of pages){
      if(!page.has(0x34))continue;
      const edited=polishDialogueCommands(page.get(0x34));
      if(edited){page.set(0x34,edited);page.set(0x33,lcfNumber(edited.length));pageChanged=changed=true;}
    }
    if(pageChanged)event.set(5,lcfArray(pages));
  }
  if(!changed)return buffer;
  map.set(0x51,lcfArray(events));
  const output=Array.from(bytes.subarray(0,start));
  appendFields(output,map);
  return Uint8Array.from(output).buffer;
}

const eventTextDecoder = new TextDecoder('euc-kr');
const movePrompt = /^(?:어디로\s*이동|밖으로\s*나가시겠습니까|돌아가시겠습니까)/;
const shortcutVariable = 101; // The original database defines variables 1–100.

// Room menus are off-map events whose page asks where to go, offers a choice
// list and then transfers the player. Match that shape, so wording variants
// and maps with several pages are recognised instead of one fixed phrase.
function isMovePage(page) {
  const bytes = page.get(0x34);
  if (!bytes || lcfFieldNumber(page, 0x21) !== 0) return false;
  const reader = {bytes, offset:0};
  let prompt = false;
  let choice = false;
  let transfer = false;
  while (reader.offset < bytes.length) {
    const code = lcfInteger(reader);
    lcfInteger(reader); // Indentation.
    const size = lcfInteger(reader);
    const start = reader.offset;
    reader.offset += size;
    if (code === 10110 || code === 20110) {
      prompt ||= movePrompt.test(eventTextDecoder.decode(bytes.subarray(start,reader.offset)).trim());
    }
    choice ||= code === 10140;
    transfer ||= code === 10810;
    if (prompt && choice && transfer) return true;
    const parameters = lcfInteger(reader);
    for (let i = 0; i < parameters; i++) lcfInteger(reader);
  }
  return false;
}

function eventCommand(code,indent,parameters) {
  return [...lcfNumber(code),indent,0,parameters.length,...parameters.flatMap(lcfNumber)];
}

function makeShortcutPage(original,eventId,pageId) {
  const keys = [shortcutVariable,0,0,0,0,1,0,0,0,0,0,0,0,0];
  const commands = [
    ...eventCommand(11610,0,keys), // Poll the number keys without blocking normal input.
    ...eventCommand(12010,0,[1,shortcutVariable,0,14,0,0]), // 14 is the RPG Maker code for 4.
    ...eventCommand(12330,1,[1,eventId,pageId]),
    ...eventCommand(10,1,[]),
    ...eventCommand(22011,0,[]),
    0,0,0,0,
  ];
  const page = new Map();
  if (original.has(2)) page.set(2,original.get(2));
  page.set(0x21,[4]); // Parallel event.
  page.set(0x33,lcfNumber(commands.length));
  page.set(0x34,commands);
  return [pageId,page];
}

function addMoveShortcut(buffer) {
  const bytes = new Uint8Array(buffer);
  const start = bytes[0] + 1;
  const map = lcfFields({bytes,offset:start});
  if (!map.has(0x51)) return null;
  const events = lcfObjects(map.get(0x51));
  for (const [eventId,event] of events) {
    // The menu event sits off the map at x=0, on row 7 or 14.
    if (lcfFieldNumber(event,2) !== 0 || ![7,14].includes(lcfFieldNumber(event,3)) || !event.has(5)) continue;
    const pages = lcfObjects(event.get(5));
    if (!pages.length || !pages.every(([,page]) => isMovePage(page))) continue;
    const adapter = new Map([
      [1,[77,111,118,101,32,104,111,116,107,101,121]],
      [5,lcfArray(pages.map(([pageId,page]) => makeShortcutPage(page,eventId,pageId)))],
    ]);
    events.push([Math.max(...events.map(([id]) => id)) + 1,adapter]);
    map.set(0x51,lcfArray(events));
    const output = Array.from(bytes.subarray(0,start));
    appendFields(output,map);
    return Uint8Array.from(output).buffer;
  }
  return null;
}

const start = document.getElementById('start');
const message = document.getElementById('message');
const statusNode = document.getElementById('status');
const reset = document.getElementById('reset');
const canvas = document.getElementById('canvas');
const controls = document.getElementById('controls');
const moveShortcut = document.getElementById('move-shortcut');
const play = document.getElementById('app');
const landscapeZoom = document.getElementById('landscape-zoom');
const toggleControls = document.getElementById('toggle-controls');
const fullscreen = document.getElementById('fullscreen');
const playTools = document.getElementById('play-tools');
const gameId = 'yew-rebirth';
const allowedAsset = /\.(?:png|bmp|xyz|wav|ogg|mp3|mid|midi|lmu|ttf|bdf|fon|sf2)$/i;
let gameFiles = new Map();
let originalSaves = new Map();
let indexBytes;
let player;
let audio;
let gameReady = false;
let frame;
let frameVersion = 0;
let pointInput;
let runtimePromise;
let hasMoveMenu = false;
const moveMenuMaps = new Set();

async function loadZip(bytes, dialogueUpdate) {
  const legacyNames = new TextDecoder('euc-kr');
  const zip = await JSZip.loadAsync(bytes, {
    decodeFileName: bytes => legacyNames.decode(bytes)
  });
  const archives = zip.file(/(^|\/)rpg_rt\.ldb$/i);
  const archive = archives.find(entry => {
    const directory = entry.name.slice(0, entry.name.lastIndexOf('/') + 1).toLowerCase();
    return Object.values(zip.files).some(item => item.name.toLowerCase() === directory + 'rpg_rt.lmt');
  });
  if (!archive) throw new Error('ZIP에서 RPG_RT.ldb와 RPG_RT.lmt를 찾을 수 없습니다.');
  const directory = archive.name.slice(0, archive.name.lastIndexOf('/') + 1);
  const selected = new Map();
  const saveEntries = [];
  const assetIndex = Object.create(null);
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.startsWith(directory) || entry.unsafeOriginalName !== entry.name) continue;
    const name = entry.name.slice(directory.length);
    const saveSlot = /^save(\d{2})\.lsd$/i.exec(name);
    if (saveSlot) {
      saveEntries.push([`Save${saveSlot[1]}.lsd`, entry]);
      continue;
    }
    if (!allowedAsset.test(name) && !/^rpg_rt\.(?:ini|ldb|lmt)$/i.test(name)) continue;
    const folded = name.toLowerCase();
    if (!selected.has(folded)) selected.set(folded, entry);
    const key = name.includes('/') ? folded.slice(0, folded.lastIndexOf('.')) : folded;
    if (!(key in assetIndex)) assetIndex[key] = name;
  }
  if (![...selected.keys()].some(name => /^map\d+\.lmu$/.test(name))) {
    throw new Error('ZIP에서 맵 파일을 찾을 수 없습니다.');
  }
  for (const entry of dialogueUpdate.file(/^(?:map\d+\.lmu|rpg_rt\.ldb)$/i)) {
    const key = entry.name.toLowerCase();
    if (selected.has(key)) selected.set(key, entry);
  }
  originalSaves = new Map(await Promise.all(saveEntries.map(async ([name, entry]) => [name, await entry.async('uint8array')])));
  gameFiles = selected;
  indexBytes = new TextEncoder().encode(JSON.stringify(assetIndex)).buffer;
}

async function fetchGameData(filename) {
  const response = await fetch(`./game-data/${filename}`, {credentials:'same-origin'});
  if (!response.ok) throw new Error(`Could not load ${filename}: ${response.status}`);
  return response;
}

function loadRuntime() {
  runtimePromise ??= fetchGameData('easyrpg-bundle.bin').then(async response => {
    // The original standalone build contains the vendor scripts and WASM.
    // Parse it in an inert template and load only those three blocks.
    const bundle = document.createElement('template');
    bundle.innerHTML = await response.text();
    const wasm = bundle.content.querySelector('#player-binary');
    const zipScript = wasm?.previousElementSibling;
    const playerScript = wasm?.nextElementSibling;
    if (zipScript?.tagName !== 'SCRIPT' || playerScript?.tagName !== 'SCRIPT') {
      throw new Error('EasyRPG runtime is incomplete');
    }
    // The bundled frame observer runs on SDL's 2D blit path, so WebGL
    // devices also need the software renderer to support point navigation.
    const playerSource = playerScript.textContent.replace('var ENV={};', 'var ENV={SDL_RENDER_DRIVER:"software"};');
    for (const source of [zipScript.textContent, playerSource]) {
      const script = document.createElement('script');
      script.text = source;
      document.head.append(script);
    }
    return decodeEmbedded(wasm.textContent.trim());
  }).catch(error => {
    runtimePromise = null;
    throw error;
  });
  return runtimePromise;
}

async function loadBundledGame() {
  const [wasm, first, second, update] = await Promise.all([
    loadRuntime(),
    ...['yew-01.bin', 'yew-02.bin', 'dialogue-update.zip'].map(async filename =>
      (await fetchGameData(filename)).arrayBuffer()),
  ]);
  await loadZip(await new Blob([first, second]).arrayBuffer(), await JSZip.loadAsync(update));
  return wasm;
}

// EasyRPG's async asset loader uses an XMLHttpRequest-shaped interface.
// Serve the game's files directly from the bundled archive.
class GameRequest {
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  send() {
    Promise.resolve().then(() => this.respond()).catch(error => {
      console.error('Game asset load failed', error);
      this.status = 0;
      this.onerror?.();
    });
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  async respond() {
    const decoded = decodeURIComponent(this.url);
    const prefix = `games/${gameId}/`;
    const from = decoded.lastIndexOf(prefix);
    const path = from < 0 ? '' : decoded.slice(from + prefix.length).replace(/^(?:\.\/)+/, '').toLowerCase();
    let result;
    if (this.method === 'GET' && path === 'index.json') result = indexBytes;
    else if (this.method === 'GET') result = await gameFiles.get(path)?.async('arraybuffer');
    if (this.aborted) return;
    if (result && path.endsWith('.lmu')) {
      cancelChoiceTap(); pointInput?.cancel();
      let adapted;
      try {
        result = polishMapDialogue(result);
        adapted = addMoveShortcut(result);
      } catch (error) {
        console.warn('Could not add the move shortcut on this map',error);
      }
      if (adapted) moveMenuMaps.add(path);
      result = adapted || result;
    }
    this.status = result ? 200 : 404;
    this.response = result || null;
    this.onload?.();
    if (path === 'rpg_rt.lmt' && result) {
      statusNode.hidden = true;
      gameReady = true;
    }
  }
}

async function startGame() {
  start.disabled = true;
  message.textContent = '게임 데이터를 불러오는 중입니다…';
  message.hidden = false;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio && !audio) {
    try {
      audio = new Audio({latencyHint:'interactive'});
    } catch (error) {
      console.warn('Game audio initialization failed', error);
    }
  }
  audio?.resume().catch(console.warn);
  let wasmBinary;
  try {
    wasmBinary = await loadBundledGame();
  } catch (error) {
    console.error(error);
    message.textContent = '게임 데이터를 열 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.';
    start.textContent = '다시 시도';
    start.disabled = false;
    return;
  }
  document.getElementById('intro').hidden = true;
  document.getElementById('play').hidden = false;
  play.dataset.state = 'playing';
  playTools.hidden = false;
  statusNode.hidden = false;
  try {
    player = await createEasyRpgPlayer({
      game: gameId,
      wasmBinary,
      assetRequest: GameRequest,
      observeFrame: image => {
        frame = image;
        frameVersion++;
      },
      gameLog: message => {
        const map = /^Loaded Map (Map\d+\.lmu)$/i.exec(message);
        if (!map) return;
        cancelChoiceTap(); pointInput?.cancel();
        hasMoveMenu = moveMenuMaps.has(map[1].toLowerCase());
        moveShortcut.disabled = !hasMoveMenu;
      },
      audioContext: audio,
      gameArguments: ['--encoding', '949', '--engine', 'rpg2k3v105'],
      restoreSaves: restoreOriginalSaves,
      playerStatus: value => {
        if (gameReady) return;
        statusNode.textContent = value ? '게임을 불러오는 중입니다…' : '';
        statusNode.hidden = !value;
      }
    });
    player.initApi();
    const cursor = gameFiles.get('charset/커서.png');
    if (cursor) {
      cursor.async('blob').then(createPointCursorPatterns).then(patterns => {
        pointInput = createPointInput({
          patterns, readFrame:() => frame, readFrameVersion:() => frameVersion, holdKey, releaseKey,
        });
      }).catch(error => console.warn('Point input unavailable', error));
    }
    canvas.focus({preventScroll: true});
  } catch (error) {
    console.error(error);
    statusNode.textContent = '게임을 시작할 수 없습니다. 최신 Safari 또는 Chrome에서 다시 열어 주세요.';
    statusNode.hidden = false;
  }
}

function restoreOriginalSaves(fs, canPersist) {
  // Remove only unchanged distribution saves, never a user's own save.
  const marker = 'Save/.bundled-saves-removed-v1';
  if (!fs.analyzePath(marker).exists) {
    for (const [name, bytes] of originalSaves) {
      const path = 'Save/' + name;
      if (!fs.analyzePath(path).exists) continue;
      const current = fs.readFile(path);
      if (current.length === bytes.length && current.every((v,i)=>v===bytes[i])) fs.unlink(path);
    }
    fs.writeFile(marker, '1');
  }
  // Independent synchronous browser backup: survives a missed IDBFS flush.
  const key = 'yew-rebirth:saves:v1:';
  const valid = /^Save\d{2}\.lsd$/i;
  const seen = new Map();
  let storage;
  try { storage = window.localStorage; } catch (error) { console.warn(error); }
  function encode(bytes) {
    let binary = '';
    for (let i=0;i<bytes.length;i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  }
  if (storage) {
    try {
      for (let i=0;i<storage.length;i++) {
        const k=storage.key(i);
        if (!k?.startsWith(key)) continue;
        const name=k.slice(key.length);
        if (!valid.test(name)) continue;
        const encoded=storage.getItem(k);
        if (!encoded) continue;
        const bytes=decodeEmbedded(encoded);
        if (!bytes.length) continue;
        const path='Save/'+name;
        fs.writeFile(path,bytes);
        seen.set(name,encoded);
      }
    } catch(error) { console.warn('Save backup restore failed',error); }
  }
  let syncing=false, pending=false;
  function sync() {
    if (!canPersist) return;
    pending=true;
    if (syncing) return;
    syncing=true; pending=false;
    try {
      fs.syncfs(false,error=>{
        syncing=false;
        if(error) console.warn('Save sync failed',error);
        if(pending) sync();
      });
    } catch(error) { syncing=false; console.warn(error); }
  }
  function backup() {
    let changed=false;
    try {
      for(const name of fs.readdir('Save')) {
        if(!valid.test(name)) continue;
        const bytes=fs.readFile('Save/'+name);
        if(!bytes.length) continue;
        const encoded=encode(bytes);
        if(seen.get(name)===encoded) continue;
        if(storage) {
          try { storage.setItem(key+name,encoded); }
          catch(error) { console.warn('Local save backup failed',error); }
        }
        seen.set(name,encoded);
        changed=true;
      }
    } catch(error) { console.warn('Save scan failed',error); }
    if(changed) sync();
  }
  // Close/rename are called after a save file has been written.
  for(const method of ['close','rename']) {
    if(typeof fs[method]!=='function') continue;
    const original=fs[method];
    fs[method]=function(...args) {
      const relevant=args.some(arg=>valid.test(String(typeof arg==='string'?arg:arg?.path||'').split('/').pop()));
      const result=original.apply(this,args);
      if(relevant) backup();
      return result;
    };
  }
  backup();
  sync();
  window.setInterval(backup,1000);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) backup();});
  window.addEventListener('pagehide',backup);
  if(navigator.storage?.persist) navigator.storage.persist().catch(()=>{});
}

function decodeEmbedded(data) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(data);
  const decoded = atob(data);
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

start.addEventListener('click', startGame);
reset.addEventListener('click', () => location.reload());
landscapeZoom.addEventListener('click', () => {
  const zoom = play.dataset.zoom !== 'true';
  play.dataset.zoom = String(zoom);
  landscapeZoom.setAttribute('aria-pressed', String(zoom));
  landscapeZoom.textContent = zoom ? '원본 보기' : '가로 확대';
  canvas.focus({preventScroll:true});
});

toggleControls.addEventListener('click', () => {
  controls.hidden = !controls.hidden;
  toggleControls.setAttribute('aria-expanded', String(!controls.hidden));
  toggleControls.textContent = controls.hidden ? '조작 버튼 표시' : '조작 버튼 숨기기';
  canvas.focus({preventScroll:true});
});

if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
  fullscreen.hidden = false;
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      console.warn('Fullscreen is unavailable', error);
      fullscreen.hidden = true;
    }
    canvas.focus({preventScroll:true});
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement ? '전체 화면 닫기' : '전체 화면';
  });
}
function openMoveMenu() {
  if (!gameReady || !hasMoveMenu) return;
  cancelChoiceTap(); pointInput?.cancel();
  focusGame();
  pulseKey('Digit4',180);
}

moveShortcut.addEventListener('click',openMoveMenu);
window.addEventListener('keydown', event => {
  if (event.isTrusted) { cancelChoiceTap(); pointInput?.cancel(); }
  if (player && event.code === 'KeyM' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    openMoveMenu();
  }
  if (player && ['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code)) event.preventDefault();
});

const keyboardKeys = { Space:' ', Digit1:'1', Digit2:'2', Digit3:'3', Digit4:'4', NumpadAdd:'+', NumpadSubtract:'-' };
const contacts = new Map();
const held = new Map();

function keyEvent(type, code) {
  canvas.dispatchEvent(new KeyboardEvent(type, {
    bubbles:true, code, key:keyboardKeys[code] || code,
    location:code.startsWith('Numpad') ? 3 : 0
  }));
}

function holdKey(code) {
  const state = held.get(code);
  if (state) {
    clearTimeout(state.timer);
    state.count++;
  } else {
    held.set(code, {count:1, downAt:performance.now()});
    keyEvent('keydown', code);
  }
}

function releaseKey(code, allowTap, duration = 75) {
  const state = held.get(code);
  if (!state || --state.count > 0) return;
  const finish = () => {
    keyEvent('keyup', code);
    held.delete(code);
  };
  const delay = duration - (performance.now() - state.downAt);
  if (allowTap && delay > 0) state.timer = setTimeout(finish, delay);
  else finish();
}

function pulseKey(code, duration = 75) {
  holdKey(code);
  releaseKey(code, true, duration);
}

function press(contact, button) {
  if (contact.button === button) return;
  release(contact, false);
  contact.button = button;
  if (!button) return;
  holdKey(button.dataset.code);
  button.classList.add('active');
}

function release(contact, allowTap) {
  const button = contact.button;
  if (!button) return;
  contact.button = null;
  releaseKey(button.dataset.code, allowTap);
  if (!held.get(button.dataset.code)?.count) button.classList.remove('active');
}

function focusGame() {
  canvas.focus({preventScroll:true});
  if (audio?.state === 'suspended' || audio?.state === 'interrupted') audio.resume().catch(console.warn);
}

// A drag holds a direction relative to where the pointer first touched the screen.
let gesture;
const dragThreshold = 13;
const longPressDelay = 500;

canvas.addEventListener('pointerdown', event => {
  if (!gameReady || event.button !== 0 || gesture) return;
  event.preventDefault();
  cancelChoiceTap(); pointInput?.cancel();
  focusGame();
  canvas.setPointerCapture(event.pointerId);
  gesture = {id:event.pointerId, x:event.clientX, y:event.clientY, direction:null, dragged:false};
  gesture.timer = setTimeout(() => {
    gesture.cancelled = true;
    pulseKey('Escape');
  }, longPressDelay);
});

canvas.addEventListener('pointermove', event => {
  if (gesture?.id !== event.pointerId || gesture.cancelled) return;
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  const threshold = gesture.direction ? dragThreshold / 2 : dragThreshold;
  const direction = distance < threshold ? null
    : horizontal ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft')
    : (dy > 0 ? 'ArrowDown' : 'ArrowUp');
  if (direction === gesture.direction) return;
  if (gesture.direction) releaseKey(gesture.direction, true);
  gesture.direction = direction;
  if (direction) {
    clearTimeout(gesture.timer);
    gesture.dragged = true;
    holdKey(direction);
  }
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, event => {
    if (gesture?.id !== event.pointerId) return;
    clearTimeout(gesture.timer);
    if (gesture.direction) releaseKey(gesture.direction, type === 'pointerup');
    if (type === 'pointerup' && !gesture.dragged && !gesture.cancelled) {
      const bounds = canvas.getBoundingClientRect();
      const scale = Math.min(bounds.width / gameWidth, bounds.height / gameHeight);
      const x = (event.clientX - bounds.left - (bounds.width-gameWidth*scale)/2)/scale;
      const y = (event.clientY - bounds.top - (bounds.height-gameHeight*scale)/2)/scale;
      if (tapChoice(x,y)) { gesture = null; return; }
      if (frame && (hasGameWindow(frame) || hasDialogueText(frame))) { pulseKey('Space'); gesture = null; return; }
      const moved = pointInput?.tap(x, y);
      if (!moved) pulseKey('Space');
    }
    gesture = null;
  });
}

canvas.addEventListener('contextmenu', event => event.preventDefault());

controls.addEventListener('pointerdown', event => {
  const button = event.target.closest('button[data-code]');
  if (!button || event.button !== 0) return;
  event.preventDefault();
  cancelChoiceTap(); pointInput?.cancel();
  focusGame();
  const contact = {button:null, directions:button.closest('.dpad')};
  contacts.set(event.pointerId, contact);
  controls.setPointerCapture(event.pointerId);
  press(contact, button);
});

controls.addEventListener('pointermove', event => {
  const contact = contacts.get(event.pointerId);
  if (!contact?.directions) return;
  const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('button[data-code]');
  press(contact, button && contact.directions.contains(button) ? button : null);
});

for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  controls.addEventListener(type, event => {
    const contact = contacts.get(event.pointerId);
    if (!contact) return;
    contacts.delete(event.pointerId);
    release(contact, type === 'pointerup');
  });
}

window.addEventListener('blur', () => {
  for (const [code, state] of held) {
    clearTimeout(state.timer);
    keyEvent('keyup', code);
  }
  held.clear();
  contacts.clear();
  cancelChoiceTap(); pointInput?.cancel();
  if (gesture) clearTimeout(gesture.timer);
  gesture = null;
  controls.querySelectorAll('.active').forEach(button => button.classList.remove('active'));
});

controls.addEventListener('click', event => {
  const button = event.target.closest('button[data-code]');
  if (!button || event.detail !== 0 || event.pointerType) return;
  const contact = {button:null};
  press(contact, button);
  release(contact, true);
});
