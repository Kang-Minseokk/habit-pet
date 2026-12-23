// 파일 저장(아이폰은 공유 시트, 그 밖은 다운로드)과 성장 기록 카드 이미지.
import { PetView } from './petview.js';
import { formatDayKo, diffDays } from './days.js';
import { HABITS } from './model.js';

/** 파일 저장. iOS 홈 화면 앱에서는 다운로드 링크가 잘 안 되므로 공유 시트를 먼저 쓴다. */
export async function saveFile(blob, filename, types = [blob.type]) {
  for (const type of types) {
    const file = new File([blob], filename, { type });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
      // 다른 오류는 다운로드로 넘어간다
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

export function dataURLToBlob(url) {
  const [head, b64] = url.split(',');
  const mime = head.match(/:(.*?);/)[1];
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

// 펫 사진을 찍는 숨은 스튜디오 (WebGL 하나를 재사용)
let studio = null;
function getStudio() {
  if (!studio) {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 720;
    studio = new PetView(c, { interactive: false, animate: false, frame: 'fit', rotation: 0.38, preserve: true, pixelRatio: 1 });
  }
  return studio;
}

const photoCache = new Map();
/** 외형 → 투명 배경 PNG data URL (같은 외형은 캐시) */
export function petPhoto(appearance, { width = 600, height = 720, rotation = 0.38 } = {}) {
  const key = `${JSON.stringify(appearance)}|${width}x${height}|${rotation}`;
  if (photoCache.has(key)) return photoCache.get(key);
  const s = getStudio();
  s.setAppearance(appearance);
  const url = s.snapshot({ width, height, rotation });
  photoCache.set(key, url);
  return url;
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

const FONT = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const HABIT_COLORS = { exercise: '#ec8f6a', study: '#7c9bd8', wake: '#e7ad3f' };

/** 성장 기록 카드 (1080×1500 PNG data URL) */
export async function makeGrowthCard(entry, names) {
  const W = 1080;
  const H = 1500;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fbf1e6');
  bg.addColorStop(1, '#f0dccb');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 470, 40, W / 2, 470, 520);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, 980);

  const img = await loadImage(petPhoto(entry.appearance, { width: 760, height: 880 }));
  g.drawImage(img, (W - 760) / 2, 40, 760, 880);

  const st = entry.stats || {};
  const name = entry.name || '이름 없는 펫';
  const start = entry.startDay || st.firstDay;
  const end = entry.endDay || st.lastDay;
  const days = start && end ? diffDays(start, end) + 1 : null;

  g.textAlign = 'center';
  g.fillStyle = '#4b3a30';
  g.font = `800 76px ${FONT}`;
  g.fillText(name, W / 2, 1000);
  g.fillStyle = '#8f796b';
  g.font = `500 34px ${FONT}`;
  if (start && end) g.fillText(`${formatDayKo(start)} ~ ${formatDayKo(end)} · ${days}일`, W / 2, 1056);

  // 습관별 횟수 막대
  const counts = st.counts || { exercise: 0, study: 0, wake: 0 };
  const maxC = Math.max(1, ...Object.values(counts));
  let y = 1120;
  g.textAlign = 'left';
  for (const h of HABITS) {
    const n = counts[h.id] || 0;
    g.fillStyle = '#4b3a30';
    g.font = `700 34px ${FONT}`;
    g.fillText(`${h.emoji} ${names[h.id] ?? h.name}`, 110, y + 30);
    const bx = 470;
    const bw = 420;
    g.fillStyle = '#efe0d2';
    roundRect(g, bx, y + 4, bw, 34, 17);
    g.fill();
    g.fillStyle = HABIT_COLORS[h.id];
    roundRect(g, bx, y + 4, Math.max(34, (bw * n) / maxC), 34, 17);
    g.fill();
    g.fillStyle = '#4b3a30';
    g.textAlign = 'right';
    g.fillText(`${n}회`, 990, y + 32);
    g.textAlign = 'left';
    y += 64;
  }
  g.textAlign = 'center';
  g.fillStyle = '#4b3a30';
  g.font = `700 34px ${FONT}`;
  g.fillText(`🔥 최장 연속 ${st.longestRun ?? '-'}일   ·   🌀 무늬 ${entry.appearance.patterns}   ·   ⭐ 별 ${entry.appearance.stars}`, W / 2, y + 46);
  g.fillStyle = '#b39a89';
  g.font = `500 26px ${FONT}`;
  g.fillText('습관 펫 · 내 습관이 만든 단 하나의 모습', W / 2, H - 40);
  return c.toDataURL('image/png');
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
