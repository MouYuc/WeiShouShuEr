import appIcon from '@/assets/app-icon.png';
import type { ChallengeRunResult } from '@/types';

export const CHALLENGE_LABELS: Record<string, string> = {
  'speed-30s': '30秒极速',
  'focus-3min': '3分钟训练',
  'perfect-run': 'Perfect Run',
  'combo-rush': 'Combo Rush',
};

// 纸面配色（与 index.css 浅色令牌一致）
const PAPER = '#FAF9F6';
const SURFACE = '#FFFFFF';
const INK = '#191817';
const INK_2 = '#57544E';
const INK_3 = '#8B877F';
const LINE = '#E4E2DB';
const LINE_STRONG = '#C9C6BE';
const WARN = '#96691B';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('分享素材加载失败'));
    image.src = src;
  });
}

// 预览与 PNG 共用同一画布；固定像素尺寸，不随屏幕缩放比例变化。
export async function drawShareCard(result: ChallengeRunResult, packTitle: string) {
  const logo = await loadImage(appIcon);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建成绩画布');

  const sans = '-apple-system, "Segoe UI", "Microsoft YaHei", sans-serif';
  const mono = 'Consolas, "Courier New", monospace';
  function text(value: string, x: number, y: number, size: number, color: string, bold = false, numeric = false, maxWidth?: number) {
    ctx!.font = `${bold ? '700' : '400'} ${size}px ${numeric ? mono : sans}`;
    ctx!.fillStyle = color;
    // 按字符截断长课程名，避免挤压字形或越过安全区。
    if (maxWidth && ctx!.measureText(value).width > maxWidth) {
      const chars = Array.from(value);
      while (chars.length && ctx!.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
      value = chars.join('') + '…';
    }
    ctx!.fillText(value, x, y);
  }

  // 纸面底
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, 1200, 630);
  ctx.strokeStyle = LINE_STRONG;
  ctx.lineWidth = 1;
  ctx.strokeRect(24.5, 24.5, 1151, 581);

  // 顶栏：Logo + 品牌 + 右侧等宽小标
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(64, 54, 52, 52, 4);
  ctx.clip();
  ctx.drawImage(logo, 64, 54, 52, 52);
  ctx.restore();
  text('唯手熟尔', 132, 90, 30, INK, true);
  ctx.font = `400 13px ${mono}`;
  ctx.fillStyle = INK_3;
  ctx.textAlign = 'right';
  ctx.fillText('CODE MUSCLE MEMORY TRAINER', 1136, 86);
  ctx.textAlign = 'left';

  // 分割线
  ctx.fillStyle = LINE;
  ctx.fillRect(64, 130, 1072, 1);

  // 挑战模式 + 课程名
  ctx.font = `400 18px ${mono}`;
  ctx.fillStyle = WARN;
  ctx.fillText(CHALLENGE_LABELS[result.challengeMode] || result.challengeMode, 64, 182);
  text(packTitle, 64, 224, 24, INK_2, false, false, 1040);

  // FLOW SCORE
  ctx.font = `400 15px ${mono}`;
  ctx.fillStyle = INK_3;
  ctx.fillText('FLOW SCORE', 64, 286);
  const score = String(result.flowScore);
  const scoreSize = Math.min(132, 620 / Math.max(score.length * 0.61, 1));
  text(score, 56, 404, scoreSize, INK, true, true);

  // 右侧三项指标：纸面卡 + 细线分隔
  ctx.fillStyle = SURFACE;
  ctx.fillRect(700, 250, 436, 168);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(700.5, 250.5, 435, 167);
  const stats = [
    { label: 'WPM', value: String(result.wpm) },
    { label: 'ACC', value: `${result.accuracy}%` },
    { label: 'COMBO', value: `×${result.maxCombo}` },
  ];
  stats.forEach(({ label, value }, index) => {
    const x = 724 + index * 140;
    text(value, x, 344, Math.min(36, 120 / Math.max(value.length * 0.61, 1)), INK, true, true);
    ctx.font = `400 13px ${mono}`;
    ctx.fillStyle = INK_3;
    ctx.fillText(label, x, 388);
    if (index > 0) {
      ctx.fillStyle = LINE;
      ctx.fillRect(x - 18, 276, 1, 116);
    }
  });

  // 底部信息
  ctx.fillStyle = LINE;
  ctx.fillRect(64, 470, 1072, 1);
  const details = [`完成 ${result.completedSegments} 个片段`];
  if (result.rank) details.push(`第 ${result.rank} 名`);
  if (result.isNewBest) details.push('新纪录！');
  text(details.join('  ·  '), 64, 528, 19, result.isNewBest ? WARN : INK_2, false, false, 720);
  const date = new Date(result.createdAt);
  const dateText = Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN');
  ctx.textAlign = 'right';
  text(dateText, 1136, 528, 16, INK_3, false, true);
  ctx.textAlign = 'left';

  return canvas;
}
