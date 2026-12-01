/**
 * Store kit capture: covers (designed, title only), screenshots and gameplay videos
 * recorded from the real game. Needs a build served by `vite preview` on :4173.
 *   node scripts/capture-store.ts
 */
import { chromium, type Page, type BrowserContext } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const URL = process.env.STORE_URL ?? 'http://localhost:4173/';
const OUT = 'store';
mkdirSync(`${OUT}/covers`, { recursive: true });
mkdirSync(`${OUT}/screenshots`, { recursive: true });
mkdirSync(`${OUT}/video`, { recursive: true });

type PT = {
  __pt: {
    setSpeed(n: number): void;
    startLevel(n: number): Promise<void>;
    bestMove(): { kind: 'file' | 'dock'; index: number } | null;
    session(): { renderer: { L: { files: { x: number; y: number }[]; docks: { x: number; y: number }[] } }; game: { status: string } } | null;
    app(): { save: Record<string, unknown> & { unlocked: number; coins: number; done: Record<string, number>; album: string[]; seen: string[]; boosterGifts: string[] }; store: { save(x: unknown): void } };
  };
};

// ------------------------------------------------------------------ covers

const images = JSON.parse(readFileSync('src/content/images.json', 'utf8')) as {
  images: { key: string; sizes: Record<string, { w: number; h: number; p: string[]; c: string }> }[];
};
const pic = (key: string, size: string) => images.images.find((i) => i.key === key)!.sizes[size];
const fontPath = readdirSync('node_modules/@fontsource-variable/fredoka/files').find((f) => f.includes('latin-wght-normal'))!;
const font = readFileSync(`node_modules/@fontsource-variable/fredoka/files/${fontPath}`).toString('base64');

function coverHtml(w: number, h: number): string {
  const data = { strawberry: pic('strawberry', '24'), cat: pic('cat-face', '20'), rocket: pic('rocket', '20') };
  return `<!doctype html><html><head><style>
  @font-face{font-family:F;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:300 700}
  html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
  </style></head><body><canvas id=c width=${w} height=${h}></canvas><script>
  const W=${w},H=${h},D=${JSON.stringify(data)};
  const c=document.getElementById('c').getContext('2d');
  function rr(x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
  function mix(a,b,t){const p=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));const A=p(a),B=p(b);return 'rgb('+A.map((v,i)=>Math.round(v+(B[i]-v)*t)).join(',')+')';}
  function shade(a,t){return mix(a,t>0?'#ffffff':'#000000',Math.abs(t));}
  const g=c.createRadialGradient(W*.5,H*.35,10,W*.5,H*.5,Math.max(W,H)*.75);g.addColorStop(0,'#fff8ea');g.addColorStop(.6,'#ffe4bd');g.addColorStop(1,'#ffc98f');c.fillStyle=g;c.fillRect(0,0,W,H);
  const blobs=['#ff6b6b','#ffc93c','#4cc38a','#3fa7f5','#8f7cf0','#ff7aa8'];
  for(let i=0;i<18;i++){c.globalAlpha=.16;c.fillStyle=blobs[i%6];c.beginPath();c.arc((i*397)%W,(i*211+H*.1)%H,20+(i*13)%60,0,7);c.fill();}
  c.globalAlpha=1;
  function picture(im,cx,cy,cell,progress){
    const ox=cx-im.w*cell/2, oy=cy-im.h*cell/2;
    // board
    const m=cell*2.4;
    c.save();c.shadowColor='rgba(90,50,20,.25)';c.shadowBlur=cell*3;c.shadowOffsetY=cell;c.fillStyle='#fffaf1';rr(ox-m,oy-m,im.w*cell+m*2,im.h*cell+m*2,cell*1.6);c.fill();c.restore();
    // rails
    const ro=cell*1.2;
    c.strokeStyle='#c99a6b';c.lineWidth=cell*.35;
    for(let k=0;k<(im.w+im.h)*4;k++){}
    c.strokeStyle='#8a7f78';c.lineWidth=Math.max(2,cell*.18);
    for(const o of [-cell*.3,cell*.3]){rr(ox-ro+o,oy-ro+o,im.w*cell+(ro-o)*2,im.h*cell+(ro-o)*2,cell*1.2);c.stroke();}
    for(let i=0;i<im.c.length;i++){const ch=im.c[i];if(ch==='.')continue;const col=im.p[ch.charCodeAt(0)-97];const x=ox+(i%im.w)*cell,y=oy+Math.floor(i/im.w)*cell;
      const done=((i%im.w)+Math.floor(i/im.w)*0.8)/(im.w+im.h*0.8)<progress;
      if(done){c.fillStyle=col;rr(x+cell*.04,y+cell*.04,cell*.92,cell*.92,cell*.24);c.fill();c.fillStyle='rgba(255,255,255,.28)';rr(x+cell*.14,y+cell*.12,cell*.46,cell*.16,cell*.08);c.fill();c.fillStyle='rgba(0,0,0,.1)';rr(x+cell*.04,y+cell*.7,cell*.92,cell*.26,cell*.2);c.fill();}
      else{c.fillStyle=mix(col,'#fffaf1',.56);rr(x+cell*.1,y+cell*.1,cell*.8,cell*.8,cell*.24);c.fill();}
    }
    return {ox,oy,ro};
  }
  function wagon(x,y,s,col,n){c.save();c.translate(x,y);
    c.fillStyle='rgba(60,40,30,.2)';c.beginPath();c.ellipse(0,s*.42,s*.48,s*.1,0,0,7);c.fill();
    c.fillStyle='#4a3f3a';for(const wx of[-s*.28,s*.28]){c.beginPath();c.arc(wx,s*.3,s*.12,0,7);c.fill();}
    const h=s*.7;c.beginPath();c.moveTo(-s*.52,-h*.45);c.lineTo(s*.52,-h*.45);c.lineTo(s*.42,h*.35);c.lineTo(-s*.42,h*.35);c.closePath();
    const gg=c.createLinearGradient(0,-h*.45,0,h*.35);gg.addColorStop(0,shade(col,.25));gg.addColorStop(1,shade(col,-.12));c.fillStyle=gg;c.fill();c.lineWidth=s*.05;c.strokeStyle=shade(col,-.5);c.stroke();
    c.fillStyle=shade(col,.35);rr(-s*.46,-h*.43,s*.92,h*.16,h*.08);c.fill();
    c.font='700 '+s*.42+'px F';c.textAlign='center';c.textBaseline='middle';c.lineWidth=s*.09;c.strokeStyle='rgba(40,25,20,.5)';c.strokeText(n,0,-h*.02);c.fillStyle='#fff';c.fillText(n,0,-h*.02);c.restore();}
  function title(x,y,size){const t='Paint Train';const cols=['#ff6b6b','#ff9f43','#ffc93c','#4cc38a','#3fa7f5','#8f7cf0','#ff7aa8'];
    c.font='700 '+size+'px F';c.textBaseline='middle';let tw=c.measureText(t).width;let cx=x-tw/2;
    for(let i=0;i<t.length;i++){const ch=t[i];const w=c.measureText(ch).width;if(ch!==' '){c.save();c.translate(cx+w/2,y+Math.sin(i*1.3)*size*.04);c.rotate(Math.sin(i*2.1)*.06);
      c.fillStyle='rgba(90,50,30,.18)';c.textAlign='center';c.fillText(ch,0,size*.07);c.lineWidth=size*.12;c.strokeStyle='#ffffff';c.lineJoin='round';c.strokeText(ch,0,0);c.fillStyle=cols[i%cols.length];c.fillText(ch,0,0);c.restore();}
      cx+=w;}}
  document.fonts.load('700 80px F').then(draw);
  function draw(){
  const portrait=H>W*1.2, square=Math.abs(W-H)<10;
  const S=Math.min(W,H);
  if(!portrait&&!square){
    const p=picture(D.strawberry,W*.68,H*.56,H*.026,.55);
    picture(D.cat,W*.2,H*.78,H*.014,.8);
    wagon(W*.68+D.strawberry.w*H*.013,H*.56-D.strawberry.h*H*.013-p.ro,H*.07,'#f7312f',12);
    wagon(W*.68-D.strawberry.w*H*.013-p.ro,H*.56,H*.07,'#00d26a',8);
    [['#4cc38a',15],['#3fa7f5',10],['#ff7aa8',20]].forEach(([col,n],i)=>wagon(W*.08+i*H*.1,H*.42,H*.085,col,n));
    title(W*.25,H*.2,H*.15);
  } else if(portrait){
    title(W*.5,H*.13,W*.17);
    const p=picture(D.strawberry,W*.5,H*.5,W*.03,.55);
    wagon(W*.5+D.strawberry.w*W*.015,H*.5-D.strawberry.h*W*.015-p.ro,W*.08,'#f7312f',12);
    wagon(W*.5-D.strawberry.w*W*.015-p.ro,H*.5+W*.05,W*.08,'#00d26a',8);
    [['#4cc38a',15],['#3fa7f5',10],['#ff7aa8',20],['#ffc93c',5]].forEach(([col,n],i)=>wagon(W*.2+i*W*.2,H*.86,W*.12,col,n));
  } else {
    title(W*.5,H*.14,W*.14);
    const p=picture(D.strawberry,W*.5,H*.58,W*.022,.55);
    wagon(W*.5+D.strawberry.w*W*.011,H*.58-D.strawberry.h*W*.011-p.ro,W*.075,'#f7312f',12);
    wagon(W*.5-D.strawberry.w*W*.011-p.ro,H*.6,W*.075,'#00d26a',8);
  }
  document.title='ready';
  }
  </script></body></html>`;
}

async function covers(ctx: BrowserContext) {
  for (const [w, h, name] of [
    [1920, 1080, 'cover-landscape-1920x1080'],
    [800, 1200, 'cover-portrait-800x1200'],
    [800, 800, 'cover-square-800x800'],
    [630, 500, 'itch-cover-630x500'],
  ] as const) {
    const p = await ctx.newPage();
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(coverHtml(w, h));
    await p.waitForFunction(() => document.title === 'ready');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    await p.screenshot({ path: `${OUT}/covers/${name}.png` });
    await p.close();
  }
}

// ------------------------------------------------------------------ gameplay helpers

async function prepare(p: Page, unlocked: number) {
  await p.goto(URL);
  await p.waitForSelector('[data-testid=play]');
  await p.evaluate((u) => {
    const a = (window as unknown as PT).__pt.app();
    a.save.unlocked = u;
    for (let i = 1; i < u; i++) a.save.done[i] = 2;
    a.save.coins = 480;
    a.save.seen.push('intro.mystery', 'intro.double', 'intro.links');
    a.save.boosterGifts.push('dock', 'shuffle', 'rainbow');
    a.save.album.push('cherries', 'tangerine', 'red-apple', 'lemon', 'pear', 'peach', 'strawberry', 'cat-face', 'dog-face', 'kiwi-fruit', 'avocado', 'cookie', 'doughnut');
    a.store.save(a.save);
  }, unlocked);
  await p.reload();
  await p.waitForSelector('[data-testid=play]');
}

async function autoplay(p: Page, ms: number) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const target = await p.evaluate(() => {
      const pt = (window as unknown as PT).__pt;
      const s = pt.session();
      if (!s || s.game.status !== 'playing') return null;
      const m = pt.bestMove();
      if (!m) return null;
      return m.kind === 'file' ? s.renderer.L.files[m.index] : s.renderer.L.docks[m.index];
    });
    if (target) await p.mouse.click(target.x, target.y);
    await p.waitForTimeout(420);
  }
}

async function screenshots(ctx: BrowserContext, tag: string, w: number, h: number) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: w, height: h });
  await prepare(p, 23);
  await p.screenshot({ path: `${OUT}/screenshots/${tag}-1-menu.png` });
  for (const [n, name] of [
    [23, '2-gameplay'],
    [47, '3-gameplay'],
  ] as const) {
    await p.evaluate((n) => (window as unknown as PT).__pt.startLevel(n), n);
    await p.waitForTimeout(500);
    await autoplay(p, 7000);
    await p.screenshot({ path: `${OUT}/screenshots/${tag}-${name}.png` });
    await p.goto(URL);
    await p.waitForSelector('[data-testid=play]');
  }
  // a finished picture
  await p.evaluate(() => (window as unknown as PT).__pt.startLevel(2));
  await p.evaluate(() => (window as unknown as PT).__pt.setSpeed(3));
  for (let i = 0; i < 120 && !(await p.getByTestId('next').isVisible()); i++) await autoplay(p, 500);
  await p.screenshot({ path: `${OUT}/screenshots/${tag}-4-complete.png` });
  await p.goto(URL);
  await p.waitForSelector('[data-testid=play]');
  await p.getByTestId('album').click();
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/screenshots/${tag}-5-album.png` });
  await p.close();
}

async function video(browserCtx: (opts: object) => Promise<BrowserContext>, tag: string, w: number, h: number, scale: number, cover: string) {
  const dir = `${OUT}/video/tmp-${tag}`;
  rmSync(dir, { recursive: true, force: true });
  const ctx = await browserCtx({ viewport: { width: w, height: h }, deviceScaleFactor: 1, recordVideo: { dir, size: { width: w, height: h } } });
  const p = await ctx.newPage();
  await prepare(p, 31);
  await p.evaluate(() => (window as unknown as PT).__pt.startLevel(31));
  await p.waitForTimeout(800);
  const start = Date.now();
  await autoplay(p, 23000);
  void start;
  await ctx.close();
  const webm = readdirSync(dir).find((f) => f.endsWith('.webm'))!;
  const src = `${dir}/${webm}`;
  const out = `${OUT}/video/gameplay-${tag}.mp4`;
  const W = w * scale;
  const H = h * scale;
  // 0.6 s static cover first, then 19 s of gameplay (skipping the loading second), no audio
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-loop', '1', '-t', '0.6', '-i', cover,
    '-ss', '1.6', '-t', '19', '-i', src,
    '-filter_complex', `[0:v]scale=${W}:${H},setsar=1,fps=30[a];[1:v]scale=${W}:${H}:flags=lanczos,setsar=1,fps=30[b];[a][b]concat=n=2:v=1[v]`,
    '-map', '[v]', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out,
  ]);
  if (tag === 'landscape') {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '2', '-t', '8', '-i', src, '-vf', 'fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96[p];[s1][p]paletteuse=dither=bayer', `${OUT}/video/gameplay.gif`]);
  }
  rmSync(dir, { recursive: true, force: true });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
await covers(ctx);
await screenshots(await browser.newContext({ deviceScaleFactor: 1 }), 'landscape-1920x1080', 1920, 1080);
await screenshots(await browser.newContext({ deviceScaleFactor: 2, isMobile: true, hasTouch: false }), 'portrait-1080x1920', 540, 960);
await video((o) => browser.newContext(o), 'landscape', 1920, 1080, 1, `${OUT}/covers/cover-landscape-1920x1080.png`);
// portrait 2:3 recorded at 720x1080 then scaled to 1080p height ratio (720x1080 = 2:3)
await video((o) => browser.newContext(o), 'portrait', 720, 1080, 1.5, `${OUT}/covers/cover-portrait-800x1200.png`);
await browser.close();
if (existsSync(`${OUT}/video/gameplay.gif`)) renameSync(`${OUT}/video/gameplay.gif`, `${OUT}/video/gameplay-preview.gif`);
console.info('store kit captured in store/');
