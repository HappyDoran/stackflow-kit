// README용 데모 GIF를 녹화한다. `npm run dev`를 띄운 상태에서 `npm run record`.
// 필요: 로컬 Chrome, ffmpeg.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.DEMO_URL ?? 'http://localhost:5173';
const docs = path.resolve(import.meta.dirname, '../../docs');
const size = { width: 390, height: 903 };

// 손가락 위치를 보여주는 점
const touchIndicator = () => {
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.style.cssText =
      'position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgb(0 0 0 / .25);pointer-events:none;z-index:2147483647;display:none';
    document.body.append(dot);
    const move = (e) => {
      const t = e.touches[0];
      if (!t) return void (dot.style.display = 'none');
      dot.style.display = 'block';
      dot.style.left = `${t.clientX}px`;
      dot.style.top = `${t.clientY}px`;
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(type, move, { capture: true, passive: true });
  });
};

const browser = await chromium.launch({ channel: 'chrome' });

async function record(query, scenario) {
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackflow-kit-demo-'));
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, recordVideo: { dir: videoDir, size } });
  await context.addInitScript(touchIndicator);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const wait = (ms) => page.waitForTimeout(ms);
  const touch = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });

  const tap = async (text) => {
    const target = text === 'back' ? page.getByLabel('뒤로') : page.getByText(text, { exact: true });
    const box = await target.last().boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await touch('touchStart', x, y);
    await wait(120);
    await touch('touchEnd', x, y);
    await page.mouse.click(x, y); // ponytail: touch만으로는 click이 안 생겨서 같은 좌표를 한 번 더 누른다
    await wait(900);
  };

  const swipeBack = async (distance) => {
    const screen = await page.locator('#root').boundingBox();
    const y = screen.y + 400;
    const fromX = screen.x + 6;
    const toX = fromX + distance;
    await touch('touchStart', fromX, y);
    for (let x = fromX; x <= toX; x += 8) {
      await touch('touchMove', x, y);
      await wait(16);
    }
    // 멈췄다 놓아 속도를 0으로 만든다: 거리만으로 pop/원위치가 갈린다
    for (let i = 0; i < 4; i += 1) {
      await touch('touchMove', toX, y);
      await wait(60);
    }
    await touch('touchEnd', toX, y);
    await wait(900);
  };

  await page.goto(url + query);
  await wait(1000);
  await scenario({ tap, swipeBack });

  const video = await page.video().path();
  await context.close();
  return video;
}

// 앱과 모바일 웹은 같은 시나리오를 돌려 나란히 비교한다. 웹에서는 swipe-back이 움직이지 않는다.
const sameFlow = async ({ tap, swipeBack }) => {
  await tap('메뉴 1');
  await tap('메뉴 2');
  await swipeBack(150); // 덜 밀면 원위치
  await swipeBack(250); // 충분히 밀면 pop
  await tap('메뉴 2');
  await tap('메뉴 3');
  await tap('처음으로 (popTo)'); // 세 화면을 한 번에 닫는다
};

const videos = [
  await record('?caption=' + encodeURIComponent('앱 (WebView)'), sameFlow),
  await record('?runtime=web&caption=' + encodeURIComponent('모바일 웹 · 같은 코드'), sameFlow),
  // 하단 탭: replaceTab은 전환 없이 바뀌고, 탭 위로 push한 화면은 탭바를 덮는다
  await record('?caption=' + encodeURIComponent('앱 · 하단 탭'), async ({ tap, swipeBack }) => {
    await tap('탭 2');
    await tap('메뉴 3');
    await swipeBack(250);
    await tap('탭 3');
    await tap('메뉴 6');
    await tap('back');
    await tap('탭 1');
  }),
];
await browser.close();

// 세 녹화를 가로로 붙여 한 장으로 만든다: README 폭과 상관없이 한 줄에 꽉 찬다
const out = path.join(docs, 'demo.gif');
fs.mkdirSync(docs, { recursive: true });
// 배경(#5f5f5f)을 투명으로 바꾸고 패널 사이를 띄운다: README가 밝은 테마든 어두운 테마든 기기만 보인다
const panel = (i) =>
  `[${i}:v]trim=start=0.6,setpts=PTS-STARTPTS,fps=15,scale=300:-1:flags=lanczos,pad=iw+48:ih:24:0:0x5f5f5f,tpad=stop_mode=clone:stop_duration=1[v${i}]`;
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error',
  ...videos.flatMap((v) => ['-i', v]),
  '-filter_complex',
  `${[0, 1, 2].map(panel).join(';')};[v0][v1][v2]hstack=inputs=3:shortest=1,colorkey=0x5f5f5f:0.06:0,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff:reserve_transparent=1[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:alpha_threshold=128`,
  out,
]);
console.log(`saved ${out}`);
