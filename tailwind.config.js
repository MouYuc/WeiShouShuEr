/** @type {import('tailwindcss').Config} */
// 设计令牌沿用 XiangHua「浅色纸面 · 墨色极简」定稿（design/D-focus.html → tokens.css）：
// 纸面 #FAF9F6、白卡 #FFFFFF、墨色 #191817、1px 细线 #E4E2DB、2px 圆角、等宽小标签。
// 颜色全部走 CSS 变量（src/index.css :root / html[data-theme="dark"]），亮/暗主题自动切换。
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    // 全站统一 2px 圆角（胶囊/圆点用 rounded-full 单独指定）
    borderRadius: {
      none: '0',
      sm: '2px',
      DEFAULT: '2px',
      md: '2px',
      lg: '2px',
      xl: '2px',
      '2xl': '2px',
      '3xl': '2px',
      tool: '2px',
      brand: '2px',
      full: '9999px',
    },
    extend: {
      colors: {
        // 品牌主色 = 墨色（XiangHua: --primary:#191817 / --on-primary:#FAF9F6）
        primary: {
          50: v('bg'),
          100: v('surface3'),
          200: v('border2'),
          300: v('text'),
          400: v('text2'),
          500: v('text'),
          600: v('ink-hover'),
          700: v('ink-hover'),
          800: v('ink-hover'),
          900: v('text'),
          950: v('text'),
        },
        // 语义状态色 —— 低饱和墨绿 / 赭黄 / 砖红
        success: {
          300: v('ok'),
          400: v('ok'),
          500: v('ok'),
          600: v('ok'),
        },
        error: {
          300: v('err'),
          400: v('err'),
          500: v('err'),
          600: v('err'),
        },
        warning: {
          300: v('warn'),
          400: v('warn'),
          500: v('warn'),
          600: v('warn'),
        },
        // 语义化 UI 令牌
        'bg-app': v('bg'),
        'bg-panel': v('surface'),
        'bg-surface': v('surface2'),
        'bg-elevated': v('surface3'),
        'text-primary': v('text'),
        'text-secondary': v('text2'),
        'text-muted': v('text3'),
        'text-disabled': v('disabled'),
        'accent-primary': v('text'),
        'accent-success': v('ok'),
        'accent-warning': v('warn'),
        'accent-error': v('err'),
        'accent-record': v('warn'),
        'on-ink': v('on-primary'),
        // 分隔线 / 强分隔线
        line: v('border'),
        'line-strong': v('border2'),
        // 旧代码里的 white（墨色按钮上的文字）= 纸面色
        white: v('on-primary'),
        // 灰阶反转为暖纸中性色：旧深色类名落到浅色纸面上仍然协调
        gray: {
          50: v('text'),
          100: v('text'),
          200: v('text'),
          300: v('text2'),
          400: v('text2'),
          500: v('text3'),
          600: v('border2'),
          700: v('border'),
          800: v('surface2'),
          900: v('surface2'),
          950: v('surface2'),
        },
        // 杂色统一收束到墨色 / 中性灰，避免旧页面出现高饱和色块
        cyan: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        sky: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        blue: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        violet: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        purple: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        fuchsia: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        indigo: { 300: v('text2'), 400: v('text2'), 500: v('text2') },
        emerald: { 300: v('ok'), 400: v('ok'), 500: v('ok'), 600: v('ok') },
        green: { 300: v('ok'), 400: v('ok'), 500: v('ok'), 600: v('ok') },
        teal: { 300: v('ok'), 400: v('ok'), 500: v('ok') },
        red: { 300: v('err'), 400: v('err'), 500: v('err'), 600: v('err') },
        rose: { 300: v('err'), 400: v('err'), 500: v('err') },
        pink: { 300: v('err'), 400: v('err'), 500: v('err') },
        yellow: { 300: v('warn'), 400: v('warn'), 500: v('warn') },
        amber: { 300: v('warn'), 400: v('warn'), 500: v('warn'), 600: v('warn') },
        orange: { 300: v('warn'), 400: v('warn'), 500: v('warn'), 600: v('warn') },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          '"SF Mono"',
          '"Cascadia Mono"',
          'Consolas',
          'monospace',
        ],
        // 手写批注体
        hand: [
          'Caveat',
          'Segoe Script',
          'Bradley Hand',
          'Comic Sans MS',
          'cursive',
        ],
      },
      boxShadow: {
        pop: '0 8px 24px -14px rgba(25, 24, 23, 0.18), 0 0 0 1px var(--c-border-line)',
      },
      animation: {
        'fade-in': 'fadeIn 0.24s ease-out',
        'slide-up': 'slideUp 0.24s ease-out',
        'slide-up-fade': 'slideUpFade 0.32s ease-out forwards',
        'combo-bounce': 'comboBounce 0.26s ease-out',
        'combo-shake': 'comboShake 0.36s ease-out',
        'combo-newbest-in': 'comboNewBestIn 0.3s ease-out forwards',
        'combo-newbest-out': 'comboNewBestOut 0.4s ease-in forwards',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideUpFade: {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        comboBounce: {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.06)' },
          '70%': { transform: 'scale(0.99)' },
          '100%': { transform: 'scale(1)' },
        },
        comboShake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%': { transform: 'translateX(-3px)' },
          '40%': { transform: 'translateX(3px)' },
          '60%': { transform: 'translateX(-2px)' },
          '80%': { transform: 'translateX(2px)' },
        },
        comboNewBestIn: {
          from: { opacity: '0', transform: 'translateY(-6px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        comboNewBestOut: {
          from: { opacity: '1', transform: 'translateY(0)' },
          to: { opacity: '0', transform: 'translateY(-6px)' },
        },
      },
    },
  },
  plugins: [],
};
