import { Link } from 'react-router-dom';
import { playSound } from '@/utils/soundEffects';
import { PageShell } from '@/components/layout/PageShell';

const principles = [
  {
    title: '代码必须经过手',
    description: '语法节奏、符号位置和常见结构，只能靠手指反复敲出来。',
  },
  {
    title: '短循环优于长章节',
    description: '30 秒到 3 分钟一轮，每轮只练一个模式，方便复刷。',
  },
  {
    title: '反馈服务于专注',
    description: 'WPM、准确率、Combo 和弱点 token，只为下一轮更准。',
  },
];

const loopSteps = [
  { label: '选模式', detail: '选择高频训练包' },
  { label: '跟敲', detail: '逐字符输入真实代码' },
  { label: '反馈', detail: '查看 WPM、准确率与错误 token' },
  { label: '复刷', detail: '再来一轮' },
];

const boundaries = [
  '不是传统章节课。',
  '不是炫技打字游戏。',
  '不替代 AI，只补上 AI 给不了的手感。',
];

const SECTIONS = [
  { id: 'loop', no: '01', label: '训练循环', en: 'TRAINING LOOP' },
  { id: 'principles', no: '02', label: '设计原则', en: 'PRINCIPLES' },
  { id: 'bounds', no: '03', label: '边界与路线', en: 'BOUNDARIES' },
];

function jumpTo(id: string) {
  playSound('click');
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function AboutPage() {
  return (
    <div className="h-full overflow-y-auto bg-bg-app animate-fade-in">
      <PageShell className="py-10 pb-14">

        {/* === 主张 === */}
        <section>
          <div className="lbl">PHILOSOPHY · 理念</div>
          <h1 className="mt-3 text-[30px] md:text-[40px] font-semibold leading-[1.18] tracking-[-0.025em] text-text-primary">
            训练代码手感，
            <br className="hidden sm:block" />
            而不只是看懂代码。
          </h1>
          <p className="mt-5 max-w-[62ch] text-[14px] leading-7 text-text-secondary">
            把真实开发里的高频代码片段拆成短训练包，通过重复跟敲建立肌肉记忆。
          </p>

          <div className="mt-8 cs-card px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-baseline gap-4 flex-wrap">
              <span className="lbl">当前产品重心</span>
              <span className="text-[15px] font-semibold text-text-primary">Typing Loop</span>
            </div>
            <Link
              to="/courses?mode=typing"
              onClick={() => playSound('click')}
              className="cs-btn h-9 flex-shrink-0"
            >
              开始训练 <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>

        {/* === 左目录（粘性） + 右正文 === */}
        <div className="grid lg:grid-cols-[200px_1fr] gap-10 lg:gap-14 items-start mt-12 pt-10 border-t border-line">

          <aside className="hidden lg:block lg:sticky lg:top-2">
            <div className="lbl mb-3">CONTENTS · 目录</div>
            <nav className="space-y-0.5" aria-label="页面目录">
              {SECTIONS.map((s) => (
                <button
                  key={s.id}
                  onClick={() => jumpTo(s.id)}
                  className="w-full flex items-center gap-3 px-2.5 py-2 -mx-2.5 rounded-[2px] text-left transition-colors hover:bg-bg-surface group"
                >
                  <span className="font-mono text-[10.5px] text-text-muted w-5">{s.no}</span>
                  <span className="text-[13px] text-text-secondary group-hover:text-text-primary flex-1">{s.label}</span>
                  <span aria-hidden="true" className="text-text-muted text-xs opacity-0 group-hover:opacity-100 transition-opacity">→</span>
                </button>
              ))}
            </nav>
            <div className="mt-6 pt-4 border-t border-line font-mono text-[10px] leading-5 tracking-[0.08em] text-text-muted">
              唯手熟尔 · v{__APP_VERSION__}
            </div>
          </aside>

          <div className="min-w-0 space-y-14">

            {/* === 训练循环 === */}
            <section id="loop" className="scroll-mt-4">
              <div className="lbl">01 — TRAINING LOOP</div>
              <div className="mt-2 flex flex-wrap items-end justify-between gap-4 mb-5">
                <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-text-primary">训练循环</h2>
                <span className="cs-tag cs-tag-dim">30s / 3min / Challenge</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-px bg-line border border-line">
                {loopSteps.map((step, index) => (
                  <div key={step.label} className="bg-bg-panel p-5">
                    <div className="lbl">{String(index + 1).padStart(2, '0')}</div>
                    <h3 className="mt-3 text-[14px] font-semibold text-text-primary">{step.label}</h3>
                    <p className="mt-1.5 text-xs leading-5 text-text-secondary">{step.detail}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* === 设计原则 === */}
            <section id="principles" className="scroll-mt-4">
              <div className="lbl">02 — DESIGN PRINCIPLES</div>
              <div className="mt-2 mb-5">
                <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-text-primary">设计原则</h2>
              </div>
              <div className="border-t border-line">
                {principles.map((item, i) => (
                  <div key={item.title} className="grid grid-cols-[40px_1fr] sm:grid-cols-[56px_220px_1fr] gap-x-4 gap-y-1 py-5 border-b border-line">
                    <div className="lbl pt-1">{String(i + 1).padStart(2, '0')}</div>
                    <h3 className="text-[14px] font-semibold text-text-primary">{item.title}</h3>
                    <p className="col-start-2 sm:col-start-3 text-[12.5px] leading-6 text-text-secondary">{item.description}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* === 边界与路线 === */}
            <section id="bounds" className="scroll-mt-4">
              <div className="lbl">03 — BOUNDARIES & ROADMAP</div>
              <div className="mt-2 mb-5">
                <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-text-primary">边界与路线</h2>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="cs-card p-5">
                  <div className="lbl mb-2">NOT DOING</div>
                  <div className="divide-y divide-line border-t border-line">
                    {boundaries.map((item) => (
                      <div key={item} className="flex gap-3 py-3">
                        <span className="font-mono text-[11px] text-text-muted flex-shrink-0 leading-6">—</span>
                        <p className="text-[12.5px] leading-6 text-text-secondary">{item}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="cs-card p-5 flex flex-col">
                  <div className="lbl mb-2">ROADMAP</div>
                  <p className="text-[12.5px] leading-6 text-text-secondary">
                    先打磨 JavaScript、Python 和 Spring 训练体验；后续补齐 React Hooks、SQL Join、Vim Motion 等训练包。
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* === 页脚 === */}
        <div className="mt-14 pt-5 border-t border-line flex items-center justify-between gap-2 font-mono text-[10.5px] tracking-[0.08em] text-text-muted">
          <span>唯手熟尔</span>
          <span>v{__APP_VERSION__}</span>
        </div>
      </PageShell>
    </div>
  );
}
